/**
 * Left-to-right auto layout: each node's column is its longest distance from a root;
 * nodes in the same column are stacked and centered vertically.
 */
const COL_WIDTH = 300;
const ROW_HEIGHT = 140;

function autoLayout(nodes, edges) {
  const ids = nodes.map((n) => n.id);
  const incoming = new Map(ids.map((id) => [id, []]));
  const outgoing = new Map(ids.map((id) => [id, []]));
  edges.forEach((e) => {
    if (incoming.has(e.target) && outgoing.has(e.source)) {
      incoming.get(e.target).push(e.source);
      outgoing.get(e.source).push({ target: e.target, handle: e.sourceHandle });
    }
  });

  // Longest-path depth via Kahn's order; nodes left over (cycles) go to column 0.
  const depth = new Map(ids.map((id) => [id, 0]));
  const indeg = new Map(ids.map((id) => [id, incoming.get(id).length]));
  const queue = ids.filter((id) => indeg.get(id) === 0);
  while (queue.length) {
    const id = queue.shift();
    outgoing.get(id).forEach(({ target }) => {
      depth.set(target, Math.max(depth.get(target), depth.get(id) + 1));
      indeg.set(target, indeg.get(target) - 1);
      if (indeg.get(target) === 0) queue.push(target);
    });
  }

  const columns = new Map();
  nodes.forEach((n) => {
    const d = depth.get(n.id);
    if (!columns.has(d)) columns.set(d, []);
    columns.get(d).push(n.id);
  });

  // Keep "true" branches above "false" branches.
  const branchRank = (id) => {
    const handle = edges.find((e) => e.target === id)?.sourceHandle;
    return handle === 'true' ? 0 : handle === 'false' ? 2 : 1;
  };

  const position = new Map();
  columns.forEach((colIds, d) => {
    colIds.sort((a, b) => branchRank(a) - branchRank(b));
    const offset = ((colIds.length - 1) * ROW_HEIGHT) / 2;
    colIds.forEach((id, i) => position.set(id, { x: d * COL_WIDTH, y: i * ROW_HEIGHT - offset }));
  });

  return nodes.map((n) => ({ ...n, position: position.get(n.id) }));
}

module.exports = { autoLayout };
