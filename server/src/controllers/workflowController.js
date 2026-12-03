const workflowService = require('../services/workflowService');
const aiService = require('../services/aiService');
const executionService = require('../services/executionService');
const scheduleService = require('../services/scheduleService');
const { getCatalog } = require('../services/nodeCatalog');

/** Adds { schedule: { active, nextRunAt } } so the editor can show when it runs next. */
function withSchedule(workflow) {
  const next = scheduleService.nextRunFor(workflow);
  return { ...workflow, schedule: { active: Boolean(next), nextRunAt: next } };
}

/** POST /workflows/generate - prompt -> workflow graph; saved only when `save: true`. */
async function generate(req, res) {
  const { prompt, save } = req.body;
  const { workflow, generatedBy, attempts } = await aiService.generateWorkflow(prompt.trim());
  let data = { ...workflow, generatedBy };
  if (save) {
    data = await workflowService.createWorkflow(req.user, data);
    await scheduleService.syncWorkflow(data.id);
  }
  res.status(save ? 201 : 200).json({ success: true, data: { workflow: data, generatedBy, attempts, saved: Boolean(save) } });
}

async function dashboard(req, res) {
  const [workflows, executions] = await Promise.all([
    workflowService.getDashboard(req.user),
    executionService.getStats(req.user),
  ]);
  res.json({ success: true, data: { ...workflows, ...executions } });
}

/** POST /workflows/:id/execute - queues a run; follow it via Socket.IO or /executions/:id/timeline. */
async function execute(req, res) {
  const data = await executionService.createExecution(req.user, req.params.id, { input: req.body?.input || {} });
  res.status(202).json({ success: true, data });
}

function catalog(_req, res) {
  res.json({ success: true, data: getCatalog() });
}

async function list(req, res) {
  const { items, meta } = await workflowService.listWorkflows(req.user, req.query);
  res.json({ success: true, data: items, meta });
}

async function create(req, res) {
  const data = await workflowService.createWorkflow(req.user, req.body);
  await scheduleService.syncWorkflow(data.id);
  res.status(201).json({ success: true, data: withSchedule(data) });
}

async function get(req, res) {
  const data = await workflowService.getWorkflow(req.user, req.params.id);
  res.json({ success: true, data: withSchedule(data) });
}

async function update(req, res) {
  const data = await workflowService.updateWorkflow(req.user, req.params.id, req.body);
  await scheduleService.syncWorkflow(data.id);
  res.json({ success: true, data: withSchedule(data) });
}

async function duplicate(req, res) {
  // Copies start as drafts, so they are never scheduled.
  const data = await workflowService.duplicateWorkflow(req.user, req.params.id);
  res.status(201).json({ success: true, data });
}

async function remove(req, res) {
  const data = await workflowService.deleteWorkflow(req.user, req.params.id);
  await scheduleService.syncWorkflow(req.params.id);
  res.json({ success: true, data });
}

module.exports = { dashboard, catalog, list, create, generate, get, update, duplicate, execute, remove };
