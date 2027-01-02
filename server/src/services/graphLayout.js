/**
 * Left-to-right auto layout: each node's column is its longest distance from a root;
 * nodes in the same column are stacked and centered vertically.
 */
const { topologicalOrder } = require('../utils/topologicalOrder');

const COL_WIDTH = 300;
const ROW_HEIGHT = 140;

function autoLayout(nodes, edges) {
  const ids = nodes.map((n) => n.id);
  // Nodes in a loop are not in `order`, so they stay in an early column.
  const { order, outgoing } = topologicalOrder(ids, edges);
  const depth = new Map(ids.map((id) => [id, 0]));
  order.forEach((id) => {
    outgoing.get(id).forEach(({ target }) => depth.set(target, Math.max(depth.get(target), depth.get(id) + 1)));
  });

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
