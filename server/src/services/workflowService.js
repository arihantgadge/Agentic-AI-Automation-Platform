const mongoose = require('mongoose');
const Workflow = require('../models/Workflow');
const { AppError } = require('../utils/AppError');
const { getNodeDefinition, validateGraph } = require('./nodeCatalog');

const MAX_STRING = 10000;
const SORTS = {
  updatedAt: { updatedAt: 1 },
  '-updatedAt': { updatedAt: -1 },
  createdAt: { createdAt: 1 },
  '-createdAt': { createdAt: -1 },
  name: { name: 1 },
  '-name': { name: -1 },
  '-lastExecutedAt': { lastExecutedAt: -1 },
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Keeps only primitive config values for fields the node type defines. */
function sanitizeConfig(def, config) {
  const clean = {};
  if (!config || typeof config !== 'object') return clean;
  def.configSchema.forEach((field) => {
    const value = config[field.name];
    if (value === undefined || value === null) return;
    if (typeof value === 'string') clean[field.name] = value.slice(0, MAX_STRING);
    else if (typeof value === 'number' && Number.isFinite(value)) clean[field.name] = value;
    else if (typeof value === 'boolean') clean[field.name] = value;
  });
  return clean;
}

/** Normalizes React Flow nodes/edges coming from the client into the stored shape. */
function sanitizeGraph(nodes = [], edges = []) {
  const cleanNodes = nodes.map((n) => {
    const nodeType = n?.data?.nodeType;
    const def = getNodeDefinition(nodeType);
    return {
      id: String(n?.id || '').slice(0, 64),
      type: 'agentNode',
      position: {
        x: Number.isFinite(n?.position?.x) ? n.position.x : 0,
        y: Number.isFinite(n?.position?.y) ? n.position.y : 0,
      },
      data: {
        label: String(n?.data?.label || def?.label || nodeType || '').slice(0, 120),
        nodeType: String(nodeType || ''),
        category: def?.category,
        config: def ? sanitizeConfig(def, n?.data?.config) : {},
      },
    };
  });

  const cleanEdges = edges.map((e) => ({
    id: String(e?.id || `e_${e?.source}_${e?.target}`).slice(0, 160),
    source: String(e?.source || ''),
    target: String(e?.target || ''),
    sourceHandle: e?.sourceHandle ? String(e.sourceHandle).slice(0, 32) : null,
    targetHandle: e?.targetHandle ? String(e.targetHandle).slice(0, 32) : null,
    label: e?.label ? String(e.label).slice(0, 60) : '',
  }));

  return { nodes: cleanNodes, edges: cleanEdges };
}

function deriveTrigger(nodes) {
  const triggerNode = nodes.find((n) => n.data.category === 'trigger');
  return triggerNode ? { type: triggerNode.data.nodeType, config: triggerNode.data.config } : { type: null, config: {} };
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return undefined;
  return [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 20);
}

/** Validates the graph; throws on structural errors, returns the validation report otherwise. */
function assertGraph(nodes, edges, status) {
  const report = validateGraph(nodes, edges);
  if (report.errors.length) {
    throw new AppError('VALIDATION_ERROR', report.errors[0].message, report.errors);
  }
  if (status === 'active' && report.warnings.length) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Fix these before activating: ${report.warnings[0].message}`,
      report.warnings
    );
  }
  return report;
}

async function findOwned(user, id, { allowAdminRead = false } = {}) {
  if (!mongoose.isValidObjectId(id)) throw new AppError('NOT_FOUND', 'Workflow not found');
  const filter = { _id: id };
  if (!(allowAdminRead && user.role === 'admin')) filter.owner = user.id;
  const workflow = await Workflow.findOne(filter);
  if (!workflow) throw new AppError('NOT_FOUND', 'Workflow not found');
  return workflow;
}

function withValidation(workflow) {
  const json = workflow.toJSON();
  json.validation = validateGraph(json.nodes, json.edges);
  return json;
}

async function listWorkflows(user, query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 12));
  const filter = { owner: user.id };

  if (query.status) filter.status = query.status;
  if (query.tag) filter.tags = String(query.tag).toLowerCase();
  if (query.search) {
    const rx = new RegExp(escapeRegex(String(query.search).slice(0, 100)), 'i');
    filter.$or = [{ name: rx }, { description: rx }, { tags: rx }];
  }

  const sort = SORTS[query.sort] || SORTS['-updatedAt'];
  const [items, total, tags] = await Promise.all([
    Workflow.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-nodes.data.config -edges'),
    Workflow.countDocuments(filter),
    Workflow.distinct('tags', { owner: user.id }),
  ]);

  return {
    items: items.map((w) => {
      const json = w.toJSON();
      json.nodeCount = json.nodes.length;
      json.nodeTypes = [...new Set(json.nodes.map((n) => n.data.nodeType))];
      delete json.nodes;
      return json;
    }),
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), tags: tags.sort() },
  };
}

async function createWorkflow(user, body) {
  const { nodes, edges } = sanitizeGraph(body.nodes, body.edges);
  const status = body.status || 'draft';
  assertGraph(nodes, edges, status);

  const workflow = await Workflow.create({
    name: body.name?.trim() || 'Untitled workflow',
    description: body.description || '',
    owner: user.id,
    status,
    nodes,
    edges,
    trigger: deriveTrigger(nodes),
    tags: cleanTags(body.tags) || [],
    generatedBy: body.generatedBy || 'manual',
    sourcePrompt: body.sourcePrompt || '',
  });
  return withValidation(workflow);
}

async function getWorkflow(user, id) {
  const workflow = await findOwned(user, id, { allowAdminRead: true });
  return withValidation(workflow);
}

async function updateWorkflow(user, id, body) {
  const workflow = await findOwned(user, id);

  if (body.version !== undefined && Number(body.version) !== workflow.version) {
    throw new AppError(
      'CONFLICT',
      `This workflow was changed elsewhere (you have v${body.version}, latest is v${workflow.version}). Reload to get the latest version.`
    );
  }

  if (body.nodes !== undefined || body.edges !== undefined) {
    const { nodes, edges } = sanitizeGraph(
      body.nodes !== undefined ? body.nodes : workflow.toJSON().nodes,
      body.edges !== undefined ? body.edges : workflow.toJSON().edges
    );
    workflow.nodes = nodes;
    workflow.edges = edges;
    workflow.trigger = deriveTrigger(nodes);
  }
  if (body.name !== undefined) workflow.name = body.name.trim() || 'Untitled workflow';
  if (body.description !== undefined) workflow.description = body.description;
  if (body.tags !== undefined) workflow.tags = cleanTags(body.tags);
  if (body.status !== undefined) workflow.status = body.status;

  const json = workflow.toJSON();
  assertGraph(json.nodes, json.edges, workflow.status);

  workflow.version += 1;
  await workflow.save();
  return withValidation(workflow);
}

async function duplicateWorkflow(user, id) {
  const source = await findOwned(user, id, { allowAdminRead: true });
  const json = source.toJSON();
  const copy = await Workflow.create({
    name: `${json.name} (copy)`.slice(0, 120),
    description: json.description,
    owner: user.id,
    status: 'draft',
    nodes: json.nodes,
    edges: json.edges,
    trigger: json.trigger,
    tags: json.tags,
    generatedBy: json.generatedBy,
    sourcePrompt: json.sourcePrompt,
    version: 1,
  });
  return withValidation(copy);
}

async function deleteWorkflow(user, id) {
  const workflow = await findOwned(user, id);
  // Executions (Phase 4) keep their own immutable snapshot, so they stay readable after this.
  await workflow.deleteOne();
  return { id };
}

async function getDashboard(user) {
  const ownerId = new mongoose.Types.ObjectId(user.id);
  const [byStatusRaw, recent] = await Promise.all([
    Workflow.aggregate([{ $match: { owner: ownerId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Workflow.find({ owner: user.id }).sort({ updatedAt: -1 }).limit(5).select('name status version updatedAt tags nodes.data.nodeType'),
  ]);

  const byStatus = { draft: 0, active: 0, paused: 0, archived: 0 };
  byStatusRaw.forEach((s) => {
    byStatus[s._id] = s.count;
  });
  const totalWorkflows = Object.values(byStatus).reduce((a, b) => a + b, 0);

  // Execution metrics are added by executionService.getStats (combined in the controller).
  return {
    totalWorkflows,
    activeWorkflows: byStatus.active,
    byStatus,
    recentWorkflows: recent.map((w) => {
      const json = w.toJSON();
      json.nodeCount = json.nodes.length;
      delete json.nodes;
      return json;
    }),
  };
}

module.exports = {
  listWorkflows,
  createWorkflow,
  getWorkflow,
  updateWorkflow,
  duplicateWorkflow,
  deleteWorkflow,
  getDashboard,
  sanitizeGraph,
};
