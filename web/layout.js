function round(value) {
  return Math.round(value * 100) / 100;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function computeArcPath(fromPos, toPos, options = {}) {
  const radius = options.radius ?? 22;
  const startPad = options.startPad ?? radius + 2;
  const endPad = options.endPad ?? radius + 6;

  const dx = toPos.x - fromPos.x;
  const dy = toPos.y - fromPos.y;
  const dist = Math.hypot(dx, dy);

  if (dist < 1e-3) {
    // Self-loop arching above the node.
    const sx = fromPos.x - radius * 0.6;
    const sy = fromPos.y - radius * 0.85;
    const ex = fromPos.x + radius * 0.6;
    const ey = fromPos.y - radius * 0.85;
    const c1x = fromPos.x - radius * 2.1;
    const c1y = fromPos.y - radius * 2.9;
    const c2x = fromPos.x + radius * 2.1;
    const c2y = fromPos.y - radius * 2.9;
    return `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(ex)} ${round(ey)}`;
  }

  let cx;
  let cy;
  if (Number.isFinite(options.cx) && Number.isFinite(options.cy)) {
    cx = options.cx;
    cy = options.cy;
  } else {
    const mx = (fromPos.x + toPos.x) / 2;
    const my = (fromPos.y + toPos.y) / 2;
    let nx = -dy / dist;
    let ny = dx / dist;
    const sign = options.sign ?? (ny > 0 ? -1 : 1);
    nx *= sign;
    ny *= sign;
    const bend = options.bend ?? clamp(dist * 0.24, 28, 84);
    cx = mx + nx * bend;
    cy = my + ny * bend;
  }

  const sdx = cx - fromPos.x;
  const sdy = cy - fromPos.y;
  const sLen = Math.hypot(sdx, sdy) || 1;
  const sx = fromPos.x + (sdx / sLen) * startPad;
  const sy = fromPos.y + (sdy / sLen) * startPad;

  const edx = toPos.x - cx;
  const edy = toPos.y - cy;
  const eLen = Math.hypot(edx, edy) || 1;
  const ex = toPos.x - (edx / eLen) * endPad;
  const ey = toPos.y - (edy / eLen) * endPad;

  return `M ${round(sx)} ${round(sy)} Q ${round(cx)} ${round(cy)} ${round(ex)} ${round(ey)}`;
}

export function layoutAutomaton(automaton, options = {}) {
  const nodeRadius = options.nodeRadius ?? 22;
  const horizontalGap = options.horizontalGap ?? 116;
  const levelGap = options.levelGap ?? 98;
  const paddingX = options.paddingX ?? 108;
  const paddingY = options.paddingY ?? 76;
  const bottomPadding = options.bottomPadding ?? 58;

  const { nodes, edges, failLinks } = automaton;
  const rawX = new Array(nodes.length).fill(0);
  let leafIndex = 0;

  function assignX(nodeId) {
    const node = nodes[nodeId];
    if (node.goto.size === 0) {
      rawX[nodeId] = leafIndex * horizontalGap;
      leafIndex += 1;
      return rawX[nodeId];
    }
    const children = [...node.goto.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map((entry) => entry[1]);
    const childXs = children.map((childId) => assignX(childId));
    rawX[nodeId] = (childXs[0] + childXs[childXs.length - 1]) / 2;
    return rawX[nodeId];
  }

  assignX(0);

  let minX = Infinity;
  let maxX = -Infinity;
  let maxDepth = 0;
  for (const node of nodes) {
    if (rawX[node.id] < minX) minX = rawX[node.id];
    if (rawX[node.id] > maxX) maxX = rawX[node.id];
    if (node.depth > maxDepth) maxDepth = node.depth;
  }

  const rootRawX = rawX[0];
  const minWidth = 280;
  const spanX = maxX - minX;
  const contentWidth = spanX + paddingX * 2;
  const width = Math.max(minWidth, contentWidth);
  const extraShiftX = (width - contentWidth) / 2;
  const shiftX = paddingX - minX + extraShiftX;

  const positions = nodes.map((node) => ({
    id: node.id,
    x: round(rawX[node.id] + shiftX),
    y: round(paddingY + node.depth * levelGap),
  }));

  const rootPos = positions[0];
  const height = Math.max(
    180,
    round(paddingY + maxDepth * levelGap + nodeRadius + bottomPadding),
  );

  // Build straight clipped goto edge paths.
  const edgePaths = edges.map((edge) => {
    const fromPos = positions[edge.from];
    const toPos = positions[edge.to];
    const dx = toPos.x - fromPos.x;
    const dy = toPos.y - fromPos.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    const sx = fromPos.x + ux * (nodeRadius + 2);
    const sy = fromPos.y + uy * (nodeRadius + 2);
    const ex = toPos.x - ux * (nodeRadius + 6);
    const ey = toPos.y - uy * (nodeRadius + 6);

    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2;
    // Slight offset toward the middle-upper part so labels stay crisp away from arrowheads.
    const labelX = round(mx);
    const labelY = round(my - 1);

    return {
      ...edge,
      d: `M ${round(sx)} ${round(sy)} L ${round(ex)} ${round(ey)}`,
      labelX,
      labelY,
    };
  });

  // Compute curved failure-link paths, sweeping root-targeted links gently outward.
  const failControlPoints = failLinks.map((link) => {
    const fromNode = nodes[link.from];
    const fromPos = positions[link.from];
    const toPos = positions[link.to];

    if (link.isRootTarget) {
      const side = rawX[link.from] <= rootRawX ? -1 : 1;
      const anchorX = side < 0 ? Math.min(fromPos.x, rootPos.x) : Math.max(fromPos.x, rootPos.x);
      const outward = clamp(42 + fromNode.depth * 24, 48, 128);
      const cx = anchorX + side * outward;
      const cy = (fromPos.y + rootPos.y) / 2 - 14;
      return { link, cx, cy };
    }

    const dx = toPos.x - fromPos.x;
    const dy = toPos.y - fromPos.y;
    const dist = Math.hypot(dx, dy) || 1;
    const mx = (fromPos.x + toPos.x) / 2;
    const my = (fromPos.y + toPos.y) / 2;

    let nx = -dy / dist;
    let ny = dx / dist;
    if (Math.abs(dx) < 12) {
      // Nearly vertical link (e.g. direct ancestor): push away from the center vertical edge.
      const side = rawX[link.from] <= rootRawX ? -1 : 1;
      nx = side;
      ny = 0;
    } else if (ny > 0) {
      // Prefer arching upward/outward rather than diving through deeper subtrees.
      nx = -nx;
      ny = -ny;
    }

    const bend = clamp(dist * 0.24, 30, 82);
    return { link, cx: mx + nx * bend, cy: my + ny * bend };
  });

  const failPaths = failControlPoints.map(({ link, cx, cy }) => ({
    ...link,
    d: computeArcPath(positions[link.from], positions[link.to], {
      radius: nodeRadius,
      cx,
      cy,
      endPad: nodeRadius + 7,
    }),
  }));

  // Compute viewBox bounds that safely encompass nodes and quadratic Bézier extrema
  // (for a quadratic Bézier, the curve stays within the convex hull of endpoints and midpoint/ctrl).
  let vbMinX = 0;
  let vbMaxX = width;
  let vbMinY = 0;
  let vbMaxY = height;
  for (const { link, cx, cy } of failControlPoints) {
    const a = positions[link.from];
    const b = positions[link.to];
    // At t = 0.5, point is 0.25*a + 0.5*c + 0.25*b; pad generously.
    const px = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
    const py = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
    vbMinX = Math.min(vbMinX, px - 24);
    vbMaxX = Math.max(vbMaxX, px + 24);
    vbMinY = Math.min(vbMinY, py - 24);
    vbMaxY = Math.max(vbMaxY, py + 24);
  }

  return {
    nodeRadius,
    width: round(vbMaxX - vbMinX),
    height: round(vbMaxY - vbMinY),
    viewBox: `${round(vbMinX)} ${round(vbMinY)} ${round(vbMaxX - vbMinX)} ${round(vbMaxY - vbMinY)}`,
    nodes: positions,
    edges: edgePaths,
    failLinks: failPaths,
  };
}
