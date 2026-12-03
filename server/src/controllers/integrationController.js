const integrationService = require('../services/integrationService');

async function list(req, res) {
  res.json({ success: true, data: await integrationService.listIntegrations(req.user) });
}

async function status(req, res) {
  res.json({ success: true, data: await integrationService.statusSummary(req.user) });
}

/** Returns the consent URL; the client navigates to it (a redirect cannot carry the JWT). */
function startOAuth(req, res) {
  res.json({ success: true, data: integrationService.startOAuth(req.user, req.params.provider) });
}

async function oauthCallback(req, res) {
  res.redirect(302, await integrationService.handleCallback(req.params.provider, req.query));
}

function oauthError(req, res) {
  res.status(400).json({ success: false, error: integrationService.describeOAuthError(req.query.code, req.query.provider) });
}

async function update(req, res) {
  res.json({ success: true, data: await integrationService.updateConfig(req.user, req.body) });
}

async function test(req, res) {
  res.json({ success: true, data: await integrationService.testIntegration(req.user, req.params.provider) });
}

async function disconnect(req, res) {
  res.json({ success: true, data: await integrationService.disconnect(req.user, req.params.provider) });
}

module.exports = { list, status, startOAuth, oauthCallback, oauthError, update, test, disconnect };
