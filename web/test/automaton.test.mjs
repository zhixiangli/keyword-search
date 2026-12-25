import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PRESETS,
  parseKeywords,
  buildAutomaton,
  traceSearch,
  formatChar,
} from '../automaton.js';

test('parseKeywords splits on newlines and commas, trims, drops empties, and deduplicates', () => {
  assert.deepEqual(
    parseKeywords('  he, she \n\n hers , he \r\n his ,  '),
    ['he', 'she', 'hers', 'his'],
  );
  assert.deepEqual(parseKeywords('   \n , \t '), []);
  assert.deepEqual(parseKeywords('hello world\nfoo bar'), ['hello world', 'foo bar']);
});

test('buildAutomaton constructs classic he/she/hers/his trie, failure links, and folded outputs', () => {
  const ac = buildAutomaton(['he', 'she', 'hers', 'his']);
  assert.equal(ac.nodes.length, 10);

  const byPrefix = new Map(ac.nodes.map((n) => [n.prefix, n]));
  assert.equal(byPrefix.get('').fail, 0);
  assert.equal(byPrefix.get('h').fail, 0);
  assert.equal(byPrefix.get('s').fail, 0);
  assert.equal(byPrefix.get('he').fail, 0);
  assert.equal(byPrefix.get('sh').fail, byPrefix.get('h').id);
  assert.equal(byPrefix.get('she').fail, byPrefix.get('he').id);
  assert.equal(byPrefix.get('her').fail, 0);
  assert.equal(byPrefix.get('hers').fail, byPrefix.get('s').id);
  assert.equal(byPrefix.get('hi').fail, 0);
  assert.equal(byPrefix.get('his').fail, byPrefix.get('s').id);

  // Suffix output folding: "she" emits "she" (direct) and "he" (via fail).
  const she = byPrefix.get('she');
  assert.equal(she.isEnd, true);
  assert.deepEqual(she.directOutputs, ['she']);
  assert.deepEqual(
    she.outputs.map((o) => ({ keyword: o.keyword, viaFail: o.viaFail })),
    [
      { keyword: 'she', viaFail: false },
      { keyword: 'he', viaFail: true },
    ],
  );

  // Edges count equals nodes - 1 for a trie; failLinks equals nodes - 1 (all non-root states).
  assert.equal(ac.edges.length, 9);
  assert.equal(ac.failLinks.length, 9);
  assert.equal(ac.failLinks.filter((l) => !l.isRootTarget).length, 4);
});

test('traceSearch in fail mode traces ushers with explicit failure-link jump and exact matches', () => {
  const ac = buildAutomaton(['he', 'she', 'hers', 'his']);
  const trace = traceSearch(ac, 'ushers', { mode: 'fail' });

  // Steps: start, u(root-stay), s(goto), h(goto), e(goto -> she+he),
  //        r(fail she->he), r(goto he->her), s(goto her->hers -> hers)
  assert.equal(trace.steps.length, 8);
  assert.deepEqual(
    trace.steps.map((s) => s.kind),
    ['start', 'root-stay', 'goto', 'goto', 'goto', 'fail', 'goto', 'goto'],
  );

  const failStep = trace.steps[5];
  assert.equal(ac.nodes[failStep.from].prefix, 'she');
  assert.equal(ac.nodes[failStep.to].prefix, 'he');
  assert.equal(failStep.charIndex, 4);
  assert.equal(failStep.char, 'r');
  assert.deepEqual(failStep.failLink, { from: failStep.from, to: failStep.to });
  assert.equal(failStep.emitted.length, 0);

  assert.equal(trace.totalMatches, 3);
  assert.deepEqual(
    trace.allMatches.map((m) => ({
      keyword: m.keyword,
      start: m.start,
      end: m.end,
      viaFail: m.viaFail,
    })),
    [
      { keyword: 'she', start: 1, end: 4, viaFail: false },
      { keyword: 'he', start: 2, end: 4, viaFail: true },
      { keyword: 'hers', start: 2, end: 6, viaFail: false },
    ],
  );
  assert.equal(trace.steps.at(-1).cumulativeMatchCount, 3);
});

test('traceSearch in dfa mode uses exactly one transition per character and records failPath', () => {
  const ac = buildAutomaton(['he', 'she', 'hers', 'his']);
  const trace = traceSearch(ac, 'ushers', { mode: 'dfa' });

  // start + 6 characters = 7 steps.
  assert.equal(trace.steps.length, 7);
  assert.deepEqual(
    trace.steps.map((s) => s.kind),
    ['start', 'root-stay', 'goto', 'goto', 'goto', 'dfa-fallback', 'goto'],
  );

  const dfaStep = trace.steps[5];
  assert.equal(ac.nodes[dfaStep.from].prefix, 'she');
  assert.equal(ac.nodes[dfaStep.to].prefix, 'her');
  assert.deepEqual(
    dfaStep.failPath.map((id) => ac.nodes[id].prefix),
    ['she', 'he'],
  );

  assert.equal(trace.totalMatches, 3);
  assert.deepEqual(
    trace.allMatches.map((m) => [m.keyword, m.start, m.end]),
    [
      ['she', 1, 4],
      ['he', 2, 4],
      ['hers', 2, 6],
    ],
  );
});

test('traceSearch handles chained failure links and overlapping multi-outputs (abccab)', () => {
  const keywords = ['a', 'ab', 'bab', 'bc', 'bca', 'c', 'caa'];
  const ac = buildAutomaton(keywords);
  const failTrace = traceSearch(ac, 'abccab', { mode: 'fail' });
  const dfaTrace = traceSearch(ac, 'abccab', { mode: 'dfa' });

  const expected = [
    ['a', 0, 1],
    ['ab', 0, 2],
    ['bc', 1, 3],
    ['c', 2, 3],
    ['c', 3, 4],
    ['a', 4, 5],
    ['ab', 4, 6],
  ];
  assert.deepEqual(
    failTrace.allMatches.map((m) => [m.keyword, m.start, m.end]),
    expected,
  );
  assert.deepEqual(
    dfaTrace.allMatches.map((m) => [m.keyword, m.start, m.end]),
    expected,
  );
  // Ensure chained failure jump actually fires (e.g., bc -> c -> root).
  assert.ok(failTrace.steps.filter((s) => s.kind === 'fail').length >= 4);
});

test('buildAutomaton and traceSearch support case-insensitive mode and deduplicate folded duplicates', () => {
  const ac = buildAutomaton(['Java', 'java', 'Rust'], { caseSensitive: false });
  assert.equal(ac.keywords.length, 2);
  const trace = traceSearch(ac, 'hello JAVA & rust');
  assert.deepEqual(
    trace.allMatches.map((m) => [m.keyword, m.start, m.end]),
    [
      ['Java', 6, 10],
      ['Rust', 13, 17],
    ],
  );

  const cs = buildAutomaton(['Java'], { caseSensitive: true });
  assert.equal(traceSearch(cs, 'hello java').totalMatches, 0);
});

test('handles edge cases: empty keywords, empty text, empty-string keyword, Unicode, and no matches', () => {
  const emptyAc = buildAutomaton([]);
  assert.equal(emptyAc.nodes.length, 1);
  const emptyTrace = traceSearch(emptyAc, 'abc');
  assert.equal(emptyTrace.totalMatches, 0);
  assert.deepEqual(
    emptyTrace.steps.map((s) => s.kind),
    ['start', 'root-stay', 'root-stay', 'root-stay'],
  );

  const ac = buildAutomaton(['his']);
  const noText = traceSearch(ac, '');
  assert.equal(noText.steps.length, 1);
  assert.equal(noText.totalMatches, 0);

  const uni = traceSearch(buildAutomaton(['his']), 'a中文his');
  assert.deepEqual(
    uni.allMatches.map((m) => [m.keyword, m.start, m.end]),
    [['his', 3, 6]],
  );

  const emptyKw = buildAutomaton(['']);
  const emptyKwTrace = traceSearch(emptyKw, '');
  assert.equal(emptyKwTrace.totalMatches, 1);
  assert.deepEqual(emptyKwTrace.steps[0].emitted[0].keyword, '');
});

test('formatChar makes whitespace visible and leaves printable chars unchanged', () => {
  assert.equal(formatChar(' '), '␣');
  assert.equal(formatChar('\t'), '⇥');
  assert.equal(formatChar('\n'), '↵');
  assert.equal(formatChar('a'), 'a');
});

test('traceSearch matches naive substring oracle on repetitive overlapping patterns', () => {
  const cases = [
    { keywords: ['a', 'aa', 'aaa', 'ab', 'ba'], text: 'aaabaa' },
    { keywords: ['ana', 'nana', 'banana'], text: 'bananana' },
    { keywords: ['miss', 'issi', 'ssip', 'pi'], text: 'mississippi' },
    { keywords: ['in', 'tin', 'sting'], text: 'stinging' },
  ];
  const naive = (keywords, text) => {
    const hits = [];
    for (let end = 1; end <= text.length; end += 1) {
      for (const kw of keywords) {
        const start = end - kw.length;
        if (start >= 0 && text.slice(start, end) === kw) {
          hits.push(`${start}:${end}:${kw}`);
        }
      }
    }
    return hits.sort();
  };

  for (const { keywords, text } of cases) {
    const expected = naive(keywords, text);
    const ac = buildAutomaton(keywords);
    for (const mode of ['fail', 'dfa']) {
      const actual = traceSearch(ac, text, { mode })
        .allMatches.map((m) => `${m.start}:${m.end}:${m.keyword}`)
        .sort();
      assert.deepEqual(actual, expected, `${mode} mismatch on "${text}"`);
    }
  }
});

test('PRESETS are well-formed and produce non-empty matches matching both modes', () => {
  assert.ok(PRESETS.length >= 3);
  for (const preset of PRESETS) {
    assert.ok(preset.id && preset.label);
    const ac = buildAutomaton(preset.keywords, { caseSensitive: preset.caseSensitive });
    const f = traceSearch(ac, preset.text, { mode: 'fail' });
    const d = traceSearch(ac, preset.text, { mode: 'dfa' });
    assert.deepEqual(
      f.allMatches.map((m) => [m.keyword, m.start, m.end]),
      d.allMatches.map((m) => [m.keyword, m.start, m.end]),
      `mode mismatch on preset ${preset.id}`,
    );
    assert.ok(f.totalMatches > 0, `preset ${preset.id} should have at least one match`);
  }
});
