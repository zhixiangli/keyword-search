import test from 'node:test';
import assert from 'node:assert/strict';

import { buildAutomaton } from '../automaton.js';
import { layoutAutomaton, computeArcPath } from '../layout.js';

test('layoutAutomaton assigns non-overlapping coordinates ordered by depth', () => {
  const ac = buildAutomaton(['he', 'she', 'hers', 'his']);
  const layout = layoutAutomaton(ac);

  assert.equal(layout.nodes.length, ac.nodes.length);
  assert.ok(layout.width > 0 && layout.height > 0);

  for (const node of ac.nodes) {
    const pos = layout.nodes[node.id];
    assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.y));
    assert.ok(pos.x > 0 && pos.x < layout.width);
    assert.ok(pos.y > 0 && pos.y < layout.height);
    if (node.parent !== null) {
      assert.ok(pos.y > layout.nodes[node.parent].y);
    }
  }

  // No two nodes occupy the same position or overlap within node diameter.
  for (let i = 0; i < layout.nodes.length; i += 1) {
    for (let j = i + 1; j < layout.nodes.length; j += 1) {
      const a = layout.nodes[i];
      const b = layout.nodes[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(dist >= layout.nodeRadius * 2, `nodes ${i} and ${j} overlap (${dist})`);
    }
  }
});

test('layoutAutomaton produces valid SVG paths for all goto edges and failure links', () => {
  const ac = buildAutomaton(['he', 'she', 'hers', 'his']);
  const layout = layoutAutomaton(ac);

  assert.equal(layout.edges.length, ac.edges.length);
  for (const edge of layout.edges) {
    assert.match(edge.d, /^M\s*-?\d+(\.\d+)?\s+-?\d+(\.\d+)?\s+L\s*-?\d+(\.\d+)?\s+-?\d+(\.\d+)?$/);
    assert.ok(Number.isFinite(edge.labelX) && Number.isFinite(edge.labelY));
  }

  assert.equal(layout.failLinks.length, ac.failLinks.length);
  for (const link of layout.failLinks) {
    assert.match(link.d, /^M\s+.+\s+Q\s+.+$/);
  }
});

test('layoutAutomaton handles single-root empty automaton cleanly', () => {
  const ac = buildAutomaton([]);
  const layout = layoutAutomaton(ac);
  assert.equal(layout.nodes.length, 1);
  assert.equal(layout.edges.length, 0);
  assert.equal(layout.failLinks.length, 0);
  assert.ok(layout.width >= 160 && layout.height >= 120);
});

test('computeArcPath handles distinct points and self-loops', () => {
  const arc = computeArcPath({ x: 100, y: 200 }, { x: 250, y: 120 }, { radius: 22 });
  assert.match(arc, /^M\s+.+\s+Q\s+.+$/);

  const loop = computeArcPath({ x: 100, y: 60 }, { x: 100, y: 60 }, { radius: 22 });
  assert.match(loop, /^M\s+.+\s+C\s+.+$/);
});
