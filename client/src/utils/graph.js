/** Client-side graph helpers. Mirrors server/src/services/nodeCatalog.js validation rules. */

export function isEmptyValue(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

export function missingFields(def, config = {}) {
  if (!def) return [];
  return def.configSchema.filter((f) => f.required && isEmptyValue(config?.[f.name])).map((f) => f.name);
}

/** Returns a JSON parse error message for json fields, or null. */
export function jsonFieldError(value) {
  if (isEmptyValue(value)) return null;
  // Templates like {{n1.output.x}} are allowed inside JSON strings only.
  try {
    JSON.parse(value);
    return null;
  } catch (e) {
    return 'Invalid JSON';
  }
}

/** All nodes upstream of nodeId (breadth-first over incoming edges), closest first. */
export function upstreamNodes(nodeId, nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set([nodeId]);
  const result = [];
  let frontier = [nodeId];
  while (frontier.length) {
    const next = [];
    frontier.forEach((id) => {
      edges
        .filter((e) => e.target === id && !seen.has(e.source))
        .forEach((e) => {
          seen.add(e.source);
          if (byId.has(e.source)) {
            result.push(byId.get(e.source));
            next.push(e.source);
          }
        });
    });
    frontier = next;
  }
  return result;
}

/** Summarizes problems for the settings panel and the save toast. */
export function graphIssues(nodes, edges, catalogByType) {
  const issues = [];
  const triggers = nodes.filter((n) => catalogByType[n.data.nodeType]?.category === 'trigger');
  if (nodes.length === 0) issues.push({ level: 'warning', message: 'The workflow has no nodes' });
  else if (triggers.length === 0) issues.push({ level: 'warning', message: 'Add a trigger node to start the workflow' });
  if (triggers.length > 1) issues.push({ level: 'error', message: 'A workflow can only have one trigger' });

  nodes.forEach((n) => {
    const missing = missingFields(catalogByType[n.data.nodeType], n.data.config);
    if (missing.length) {
      issues.push({ level: 'warning', nodeId: n.id, message: `"${n.data.label}" is missing: ${missing.join(', ')}` });
    }
  });

  if (nodes.length > 1) {
    const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
    nodes.forEach((n) => {
      if (!connected.has(n.id)) issues.push({ level: 'warning', nodeId: n.id, message: `"${n.data.label}" is not connected` });
    });
  }
  return issues;
}

/**
 * Execution order a planner would follow: topological order from the trigger,
 * with depth (step number) for each node. Nodes in a cycle are left out.
 */
export function executionPlan(nodes, edges) {
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  edges.forEach((e) => indeg.has(e.target) && indeg.set(e.target, indeg.get(e.target) + 1));
  const depth = new Map();
  const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  queue.forEach((id) => depth.set(id, 0));
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    edges
      .filter((e) => e.source === id)
      .forEach((e) => {
        depth.set(e.target, Math.max(depth.get(e.target) ?? 0, depth.get(id) + 1));
        indeg.set(e.target, indeg.get(e.target) - 1);
        if (indeg.get(e.target) === 0) queue.push(e.target);
      });
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return order.map((id) => ({
    node: byId.get(id),
    step: depth.get(id),
    branch: edges.find((e) => e.target === id)?.sourceHandle || null,
  }));
}

export function newNodeId() {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36);
  return `n_${rand.replace(/-/g, '').slice(0, 8)}`;
}

export function defaultConfig(def) {
  const config = {};
  def?.configSchema.forEach((f) => {
    if (f.default !== undefined) config[f.name] = f.default;
  });
  return config;
}
