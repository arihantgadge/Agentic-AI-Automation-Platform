const notificationService = require('../services/notificationService');

async function list(req, res) {
  const { items, unread } = await notificationService.list(req.user, {
    limit: req.query.limit,
    unreadOnly: req.query.unreadOnly === 'true',
  });
  res.json({ success: true, data: items, meta: { unread } });
}

async function markRead(req, res) {
  res.json({ success: true, data: await notificationService.markRead(req.user, req.params.id) });
}

async function markAllRead(req, res) {
  res.json({ success: true, data: await notificationService.markAllRead(req.user) });
}

module.exports = { list, markRead, markAllRead };
