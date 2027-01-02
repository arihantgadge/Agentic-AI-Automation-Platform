/**
 * Kahn's algorithm, shared by the planner, the workflow check and the auto layout. O(V + E).
 * Edges that name an unknown node are ignored.
 *
 * @param {Iterable<string>} ids node ids
 * @param {{ source: string, target: string }[]} edges
 * @returns {{ order: string[], hasCycle: boolean, outgoing: Map<string, object[]> }}
 *   `order` leaves out every node that is in a loop or behind one.
 */
function topologicalOrder(ids, edges) {
  const indegree = new Map();
  const outgoing = new Map();
  for (const id of ids) {
    indegree.set(id, 0);
    outgoing.set(id, []);
  }
  edges.forEach((edge) => {
    if (!indegree.has(edge.source) || !indegree.has(edge.target)) return;
    outgoing.get(edge.source).push(edge);
    indegree.set(edge.target, indegree.get(edge.target) + 1);
  });

  // `order` is also the queue: nodes are appended when they become ready and read from the front.
  const order = [...indegree.keys()].filter((id) => indegree.get(id) === 0);
  for (let i = 0; i < order.length; i += 1) {
    outgoing.get(order[i]).forEach(({ target }) => {
      indegree.set(target, indegree.get(target) - 1);
      if (indegree.get(target) === 0) order.push(target);
    });
  }
  return { order, hasCycle: order.length !== indegree.size, outgoing };
}

module.exports = { topologicalOrder };
