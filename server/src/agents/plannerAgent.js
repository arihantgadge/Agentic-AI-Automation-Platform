/**
 * Planner agent: decides the order nodes run in and how confident it is the run will succeed.
 * Pure: works only on the workflow snapshot and the node catalog.
 */
const { getNodeDefinition, missingRequiredFields } = require('../services/nodeCatalog');
const { referencedNodes } = require('../utils/templateResolver');
const { StepError } = require('../utils/StepError');

/**
 * @returns {{ triggerId, plan: string[], confidence: number, reasoning: string[] }}
 * @throws StepError PLANNING_FAILED when the graph cannot be executed.
 */
function plan({ nodes, edges }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const triggers = nodes.filter((n) => getNodeDefinition(n.data?.nodeType)?.category === 'trigger');
  if (triggers.length !== 1) {
    throw new StepError('PLANNING_FAILED', triggers.length === 0 ? 'The workflow has no trigger' : 'The workflow has more than one trigger');
  }
  const unknown = nodes.find((n) => !getNodeDefinition(n.data?.nodeType));
  if (unknown) throw new StepError('PLANNING_FAILED', `Unknown node type "${unknown.data?.nodeType}"`);

  const triggerId = triggers[0].id;

  // Only nodes reachable from the trigger take part in the run.
  const reachable = new Set([triggerId]);
  const stack = [triggerId];
  while (stack.length) {
    const id = stack.pop();
    edges.filter((e) => e.source === id).forEach((e) => {
      if (!reachable.has(e.target) && byId.has(e.target)) {
        reachable.add(e.target);
        stack.push(e.target);
      }
    });
  }

  // Kahn's algorithm over the reachable subgraph.
  const sub = edges.filter((e) => reachable.has(e.source) && reachable.has(e.target));
  const indeg = new Map([...reachable].map((id) => [id, 0]));
  sub.forEach((e) => indeg.set(e.target, indeg.get(e.target) + 1));
  const queue = [triggerId];
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    sub.filter((e) => e.source === id).forEach((e) => {
      indeg.set(e.target, indeg.get(e.target) - 1);
      if (indeg.get(e.target) === 0) queue.push(e.target);
    });
  }
  if (order.length !== reachable.size) {
    throw new StepError('PLANNING_FAILED', 'The workflow contains a loop, so no execution order exists');
  }

  // Confidence: start certain, subtract for things that commonly fail at run time.
  const reasoning = [];
  let confidence = 1;
  const unreachable = nodes.length - reachable.size;
  if (unreachable > 0) {
    confidence -= 0.05 * unreachable;
    reasoning.push(`${unreachable} node(s) are not connected to the trigger and will not run`);
  }
  const position = new Map(order.map((id, i) => [id, i]));
  order.forEach((id) => {
    const node = byId.get(id);
    const def = getNodeDefinition(node.data.nodeType);
    const missing = missingRequiredFields(def, node.data.config);
    if (missing.length) {
      confidence -= 0.25;
      reasoning.push(`"${node.data.label}" is missing ${missing.join(', ')}`);
    }
    if (def.provider) {
      confidence -= 0.05;
      reasoning.push(`"${node.data.label}" depends on the ${def.provider} connection`);
    }
    referencedNodes(node.data.config).forEach((ref) => {
      if (!position.has(ref) || position.get(ref) >= position.get(id)) {
        confidence -= 0.1;
        reasoning.push(`"${node.data.label}" references ${ref}, which does not run before it`);
      }
    });
  });
  if (reasoning.length === 0) reasoning.push('All steps are configured and connected');

  return {
    triggerId,
    plan: order,
    confidence: Math.max(0.05, Math.round(confidence * 100) / 100),
    reasoning,
  };
}

module.exports = { plan };
