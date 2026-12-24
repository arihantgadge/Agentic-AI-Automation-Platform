const executionService = require('../services/executionService');

async function list(req, res) {
  const { items, meta } = await executionService.listExecutions(req.user, req.query);
  res.json({ success: true, data: items, meta });
}

async function get(req, res) {
  res.json({ success: true, data: await executionService.getExecution(req.user, req.params.id) });
}

async function timeline(req, res) {
  res.json({ success: true, data: await executionService.getTimeline(req.user, req.params.id) });
}

async function pause(req, res) {
  res.json({ success: true, data: await executionService.pauseExecution(req.user, req.params.id) });
}

async function resume(req, res) {
  res.json({ success: true, data: await executionService.resumeExecution(req.user, req.params.id) });
}

async function cancel(req, res) {
  res.json({ success: true, data: await executionService.cancelExecution(req.user, req.params.id) });
}

async function retry(req, res) {
  res.status(202).json({ success: true, data: await executionService.retryExecution(req.user, req.params.id) });
}

async function remove(req, res) {
  res.json({ success: true, data: await executionService.deleteExecution(req.user, req.params.id) });
}

async function removeMany(req, res) {
  res.json({ success: true, data: await executionService.deleteExecutions(req.user, req.query) });
}

module.exports = { list, get, timeline, pause, resume, cancel, retry, remove, removeMany };
