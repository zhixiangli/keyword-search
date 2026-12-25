import {
  LIMITS,
  PRESETS,
  parseKeywords,
  buildAutomaton,
  traceSearch,
  formatChar,
  formatPrefix,
} from './automaton.js';
import { layoutAutomaton, computeArcPath } from './layout.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const BADGE_LABELS = {
  start: 'START',
  goto: 'GOTO',
  fail: 'FAIL JUMP',
  'root-stay': 'STAY AT ROOT',
  'dfa-fallback': 'DFA EDGE',
};

const state = {
  automaton: null,
  layout: null,
  trace: null,
  stepIndex: 0,
  mode: 'fail',
  inspectedStateId: null,
  playing: false,
  timerId: null,
  speedMs: 900,
  svgRefs: {
    nodes: new Map(),
    edges: new Map(),
    failLinks: new Map(),
  },
  tapeCells: [],
  tableRows: new Map(),
};

const els = {
  presetList: document.getElementById('preset-list'),
  keywordsInput: document.getElementById('keywords-input'),
  textInput: document.getElementById('text-input'),
  keywordsMeta: document.getElementById('keywords-meta'),
  textMeta: document.getElementById('text-meta'),
  caseSensitive: document.getElementById('case-sensitive'),
  showRootFails: document.getElementById('show-root-fails'),
  modeFail: document.getElementById('mode-fail'),
  modeDfa: document.getElementById('mode-dfa'),
  inputWarning: document.getElementById('input-warning'),

  btnReset: document.getElementById('btn-reset'),
  btnBack: document.getElementById('btn-back'),
  btnPlay: document.getElementById('btn-play'),
  btnForward: document.getElementById('btn-forward'),
  iconPlay: document.getElementById('icon-play'),
  iconPause: document.getElementById('icon-pause'),
  labelPlay: document.getElementById('label-play'),
  stepSlider: document.getElementById('step-slider'),
  stepCounter: document.getElementById('step-counter'),
  speedSelect: document.getElementById('speed-select'),

  textTape: document.getElementById('text-tape'),
  stepBanner: document.getElementById('step-banner'),
  stepBadge: document.getElementById('step-badge'),
  stepSummary: document.getElementById('step-summary'),

  graphStats: document.getElementById('graph-stats'),
  trieSvg: document.getElementById('trie-svg'),
  trieSvgDesc: document.getElementById('trie-svg-desc'),
  layerFailLinks: document.getElementById('layer-fail-links'),
  layerEdges: document.getElementById('layer-edges'),
  layerOverlay: document.getElementById('layer-overlay'),
  layerNodes: document.getElementById('layer-nodes'),

  inspectorHeading: document.getElementById('inspector-heading'),
  btnClearInspect: document.getElementById('btn-clear-inspect'),
  stateInspector: document.getElementById('state-inspector'),
  matchesCount: document.getElementById('matches-count'),
  matchesList: document.getElementById('matches-list'),
  matchesEmpty: document.getElementById('matches-empty'),
  stateTableBody: document.getElementById('state-table-body'),
};

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function clampInputs(rawKeywords, rawText) {
  const warnings = [];
  const parsed = parseKeywords(rawKeywords);
  const kept = [];
  let charBudget = 0;
  let clippedKeywords = false;

  for (const kw of parsed) {
    if (kept.length >= LIMITS.maxKeywords || charBudget + kw.length > LIMITS.maxKeywordChars) {
      clippedKeywords = true;
      break;
    }
    kept.push(kw);
    charBudget += kw.length;
  }

  if (clippedKeywords) {
    warnings.push(
      `Kept the first ${kept.length} keywords to stay within the visualizer limit (${LIMITS.maxKeywords} keywords / ${LIMITS.maxKeywordChars} chars).`,
    );
  }

  let text = String(rawText ?? '');
  if (text.length > LIMITS.maxTextLength) {
    text = text.slice(0, LIMITS.maxTextLength);
    warnings.push(`Truncated input text to ${LIMITS.maxTextLength} characters for readability.`);
  }

  return { keywords: kept, text, warnings };
}

function stopPlayback() {
  if (state.timerId !== null) {
    window.clearInterval(state.timerId);
    state.timerId = null;
  }
  state.playing = false;
  els.btnPlay.setAttribute('aria-pressed', 'false');
  els.iconPlay.removeAttribute('hidden');
  els.iconPause.setAttribute('hidden', '');
  els.labelPlay.textContent = 'Play';
}

function startPlayback() {
  if (!state.trace || state.trace.steps.length <= 1) return;
  if (state.stepIndex >= state.trace.steps.length - 1) {
    state.stepIndex = 0;
    renderStep();
  }
  stopPlayback();
  state.playing = true;
  els.btnPlay.setAttribute('aria-pressed', 'true');
  els.iconPlay.setAttribute('hidden', '');
  els.iconPause.removeAttribute('hidden');
  els.labelPlay.textContent = 'Pause';
  state.timerId = window.setInterval(() => {
    if (state.stepIndex < state.trace.steps.length - 1) {
      state.stepIndex += 1;
      renderStep();
    } else {
      stopPlayback();
    }
  }, state.speedMs);
}

function goToStep(index, { keepPlaying = false } = {}) {
  if (!keepPlaying) stopPlayback();
  const maxIndex = Math.max(0, state.trace.steps.length - 1);
  state.stepIndex = Math.min(maxIndex, Math.max(0, index));
  state.inspectedStateId = null;
  renderStep();
}

function updatePresetButtons() {
  const currentKeywords = parseKeywords(els.keywordsInput.value).join('\n');
  const currentText = els.textInput.value;
  const currentCase = els.caseSensitive.checked;
  for (const btn of els.presetList.querySelectorAll('.preset-btn')) {
    const preset = PRESETS.find((p) => p.id === btn.dataset.presetId);
    const active =
      preset &&
      preset.keywords.join('\n') === currentKeywords &&
      preset.text === currentText &&
      preset.caseSensitive === currentCase;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

function renderPresets() {
  els.presetList.textContent = '';
  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dataset.presetId = preset.id;
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      els.keywordsInput.value = preset.keywords.join(', ');
      els.textInput.value = preset.text;
      els.caseSensitive.checked = preset.caseSensitive;
      rebuild();
    });
    els.presetList.appendChild(btn);
  }
}

function renderGraphStructure() {
  const { automaton, layout } = state;
  els.layerFailLinks.textContent = '';
  els.layerEdges.textContent = '';
  els.layerOverlay.textContent = '';
  els.layerNodes.textContent = '';
  state.svgRefs.nodes.clear();
  state.svgRefs.edges.clear();
  state.svgRefs.failLinks.clear();

  els.trieSvg.setAttribute('viewBox', layout.viewBox);
  els.trieSvg.style.minWidth = `${Math.min(Math.max(layout.width * 0.72, 280), 1100)}px`;
  els.trieSvg.style.width = `${layout.width}px`;
  els.trieSvg.classList.toggle('show-root-fails', els.showRootFails.checked);

  const nonRootFails = automaton.failLinks.filter((l) => !l.isRootTarget).length;
  els.graphStats.textContent = `${automaton.nodes.length} states · ${automaton.edges.length} goto · ${nonRootFails} non-root fail`;
  els.trieSvgDesc.textContent = `Trie with ${automaton.nodes.length} states, ${automaton.edges.length} goto edges, and ${nonRootFails} non-root failure links for keywords: ${automaton.keywords.map((k) => k.display).join(', ') || 'none'}.`;

  for (const link of layout.failLinks) {
    const path = svgEl('path', {
      d: link.d,
      class: `fail-path${link.isRootTarget ? ' is-root-target' : ''}`,
      'marker-end': 'url(#arrow-fail)',
      'data-from': link.from,
      'data-to': link.to,
    });
    const title = svgEl('title');
    title.textContent = `fail(q${link.from}) = q${link.to}`;
    path.appendChild(title);
    els.layerFailLinks.appendChild(path);
    state.svgRefs.failLinks.set(link.from, path);
  }

  for (const edge of layout.edges) {
    const group = svgEl('g', {
      class: 'goto-edge',
      'data-from': edge.from,
      'data-to': edge.to,
    });
    const path = svgEl('path', {
      d: edge.d,
      class: 'goto-path',
      'marker-end': 'url(#arrow-goto)',
    });
    const labelText = formatChar(edge.char);
    const pillW = Math.max(18, labelText.length * 8 + 8);
    const rect = svgEl('rect', {
      x: edge.labelX - pillW / 2,
      y: edge.labelY - 10,
      width: pillW,
      height: 20,
      rx: 6,
      class: 'goto-label-bg',
    });
    const text = svgEl('text', {
      x: edge.labelX,
      y: edge.labelY,
      class: 'goto-label-text',
    });
    text.textContent = labelText;
    const title = svgEl('title');
    title.textContent = `goto(q${edge.from}, '${labelText}') = q${edge.to}`;
    group.append(path, rect, text, title);
    els.layerEdges.appendChild(group);
    state.svgRefs.edges.set(edge.id, { group, path });
  }

  for (const node of automaton.nodes) {
    const pos = layout.nodes[node.id];
    const isSuffixOnly = node.isEnd && node.directOutputs.length === 0;
    const classes = ['trie-node'];
    if (node.isEnd) classes.push('is-end');
    if (isSuffixOnly) classes.push('is-suffix-only');

    const group = svgEl('g', {
      class: classes.join(' '),
      transform: `translate(${pos.x}, ${pos.y})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `State q${node.id}, prefix ${formatPrefix(node.prefix)}, fail to q${node.fail}${node.isEnd ? ', accepting' : ''}`,
      'data-state-id': node.id,
    });

    const halo = svgEl('circle', { r: layout.nodeRadius + 4, class: 'node-halo' });
    const circle = svgEl('circle', { r: layout.nodeRadius, class: 'node-circle' });
    group.append(halo, circle);

    if (node.isEnd) {
      group.appendChild(svgEl('circle', { r: layout.nodeRadius - 4.5, class: 'node-inner-ring' }));
    }

    const idText = svgEl('text', { x: 0, y: 0, class: 'node-id' });
    idText.textContent = `q${node.id}`;

    const rawPrefix = formatPrefix(node.prefix);
    const shortPrefix = rawPrefix.length > 9 ? `…${rawPrefix.slice(-8)}` : rawPrefix;
    const rootX = layout.nodes[0].x;
    let prefixAttrs;
    if (node.id === 0) {
      prefixAttrs = { x: 0, y: -(layout.nodeRadius + 16), class: 'node-prefix' };
    } else if (node.goto.size === 0) {
      prefixAttrs = { x: 0, y: layout.nodeRadius + 7, class: 'node-prefix' };
    } else if (pos.x <= rootX) {
      prefixAttrs = {
        x: -(layout.nodeRadius + 7),
        y: 0,
        class: 'node-prefix node-prefix-left',
      };
    } else {
      prefixAttrs = {
        x: layout.nodeRadius + 7,
        y: 0,
        class: 'node-prefix node-prefix-right',
      };
    }
    const prefixText = svgEl('text', prefixAttrs);
    prefixText.textContent = shortPrefix;

    const title = svgEl('title');
    const outSummary = node.outputs.length
      ? ` · outputs: ${node.outputs.map((o) => `"${o.keyword}"`).join(', ')}`
      : '';
    title.textContent = `q${node.id} ("${rawPrefix}") · fail → q${node.fail}${outSummary}`;

    group.append(idText, prefixText, title);

    const inspect = () => {
      const activeId = state.trace.steps[state.stepIndex].to;
      state.inspectedStateId = node.id === activeId ? null : node.id;
      renderStep();
    };
    group.addEventListener('click', inspect);
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        inspect();
      }
    });

    els.layerNodes.appendChild(group);
    state.svgRefs.nodes.set(node.id, group);
  }
}

function renderTapeStructure() {
  const { text, steps } = state.trace;
  els.textTape.textContent = '';
  state.tapeCells = [];

  if (text.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'tape-empty';
    empty.textContent = 'Empty input text — only step 0 (start) runs.';
    els.textTape.appendChild(empty);
    return;
  }

  const firstStepForChar = new Map();
  for (const step of steps) {
    if (step.charIndex >= 0 && !firstStepForChar.has(step.charIndex)) {
      firstStepForChar.set(step.charIndex, step.index);
    }
  }

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const shown = formatChar(ch);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tape-cell';
    btn.setAttribute('aria-label', `Character ${ch === ' ' ? 'space' : shown} at index ${i}`);

    const charSpan = document.createElement('span');
    charSpan.className = `tape-char${ch === ' ' || ch === '\t' ? ' is-space' : ''}`;
    charSpan.textContent = shown;

    const idxSpan = document.createElement('span');
    idxSpan.className = 'tape-idx';
    idxSpan.textContent = String(i);

    btn.append(charSpan, idxSpan);
    btn.addEventListener('click', () => {
      const target = firstStepForChar.get(i);
      if (target !== undefined) goToStep(target);
    });
    els.textTape.appendChild(btn);
    state.tapeCells.push(btn);
  }
}

function renderStateTableStructure() {
  const { automaton } = state;
  els.stateTableBody.textContent = '';
  state.tableRows.clear();

  for (const nodeId of automaton.bfsOrder) {
    const node = automaton.nodes[nodeId];
    const tr = document.createElement('tr');
    tr.dataset.stateId = String(node.id);

    const tdState = document.createElement('td');
    tdState.className = 'mono';
    tdState.textContent = `q${node.id}`;

    const tdPrefix = document.createElement('td');
    tdPrefix.className = 'mono';
    tdPrefix.textContent = formatPrefix(node.prefix);

    const tdDepth = document.createElement('td');
    tdDepth.className = 'mono';
    tdDepth.textContent = String(node.depth);

    const tdFail = document.createElement('td');
    tdFail.className = 'mono';
    tdFail.textContent = `q${node.fail}`;

    const tdGoto = document.createElement('td');
    tdGoto.className = 'mono';
    const gotoEntries = [...node.goto.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
    );
    tdGoto.textContent = gotoEntries.length
      ? gotoEntries.map(([ch, to]) => `${formatChar(ch)}→q${to}`).join(', ')
      : '—';

    const tdOut = document.createElement('td');
    tdOut.className = 'mono';
    tdOut.textContent = node.outputs.length
      ? node.outputs
          .map((o) => (o.viaFail ? `"${o.keyword}" (fail)` : `"${o.keyword}"`))
          .join(', ')
      : '—';

    const tdEnd = document.createElement('td');
    tdEnd.className = 'mono';
    tdEnd.textContent = node.isEnd ? 'true' : 'false';

    tr.append(tdState, tdPrefix, tdDepth, tdFail, tdGoto, tdOut, tdEnd);
    tr.addEventListener('click', () => {
      const activeId = state.trace.steps[state.stepIndex].to;
      state.inspectedStateId = node.id === activeId ? null : node.id;
      renderStep();
    });
    els.stateTableBody.appendChild(tr);
    state.tableRows.set(node.id, tr);
  }
}

function renderInspector(activeId) {
  const targetId = state.inspectedStateId ?? activeId;
  const isInspecting = state.inspectedStateId !== null && state.inspectedStateId !== activeId;
  const node = state.automaton.nodes[targetId];

  els.inspectorHeading.textContent = isInspecting ? 'Inspected State' : 'Active State';
  els.btnClearInspect.hidden = !isInspecting;

  els.stateInspector.textContent = '';

  const top = document.createElement('div');
  top.className = 'inspector-top';
  const title = document.createElement('span');
  title.className = 'state-title';
  title.textContent = `q${node.id}`;
  const prefixChip = document.createElement('span');
  prefixChip.className = 'state-prefix-chip';
  prefixChip.textContent = node.prefix === '' ? 'ε (root)' : `"${formatPrefix(node.prefix)}"`;
  top.append(title, prefixChip);

  const dl = document.createElement('dl');
  dl.className = 'kv-list';

  const addRow = (label, content) => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (typeof content === 'string') {
      dd.textContent = content;
    } else {
      dd.appendChild(content);
    }
    dl.append(dt, dd);
  };

  addRow('Depth', String(node.depth));

  const failChip = document.createElement('span');
  failChip.className = 'chip chip-fail';
  const failPrefix = formatPrefix(state.automaton.nodes[node.fail].prefix);
  failChip.textContent = `q${node.fail} ("${failPrefix}")`;
  addRow('Fail link', failChip);

  const gotoEntries = [...node.goto.entries()].sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
  );
  if (gotoEntries.length > 0) {
    const row = document.createElement('div');
    row.className = 'chip-row';
    for (const [ch, to] of gotoEntries) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = `'${formatChar(ch)}' → q${to}`;
      row.appendChild(chip);
    }
    addRow('Goto', row);
  } else {
    addRow('Goto', 'None (leaf state)');
  }

  if (node.outputs.length > 0) {
    const row = document.createElement('div');
    row.className = 'chip-row';
    for (const out of node.outputs) {
      const chip = document.createElement('span');
      chip.className = 'chip chip-match';
      chip.textContent = out.viaFail
        ? `"${out.keyword}" ← q${out.sourceState}`
        : `"${out.keyword}"`;
      row.appendChild(chip);
    }
    addRow('Outputs', row);
  } else {
    addRow('Outputs', 'None');
  }

  addRow('isEnd', node.isEnd ? 'true (accepting)' : 'false');

  els.stateInspector.append(top, dl);
}

function renderMatches(step) {
  const { allMatches, totalMatches } = state.trace;
  const visible = allMatches.filter((m) => m.stepIndex <= step.index);
  const newIds = new Set(step.emitted.map((m) => m.id));

  els.matchesCount.textContent = `${visible.length} / ${totalMatches}`;
  els.matchesList.textContent = '';

  if (visible.length === 0) {
    els.matchesEmpty.hidden = false;
    const atEnd = step.index === state.trace.steps.length - 1;
    els.matchesEmpty.textContent =
      atEnd && totalMatches === 0 ? 'No keywords match this input.' : 'No matches emitted yet.';
    return;
  }

  els.matchesEmpty.hidden = true;
  for (const match of visible) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `match-item-btn${newIds.has(match.id) ? ' is-new' : ''}`;

    const kw = document.createElement('span');
    kw.className = 'match-kw';
    kw.textContent = `"${match.keyword}"`;

    const meta = document.createElement('span');
    meta.className = 'match-meta';
    const origin = match.viaFail ? `fail→q${match.sourceState} · ` : '';
    meta.textContent = `[${match.start}, ${match.end}) · ${origin}step ${match.stepIndex}`;

    btn.append(kw, meta);
    btn.addEventListener('click', () => goToStep(match.stepIndex));
    li.appendChild(btn);
    els.matchesList.appendChild(li);
  }
}

function renderStep() {
  const { trace, automaton, layout, stepIndex } = state;
  const step = trace.steps[stepIndex];
  const lastIndex = trace.steps.length - 1;
  const activeId = step.to;
  const isEmitting = step.emitted.length > 0;
  const emitSources = new Set(step.emitted.filter((m) => m.viaFail).map((m) => m.sourceState));

  // Playback controls
  els.btnReset.disabled = stepIndex === 0;
  els.btnBack.disabled = stepIndex === 0;
  els.btnForward.disabled = stepIndex >= lastIndex;
  els.btnPlay.disabled = lastIndex === 0;
  els.stepSlider.max = String(lastIndex);
  els.stepSlider.value = String(stepIndex);
  els.stepCounter.textContent = `Step ${stepIndex} / ${lastIndex}`;

  // Step banner
  els.stepBanner.className = `step-banner kind-${step.kind}${isEmitting ? ' has-emit' : ''}`;
  els.stepBadge.textContent = isEmitting
    ? `${BADGE_LABELS[step.kind]} · MATCH`
    : BADGE_LABELS[step.kind];
  const doneSuffix =
    stepIndex === lastIndex && lastIndex > 0
      ? ` Done — ${trace.totalMatches} ${trace.totalMatches === 1 ? 'match' : 'matches'} total.`
      : '';
  els.stepSummary.textContent = `${step.summary}${doneSuffix}`;

  // Input tape highlights
  const matchedSoFar = new Set();
  const matchedNow = new Set();
  for (const m of trace.allMatches) {
    if (m.stepIndex > stepIndex) continue;
    for (let i = m.start; i < m.end; i += 1) {
      matchedSoFar.add(i);
      if (m.stepIndex === stepIndex) matchedNow.add(i);
    }
  }

  for (let i = 0; i < state.tapeCells.length; i += 1) {
    const cell = state.tapeCells[i];
    const isCurrent = i === step.charIndex;
    const isScanned = step.charIndex >= 0 && i < step.charIndex;
    cell.classList.toggle('is-current', isCurrent);
    cell.classList.toggle('is-fail-step', isCurrent && step.kind === 'fail');
    cell.classList.toggle('is-scanned', isScanned);
    cell.classList.toggle('is-matched', matchedSoFar.has(i));
    cell.classList.toggle('is-matched-now', matchedNow.has(i));
    if (isCurrent) {
      cell.setAttribute('aria-current', 'step');
    } else {
      cell.removeAttribute('aria-current');
    }
  }

  // SVG nodes
  for (const [id, group] of state.svgRefs.nodes.entries()) {
    const isActive = id === activeId;
    group.classList.toggle('is-active', isActive);
    group.classList.toggle('is-fail-active', isActive && step.kind === 'fail');
    group.classList.toggle('is-emitting', isActive && isEmitting);
    group.classList.toggle('is-emit-source', emitSources.has(id));
    group.classList.toggle('is-inspected', state.inspectedStateId === id);
  }

  // SVG goto edges
  const activeEdgeId = step.edge ? `e-${step.edge.from}-${step.edge.to}` : null;
  for (const [id, { group, path }] of state.svgRefs.edges.entries()) {
    const isActive = id === activeEdgeId;
    group.classList.toggle('is-active', isActive);
    path.setAttribute('marker-end', isActive ? 'url(#arrow-goto-active)' : 'url(#arrow-goto)');
  }

  // SVG failure links
  const activeFailFrom = step.failLink ? step.failLink.from : null;
  const inspectedId = state.inspectedStateId;
  for (const [fromId, path] of state.svgRefs.failLinks.entries()) {
    const isActive = fromId === activeFailFrom;
    const isInspected = fromId === inspectedId || (fromId === activeId && !isActive);
    path.classList.toggle('is-active', isActive);
    path.classList.toggle('is-inspected', isInspected && fromId !== activeFailFrom);
    path.setAttribute('marker-end', isActive ? 'url(#arrow-fail-active)' : 'url(#arrow-fail)');
  }

  // Transient overlay for root-stay self-loop or DFA fallback jump
  els.layerOverlay.textContent = '';
  if (step.kind === 'root-stay') {
    const rootPos = layout.nodes[0];
    const loop = svgEl('path', {
      d: computeArcPath(rootPos, rootPos, { radius: layout.nodeRadius }),
      class: 'overlay-stay',
      'marker-end': 'url(#arrow-stay)',
    });
    els.layerOverlay.appendChild(loop);
  } else if (step.kind === 'dfa-fallback') {
    const fromPos = layout.nodes[step.from];
    const toPos = layout.nodes[step.to];
    const arc = svgEl('path', {
      d: computeArcPath(fromPos, toPos, {
        radius: layout.nodeRadius,
        endPad: layout.nodeRadius + 7,
      }),
      class: 'overlay-dfa',
      'marker-end': 'url(#arrow-dfa)',
    });
    els.layerOverlay.appendChild(arc);
  }

  // Table row highlight
  for (const [id, row] of state.tableRows.entries()) {
    const isActive = id === activeId;
    row.classList.toggle('is-active', isActive);
    if (isActive) {
      row.setAttribute('aria-current', 'true');
    } else {
      row.removeAttribute('aria-current');
    }
  }

  renderInspector(activeId);
  renderMatches(step);

  // Keep meta counts accurate for current automaton
  const kwCount = automaton.keywords.length;
  els.keywordsMeta.textContent = `${kwCount} ${kwCount === 1 ? 'keyword' : 'keywords'}`;
  const textLen = trace.text.length;
  els.textMeta.textContent = `${textLen} ${textLen === 1 ? 'char' : 'chars'}`;
}

function rebuild() {
  stopPlayback();
  const { keywords, text, warnings } = clampInputs(
    els.keywordsInput.value,
    els.textInput.value,
  );

  if (warnings.length > 0) {
    els.inputWarning.textContent = warnings.join(' ');
    els.inputWarning.hidden = false;
  } else {
    els.inputWarning.textContent = '';
    els.inputWarning.hidden = true;
  }

  state.automaton = buildAutomaton(keywords, {
    caseSensitive: els.caseSensitive.checked,
  });
  state.layout = layoutAutomaton(state.automaton);
  state.trace = traceSearch(state.automaton, text, { mode: state.mode });
  state.stepIndex = 0;
  state.inspectedStateId = null;

  updatePresetButtons();
  renderGraphStructure();
  renderTapeStructure();
  renderStateTableStructure();
  renderStep();
}

function setMode(mode) {
  if (mode !== 'fail' && mode !== 'dfa') return;
  state.mode = mode;
  els.modeFail.classList.toggle('is-active', mode === 'fail');
  els.modeFail.setAttribute('aria-pressed', mode === 'fail' ? 'true' : 'false');
  els.modeDfa.classList.toggle('is-active', mode === 'dfa');
  els.modeDfa.setAttribute('aria-pressed', mode === 'dfa' ? 'true' : 'false');
  rebuild();
}

function bindEvents() {
  let debounceId = null;
  const scheduleRebuild = () => {
    window.clearTimeout(debounceId);
    debounceId = window.setTimeout(rebuild, 120);
  };

  els.keywordsInput.addEventListener('input', scheduleRebuild);
  els.textInput.addEventListener('input', scheduleRebuild);
  els.caseSensitive.addEventListener('change', rebuild);
  els.showRootFails.addEventListener('change', () => {
    els.trieSvg.classList.toggle('show-root-fails', els.showRootFails.checked);
  });

  els.modeFail.addEventListener('click', () => setMode('fail'));
  els.modeDfa.addEventListener('click', () => setMode('dfa'));

  els.btnReset.addEventListener('click', () => goToStep(0));
  els.btnBack.addEventListener('click', () => goToStep(state.stepIndex - 1));
  els.btnForward.addEventListener('click', () => goToStep(state.stepIndex + 1));
  els.btnPlay.addEventListener('click', () => {
    if (state.playing) {
      stopPlayback();
    } else {
      startPlayback();
    }
  });

  els.stepSlider.addEventListener('input', () => {
    goToStep(Number(els.stepSlider.value));
  });

  els.speedSelect.addEventListener('change', () => {
    state.speedMs = Number(els.speedSelect.value) || 900;
    if (state.playing) startPlayback();
  });

  els.btnClearInspect.addEventListener('click', () => {
    state.inspectedStateId = null;
    renderStep();
  });

  document.addEventListener('keydown', (event) => {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goToStep(state.stepIndex + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goToStep(state.stepIndex - 1);
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      goToStep(0);
    } else if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
      event.preventDefault();
      if (state.playing) {
        stopPlayback();
      } else {
        startPlayback();
      }
    }
  });
}

renderPresets();
bindEvents();
rebuild();
