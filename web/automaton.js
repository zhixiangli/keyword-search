export const LIMITS = Object.freeze({
  maxKeywords: 40,
  maxKeywordChars: 240,
  maxTextLength: 400,
});

export const PRESETS = Object.freeze([
  Object.freeze({
    id: 'ushers',
    label: 'Classic: ushers',
    keywords: ['he', 'she', 'hers', 'his'],
    text: 'ushers',
    caseSensitive: true,
  }),
  Object.freeze({
    id: 'bobcome',
    label: 'README: bobcome',
    keywords: ['a', 'bc', 'def'],
    text: 'bobcome',
    caseSensitive: false,
  }),
  Object.freeze({
    id: 'abccab',
    label: 'Multi-fail: abccab',
    keywords: ['a', 'ab', 'bab', 'bc', 'bca', 'c', 'caa'],
    text: 'abccab',
    caseSensitive: true,
  }),
  Object.freeze({
    id: 'mobile',
    label: 'Mobile UA',
    keywords: ['ipad', 'iphone', 'android', 'mobile'],
    text: 'iPad Mobile/9B206',
    caseSensitive: false,
  }),
]);

export function formatChar(ch) {
  if (ch === ' ') return '␣';
  if (ch === '\t') return '⇥';
  if (ch === '\n') return '↵';
  if (ch === '\r') return '⏎';
  return ch;
}

export function formatPrefix(prefix) {
  if (prefix === '') return 'ε';
  let out = '';
  for (let i = 0; i < prefix.length; i += 1) {
    out += formatChar(prefix[i]);
  }
  return out;
}

function foldChar(ch, caseSensitive) {
  if (caseSensitive) return ch;
  const lower = ch.toLowerCase();
  return lower.length === 1 ? lower : ch;
}

function foldString(str, caseSensitive) {
  if (caseSensitive) return str;
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    out += foldChar(str[i], false);
  }
  return out;
}

export function parseKeywords(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? '').split(/[\r\n,]+/);
  const seen = new Set();
  const result = [];
  for (const part of parts) {
    const trimmed = String(part).trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function createNode(id, prefix, depth, parent, parentChar) {
  return {
    id,
    prefix,
    depth,
    parent,
    parentChar,
    goto: new Map(),
    fail: 0,
    directOutputs: [],
    outputs: [],
    isEnd: false,
  };
}

export function buildAutomaton(rawKeywords, options = {}) {
  const caseSensitive = options.caseSensitive !== false;
  const nodes = [createNode(0, '', 0, null, null)];
  const alphabetSet = new Set();
  const seenNormalized = new Set();
  const keywords = [];

  for (const raw of rawKeywords ?? []) {
    const display = String(raw);
    const normalized = foldString(display, caseSensitive);
    if (seenNormalized.has(normalized)) continue;
    seenNormalized.add(normalized);
    keywords.push({ display, normalized });

    let current = nodes[0];
    for (let i = 0; i < normalized.length; i += 1) {
      const ch = normalized[i];
      alphabetSet.add(ch);
      let nextId = current.goto.get(ch);
      if (nextId === undefined) {
        nextId = nodes.length;
        const nextNode = createNode(
          nextId,
          current.prefix + ch,
          current.depth + 1,
          current.id,
          ch,
        );
        nodes.push(nextNode);
        current.goto.set(ch, nextId);
      }
      current = nodes[nextId];
    }
    current.directOutputs.push(display);
  }

  // BFS to assign failure links and fold suffix outputs.
  const queue = [0];
  let head = 0;
  const bfsOrder = [];

  nodes[0].outputs = nodes[0].directOutputs.map((keyword) => ({
    keyword,
    normalized: foldString(keyword, caseSensitive),
    sourceState: 0,
    viaFail: false,
  }));
  nodes[0].isEnd = nodes[0].outputs.length > 0;

  while (head < queue.length) {
    const currentId = queue[head];
    head += 1;
    bfsOrder.push(currentId);
    const current = nodes[currentId];

    const sortedEntries = [...current.goto.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
    );

    for (const [ch, childId] of sortedEntries) {
      const child = nodes[childId];
      queue.push(childId);

      if (currentId === 0) {
        child.fail = 0;
      } else {
        let fallback = current.fail;
        while (fallback !== 0 && !nodes[fallback].goto.has(ch)) {
          fallback = nodes[fallback].fail;
        }
        child.fail = nodes[fallback].goto.get(ch) ?? 0;
      }

      const outputs = [];
      const outputSeen = new Set();
      for (const keyword of child.directOutputs) {
        const normalized = foldString(keyword, caseSensitive);
        outputSeen.add(normalized);
        outputs.push({ keyword, normalized, sourceState: childId, viaFail: false });
      }
      for (const suffix of nodes[child.fail].outputs) {
        if (suffix.normalized === '' || outputSeen.has(suffix.normalized)) continue;
        outputSeen.add(suffix.normalized);
        outputs.push({
          keyword: suffix.keyword,
          normalized: suffix.normalized,
          sourceState: suffix.sourceState,
          viaFail: true,
        });
      }
      child.outputs = outputs;
      child.isEnd = outputs.length > 0;
    }
  }

  const edges = [];
  const failLinks = [];
  for (const node of nodes) {
    const sortedEntries = [...node.goto.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
    );
    for (const [ch, to] of sortedEntries) {
      edges.push({ id: `e-${node.id}-${to}`, from: node.id, to, char: ch });
    }
    if (node.id !== 0) {
      failLinks.push({
        id: `f-${node.id}-${node.fail}`,
        from: node.id,
        to: node.fail,
        isRootTarget: node.fail === 0,
      });
    }
  }

  const alphabet = [...alphabetSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return {
    nodes,
    edges,
    failLinks,
    keywords,
    caseSensitive,
    alphabet,
    bfsOrder,
  };
}

function stateLabel(node) {
  return `q${node.id} ("${formatPrefix(node.prefix)}")`;
}

function emitSuffix(emitted) {
  if (emitted.length === 0) return '';
  const labels = emitted.map((m) => {
    const kw = m.keyword === '' ? '""' : `"${m.keyword}"`;
    return m.viaFail ? `${kw} via fail→q${m.sourceState}` : kw;
  });
  return ` Emit: ${labels.join(', ')}.`;
}

export function traceSearch(automaton, rawText, options = {}) {
  const mode = options.mode === 'dfa' ? 'dfa' : 'fail';
  const text = String(rawText ?? '');
  const { nodes, caseSensitive } = automaton;
  const steps = [];
  const allMatches = [];

  const collectOutputs = (node, endIndex, stepIndex) => {
    const emitted = [];
    for (const out of node.outputs) {
      const match = {
        id: allMatches.length,
        keyword: out.keyword,
        start: endIndex - out.normalized.length,
        end: endIndex,
        sourceState: out.sourceState,
        viaFail: out.viaFail,
        stepIndex,
      };
      allMatches.push(match);
      emitted.push(match);
    }
    return emitted;
  };

  const initialEmitted = collectOutputs(nodes[0], 0, 0);
  steps.push({
    index: 0,
    kind: 'start',
    from: 0,
    to: 0,
    charIndex: -1,
    char: null,
    scanChar: null,
    edge: null,
    failLink: null,
    failPath: [],
    emitted: initialEmitted,
    cumulativeMatchCount: allMatches.length,
    summary: `Start at root ${stateLabel(nodes[0])}.${emitSuffix(initialEmitted)}`,
  });

  let state = 0;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const scanChar = foldChar(char, caseSensitive);
    const shownChar = formatChar(scanChar);

    if (mode === 'dfa') {
      const direct = nodes[state].goto.get(scanChar);
      if (direct !== undefined) {
        const stepIndex = steps.length;
        const emitted = collectOutputs(nodes[direct], i + 1, stepIndex);
        steps.push({
          index: stepIndex,
          kind: 'goto',
          from: state,
          to: direct,
          charIndex: i,
          char,
          scanChar,
          edge: { from: state, to: direct, char: scanChar },
          failLink: null,
          failPath: [],
          emitted,
          cumulativeMatchCount: allMatches.length,
          summary: `Read '${shownChar}' at index ${i}: take goto('${shownChar}') from ${stateLabel(nodes[state])} to ${stateLabel(nodes[direct])}.${emitSuffix(emitted)}`,
        });
        state = direct;
      } else if (state === 0) {
        steps.push({
          index: steps.length,
          kind: 'root-stay',
          from: 0,
          to: 0,
          charIndex: i,
          char,
          scanChar,
          edge: null,
          failLink: null,
          failPath: [],
          emitted: [],
          cumulativeMatchCount: allMatches.length,
          summary: `Read '${shownChar}' at index ${i}: no goto('${shownChar}') from root q0; remain at q0.`,
        });
      } else {
        const failPath = [state];
        let fallback = state;
        while (fallback !== 0 && !nodes[fallback].goto.has(scanChar)) {
          fallback = nodes[fallback].fail;
          failPath.push(fallback);
        }
        const target = nodes[fallback].goto.get(scanChar) ?? 0;
        const stepIndex = steps.length;
        const emitted = target === 0 ? [] : collectOutputs(nodes[target], i + 1, stepIndex);
        const chain = failPath.map((id) => `q${id}`).join(' → ');
        steps.push({
          index: stepIndex,
          kind: 'dfa-fallback',
          from: state,
          to: target,
          charIndex: i,
          char,
          scanChar,
          edge: null,
          failLink: null,
          failPath,
          emitted,
          cumulativeMatchCount: allMatches.length,
          summary: `Read '${shownChar}' at index ${i}: precompiled DFA edge next['${shownChar}'] jumps from q${state} to ${stateLabel(nodes[target])} (folding ${chain}).${emitSuffix(emitted)}`,
        });
        state = target;
      }
      continue;
    }

    // Classic failure-link stepper mode: emit each fail hop explicitly.
    while (state !== 0 && !nodes[state].goto.has(scanChar)) {
      const nextFail = nodes[state].fail;
      steps.push({
        index: steps.length,
        kind: 'fail',
        from: state,
        to: nextFail,
        charIndex: i,
        char,
        scanChar,
        edge: null,
        failLink: { from: state, to: nextFail },
        failPath: [],
        emitted: [],
        cumulativeMatchCount: allMatches.length,
        summary: `No goto('${shownChar}') from ${stateLabel(nodes[state])}; follow failure link to ${stateLabel(nodes[nextFail])}.`,
      });
      state = nextFail;
    }

    const nextGoto = nodes[state].goto.get(scanChar);
    if (nextGoto !== undefined) {
      const stepIndex = steps.length;
      const emitted = collectOutputs(nodes[nextGoto], i + 1, stepIndex);
      steps.push({
        index: stepIndex,
        kind: 'goto',
        from: state,
        to: nextGoto,
        charIndex: i,
        char,
        scanChar,
        edge: { from: state, to: nextGoto, char: scanChar },
        failLink: null,
        failPath: [],
        emitted,
        cumulativeMatchCount: allMatches.length,
        summary: `Read '${shownChar}' at index ${i}: take goto('${shownChar}') from ${stateLabel(nodes[state])} to ${stateLabel(nodes[nextGoto])}.${emitSuffix(emitted)}`,
      });
      state = nextGoto;
    } else {
      steps.push({
        index: steps.length,
        kind: 'root-stay',
        from: 0,
        to: 0,
        charIndex: i,
        char,
        scanChar,
        edge: null,
        failLink: null,
        failPath: [],
        emitted: [],
        cumulativeMatchCount: allMatches.length,
        summary: `Read '${shownChar}' at index ${i}: no goto('${shownChar}') from root q0; remain at q0.`,
      });
    }
  }

  return {
    text,
    mode,
    steps,
    totalMatches: allMatches.length,
    allMatches,
  };
}
