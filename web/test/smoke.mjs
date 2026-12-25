import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const screenshotArg = process.argv.find((a) => a.startsWith('--screenshots='));
const SCREENSHOT_DIR = screenshotArg ? path.resolve(screenshotArg.slice('--screenshots='.length)) : null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function findChrome() {
  const candidates = [process.env.CHROME_BIN, 'google-chrome', 'chromium', 'chromium-browser'].filter(Boolean);
  for (const bin of candidates) {
    const res = spawnSync('which', [bin], { stdio: 'ignore' });
    if (res.status === 0) return bin;
  }
  throw new Error('No headless Chrome/Chromium binary found on PATH (set CHROME_BIN to override).');
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const filePath = path.resolve(rootDir, rel);
      if (!filePath.startsWith(rootDir + path.sep) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function launchChrome(chromeBin, userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      chromeBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--window-size=1280,900',
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );

    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Timed out waiting for Chrome DevTools endpoint.\n${stderr}`));
    }, 20000);

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      const match = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ proc, port: Number(match[2]) });
      }
    });

    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}.\n${stderr}`));
    });
  });
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const fn of handlers) fn(msg.params);
      }
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', (err) => reject(err.error || new Error('WebSocket error')), { once: true });
    });
    return new CdpClient(ws);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    const list = this.listeners.get(method) || [];
    list.push(handler);
    this.listeners.set(method, list);
  }

  once(method) {
    return new Promise((resolve) => {
      const list = this.listeners.get(method) || [];
      const wrapper = (params) => {
        this.listeners.set(
          method,
          (this.listeners.get(method) || []).filter((fn) => fn !== wrapper),
        );
        resolve(params);
      };
      list.push(wrapper);
      this.listeners.set(method, list);
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result.value;
  }

  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function saveScreenshot(cdp, name, { fullPage = false } = {}) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const opts = { format: 'png', fromSurface: true };
  if (fullPage) opts.captureBeyondViewport = true;
  const { data } = await cdp.send('Page.captureScreenshot', opts);
  fs.writeFileSync(path.join(SCREENSHOT_DIR, name), Buffer.from(data, 'base64'));
}

async function run() {
  assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html missing; run build first.');
  const chromeBin = findChrome();
  const { server, baseUrl } = await startStaticServer(DIST_DIR);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-chrome-'));
  let chromeProc = null;
  let cdp = null;

  try {
    // 1. Verify published HTTP routes and absence of leaked dev files.
    for (const rel of ['/', '/styles.css', '/app.js', '/automaton.js', '/layout.js', '/favicon.svg', '/og.svg', '/og.png', '/robots.txt', '/sitemap.xml', '/llms.txt']) {
      const resp = await fetch(`${baseUrl}${rel}`);
      assert.equal(resp.status, 200, `expected 200 for ${rel}, got ${resp.status}`);
      if (rel === '/og.png') {
        const bytes = new Uint8Array(await resp.arrayBuffer());
        assert.equal(bytes[0], 0x89);
        assert.equal(bytes[1], 0x50);
      }
    }
    for (const leaked of ['/package.json', '/scripts/build.mjs', '/test/automaton.test.mjs']) {
      const resp = await fetch(`${baseUrl}${leaked}`);
      assert.equal(resp.status, 404, `dev file leaked into dist: ${leaked}`);
    }

    // 2. Launch headless Chrome and attach via CDP.
    const launched = await launchChrome(chromeBin, userDataDir);
    chromeProc = launched.proc;
    const targets = await (await fetch(`http://127.0.0.1:${launched.port}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    assert.ok(pageTarget, 'no page DevTools target found');

    cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const pageErrors = [];
    const consoleErrors = [];
    cdp.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        consoleErrors.push(params.args.map((a) => a.value ?? a.description).join(' '));
      }
    });

    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await loaded;

    // Wait for ES module initialization.
    for (let i = 0; i < 40; i += 1) {
      const ready = await cdp.eval(`document.querySelectorAll('#trie-svg .trie-node').length`);
      if (ready > 0) break;
      await sleep(50);
    }

    const readState = () =>
      cdp.eval(`({
        nodes: document.querySelectorAll('#trie-svg .trie-node').length,
        edges: document.querySelectorAll('#trie-svg .goto-edge').length,
        tape: document.querySelectorAll('#text-tape .tape-cell').length,
        counter: document.getElementById('step-counter').textContent,
        badge: document.getElementById('step-badge').textContent,
        bannerClass: document.getElementById('step-banner').className,
        activeNode: document.querySelector('#trie-svg .trie-node.is-active')?.dataset.stateId ?? null,
        activeEdge: document.querySelector('#trie-svg .goto-edge.is-active')
          ? [document.querySelector('#trie-svg .goto-edge.is-active').dataset.from, document.querySelector('#trie-svg .goto-edge.is-active').dataset.to]
          : null,
        activeFail: document.querySelector('#trie-svg .fail-path.is-active')
          ? [document.querySelector('#trie-svg .fail-path.is-active').dataset.from, document.querySelector('#trie-svg .fail-path.is-active').dataset.to]
          : null,
        hasDfaOverlay: Boolean(document.querySelector('#layer-overlay .overlay-dfa')),
        matchesCount: document.getElementById('matches-count').textContent,
        matches: [...document.querySelectorAll('#matches-list .match-kw')].map((e) => e.textContent),
        playPressed: document.getElementById('btn-play').getAttribute('aria-pressed'),
        playIconDisplay: getComputedStyle(document.getElementById('icon-play')).display,
        pauseIconDisplay: getComputedStyle(document.getElementById('icon-pause')).display,
        showRootFails: document.getElementById('trie-svg').classList.contains('show-root-fails'),
        tableRows: document.querySelectorAll('#state-table-body tr').length,
      })`);

    // Initial state (classic ushers preset).
    const s0 = await readState();
    assert.equal(s0.nodes, 10);
    assert.equal(s0.edges, 9);
    assert.equal(s0.tape, 6);
    assert.equal(s0.tableRows, 10);
    assert.equal(s0.counter, 'Step 0 / 7');
    assert.equal(s0.activeNode, '0');
    assert.equal(s0.matchesCount, '0 / 3');
    assert.notEqual(s0.playIconDisplay, 'none');
    assert.equal(s0.pauseIconDisplay, 'none');

    // Step forward 4 times -> q5 ("she") emits "she" and "he".
    await cdp.eval(`for (let i = 0; i < 4; i++) document.getElementById('btn-forward').click();`);
    const s4 = await readState();
    assert.equal(s4.counter, 'Step 4 / 7');
    assert.equal(s4.activeNode, '5');
    assert.deepEqual(s4.activeEdge, ['4', '5']);
    assert.match(s4.bannerClass, /\bhas-emit\b/);
    assert.deepEqual(s4.matches, ['"she"', '"he"']);
    assert.equal(s4.matchesCount, '2 / 3');
    await saveScreenshot(cdp, 'desktop-step4-emit.png', { fullPage: true });

    // Step forward 1 more -> fail jump q5 -> q2 on 'r'.
    await cdp.eval(`document.getElementById('btn-forward').click();`);
    const s5 = await readState();
    assert.equal(s5.counter, 'Step 5 / 7');
    assert.equal(s5.activeNode, '2');
    assert.deepEqual(s5.activeFail, ['5', '2']);
    assert.match(s5.bannerClass, /\bkind-fail\b/);
    await saveScreenshot(cdp, 'desktop-step5-fail.png', { fullPage: true });

    // Step back -> q5, reset -> q0.
    await cdp.eval(`document.getElementById('btn-back').click();`);
    assert.equal((await readState()).counter, 'Step 4 / 7');
    await cdp.eval(`document.getElementById('btn-reset').click();`);
    assert.equal((await readState()).counter, 'Step 0 / 7');

    // Keyboard shortcuts.
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));`);
    assert.equal((await readState()).counter, 'Step 1 / 7');
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));`);
    assert.equal((await readState()).counter, 'Step 0 / 7');

    // Play / pause.
    await cdp.eval(`
      const sel = document.getElementById('speed-select');
      sel.value = '320';
      sel.dispatchEvent(new Event('change'));
      document.getElementById('btn-play').click();
    `);
    await sleep(750);
    const playing = await readState();
    assert.equal(playing.playPressed, 'true');
    assert.equal(playing.playIconDisplay, 'none');
    assert.notEqual(playing.pauseIconDisplay, 'none');
    assert.notEqual(playing.counter, 'Step 0 / 7');
    await cdp.eval(`document.getElementById('btn-play').click();`);
    assert.equal((await readState()).playPressed, 'false');

    // Compiled DFA mode (1 step per char -> 6 steps).
    await cdp.eval(`document.getElementById('mode-dfa').click();`);
    assert.equal((await readState()).counter, 'Step 0 / 6');
    await cdp.eval(`
      const slider = document.getElementById('step-slider');
      slider.value = '5';
      slider.dispatchEvent(new Event('input'));
    `);
    const dfa5 = await readState();
    assert.equal(dfa5.hasDfaOverlay, true);
    assert.equal(dfa5.activeNode, '6');

    // Show root fail links toggle.
    await cdp.eval(`document.getElementById('show-root-fails').click();`);
    assert.equal((await readState()).showRootFails, true);

    // Custom keywords and input text.
    await cdp.eval(`
      const kw = document.getElementById('keywords-input');
      const txt = document.getElementById('text-input');
      kw.value = 'cat, scatter';
      txt.value = 'my scatter plot';
      kw.dispatchEvent(new Event('input'));
      txt.dispatchEvent(new Event('input'));
      document.getElementById('mode-fail').click();
    `);
    await sleep(250);
    const custom = await readState();
    assert.equal(custom.matchesCount, '0 / 2');
    assert.equal(custom.tape, 15);

    // Restore default preset and test mobile viewport (375x812) has zero horizontal overflow.
    await cdp.eval(`
      document.getElementById('show-root-fails').click();
      document.querySelector('[data-preset-id="ushers"]').click();
      for (let i = 0; i < 4; i++) document.getElementById('btn-forward').click();
    `);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await sleep(100);
    const overflow = await cdp.eval(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    })`);
    assert.ok(
      overflow.scrollWidth <= overflow.innerWidth,
      `mobile horizontal overflow: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`,
    );
    await saveScreenshot(cdp, 'mobile-375.png');

    assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `unexpected console errors: ${consoleErrors.join('; ')}`);
    console.log(`Headless Chrome smoke test passed (${chromeBin}): all interactive flows, SEO/HTTP checks, and mobile 375px layout verified with 0 errors.`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc && !chromeProc.killed) chromeProc.kill('SIGTERM');
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
