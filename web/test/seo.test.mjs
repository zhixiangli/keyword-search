import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE_URL = 'https://zhixiangli.github.io/keyword-search/';
const OG_IMAGE_URL = 'https://zhixiangli.github.io/keyword-search/og.png';
const REPO_URL = 'https://github.com/zhixiangli/keyword-search';

function readWeb(rel) {
  return fs.readFileSync(path.join(WEB_DIR, rel), 'utf8');
}

function getMetaContent(html, attr, name) {
  const re = new RegExp(`<meta\\s+[^>]*${attr}="${name}"[^>]*content="([^"]*)"`, 'i');
  const alt = new RegExp(`<meta\\s+[^>]*content="([^"]*)"[^>]*${attr}="${name}"`, 'i');
  return (html.match(re) ?? html.match(alt))?.[1] ?? null;
}

test('index.html has valid title, description, canonical, OpenGraph, and Twitter tags', () => {
  const html = readWeb('index.html');

  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
  assert.ok(title && title.length > 0 && title.length <= 60, `title invalid: ${title}`);

  const description = getMetaContent(html, 'name', 'description');
  assert.ok(
    description && description.length > 0 && description.length <= 155,
    `description invalid (${description?.length}): ${description}`,
  );

  assert.match(
    html,
    new RegExp(`<link\\s+rel="canonical"\\s+href="${SITE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'i'),
  );

  assert.equal(getMetaContent(html, 'property', 'og:type'), 'website');
  assert.equal(getMetaContent(html, 'property', 'og:url'), SITE_URL);
  assert.equal(getMetaContent(html, 'property', 'og:image'), OG_IMAGE_URL);
  assert.equal(getMetaContent(html, 'property', 'og:image:width'), '1280');
  assert.equal(getMetaContent(html, 'property', 'og:image:height'), '640');
  assert.ok(getMetaContent(html, 'property', 'og:title'));
  assert.ok(getMetaContent(html, 'property', 'og:description'));

  assert.equal(getMetaContent(html, 'name', 'twitter:card'), 'summary_large_image');
  assert.equal(getMetaContent(html, 'name', 'twitter:image'), OG_IMAGE_URL);
  assert.ok(getMetaContent(html, 'name', 'twitter:title'));
  assert.ok(getMetaContent(html, 'name', 'twitter:description'));

  // Dependency-free: no external scripts or stylesheets.
  assert.doesNotMatch(html, /<script[^>]+src="https?:\/\//i);
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="https?:\/\//i);
});

test('index.html embeds valid JSON-LD with WebApplication and SoftwareSourceCode', () => {
  const html = readWeb('index.html');
  const raw = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i)?.[1];
  assert.ok(raw, 'missing JSON-LD script block');

  const data = JSON.parse(raw);
  assert.equal(data['@context'], 'https://schema.org');
  const nodes = Array.isArray(data['@graph']) ? data['@graph'] : [data];

  for (const requiredType of ['WebApplication', 'SoftwareSourceCode']) {
    const entry = nodes.find((n) => n['@type'] === requiredType);
    assert.ok(entry, `missing JSON-LD @type ${requiredType}`);
    assert.ok(entry.license, `${requiredType} missing license`);
    assert.ok(entry.programmingLanguage, `${requiredType} missing programmingLanguage`);
    assert.equal(entry.codeRepository, REPO_URL);
    assert.ok(entry.author?.name, `${requiredType} missing author.name`);
  }
});

test('robots.txt allows crawling and points to sitemap.xml', () => {
  const robots = readWeb('robots.txt');
  assert.match(robots, /^User-agent:\s*\*/m);
  assert.match(robots, /^Allow:\s*\//m);
  assert.match(robots, new RegExp(`^Sitemap:\\s*${SITE_URL}sitemap\\.xml$`, 'm'));
});

test('sitemap.xml contains canonical site URL', () => {
  const xml = readWeb('sitemap.xml');
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset[^>]+sitemaps\.org\/schemas\/sitemap\/0\.9/);
  assert.match(xml, new RegExp(`<loc>${SITE_URL}</loc>`));
  assert.match(xml, /<\/urlset>\s*$/);
});

test('llms.txt is concise and links to README, source, and live demo', () => {
  const llms = readWeb('llms.txt');
  assert.match(llms, /^# keyword-search/m);
  assert.match(llms, /^> .+/m);
  assert.ok(llms.includes(SITE_URL));
  assert.ok(llms.includes(`${REPO_URL}/blob/master/README.md`));
  assert.ok(llms.includes('AhoCorasickAutomaton.java'));
  assert.ok(llms.includes('CONTRIBUTING.md'));
});

test('og.svg is a self-contained 1280x640 text SVG', () => {
  const svg = readWeb('og.svg');
  assert.match(svg, /<svg\b[^>]*width="1280"/);
  assert.match(svg, /<svg\b[^>]*height="640"/);
  assert.match(svg, /<svg\b[^>]*viewBox="0 0 1280 640"/);
  assert.doesNotMatch(svg, /data:image\/(png|jpeg|webp)/i);
  assert.doesNotMatch(svg, /\bhref="https?:\/\//i);
  assert.ok(svg.includes('keyword-search'));
  assert.ok(svg.includes('Aho-Corasick'));
  assert.match(svg, /<\/svg>\s*$/);
});

test('web/ contains no committed raster image binaries', () => {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        assert.doesNotMatch(entry.name, /\.(png|jpe?g|gif|webp|ico)$/i, `unexpected binary: ${full}`);
      }
    }
  };
  walk(WEB_DIR);
});
