/** One ordering algorithm is behind the planner, the loop check and the layout. */
const { step, arrow, chain } = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plan } = require('../src/agents/plannerAgent');
const { autoLayout } = require('../src/services/graphLayout');
const { validateGraph } = require('../src/services/nodeCatalog');
const { topologicalOrder } = require('../src/utils/topologicalOrder');

test('a step comes after everything it depends on', () => {
  const edges = [arrow('a', 'c'), arrow('b', 'c'), arrow('c', 'd'), arrow('a', 'd')];
  assert.deepEqual(topologicalOrder(['d', 'c', 'b', 'a'], edges).order, ['b', 'a', 'c', 'd']);
});

test('loops are reported, and arrows to nowhere are ignored', () => {
  const loop = topologicalOrder(['a', 'b', 'c'], [arrow('a', 'b'), arrow('b', 'c'), arrow('c', 'b')]);
  assert.deepEqual([loop.order, loop.hasCycle], [['a'], true]);
  assert.equal(topologicalOrder(['a'], [arrow('a', 'gone'), arrow('gone', 'a')]).hasCycle, false);
  assert.deepEqual(topologicalOrder([], []).order, []);
});

test('a loop back to the trigger cannot be planned', () => {
  const { nodes, edges } = chain(step('go', 'trigger.manual'), step('wait', 'logic.delay', { seconds: 1 }));
  assert.throws(() => plan({ nodes, edges: [...edges, arrow('wait', 'go')] }), /loop/);
});

test('a loop that the trigger does not reach does not stop the rest', () => {
  const { nodes, edges } = chain(step('go', 'trigger.manual'), step('wait', 'logic.delay', { seconds: 1 }));
  const stray = [step('x', 'logic.delay', { seconds: 1 }), step('y', 'logic.delay', { seconds: 1 })];
  const graph = { nodes: [...nodes, ...stray], edges: [...edges, arrow('x', 'y'), arrow('y', 'x')] };
  assert.deepEqual(plan(graph).plan, ['go', 'wait']);
  assert.ok(validateGraph(graph.nodes, graph.edges).warnings.some((w) => w.code === 'CYCLE'));
});

test('steps are drawn from left to right, with the "true" branch on top', () => {
  const nodes = ['go', 'check', 'no', 'yes', 'end'].map((id) => ({ id }));
  const edges = [arrow('go', 'check'), arrow('check', 'no', 'false'), arrow('check', 'yes', 'true'), arrow('yes', 'end'), arrow('go', 'end')];
  const at = Object.fromEntries(autoLayout(nodes, edges).map((n) => [n.id, n.position]));
  assert.deepEqual(['go', 'check', 'yes', 'no', 'end'].map((id) => at[id].x), [0, 300, 600, 600, 900]);
  assert.ok(at.yes.y < at.no.y);
});
