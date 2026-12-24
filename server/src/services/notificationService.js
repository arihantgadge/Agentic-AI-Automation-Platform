const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const socketService = require('./socketService');
const { AppError } = require('../utils/AppError');

const PREF_BY_TYPE = {
  'execution.completed': 'onSuccess',
  'execution.failed': 'onFailure',
  'execution.escalated': 'onEscalation',
};

/** Creates a notification unless the user turned that type off; emits `notification:new`. */
async function create({ owner, workflow = null, execution = null, type, title, message = '' }) {
  const pref = PREF_BY_TYPE[type];
  if (pref) {
    const user = await User.findById(owner).select('preferences');
    if (user?.preferences?.notifications?.[pref] === false) return null;
  }
  const n = await Notification.create({
    owner,
    workflow,
    execution,
    type,
    title: title.slice(0, 200),
    message: message.slice(0, 2000),
  });
  const json = n.toJSON();
  socketService.emitToUser(owner, 'notification:new', json);
  return json;
}

async function list(user, { limit = 30, unreadOnly = false } = {}) {
  const filter = { owner: user.id };
  if (unreadOnly) filter.read = false;
  const [items, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 30, 100)),
    Notification.countDocuments({ owner: user.id, read: false }),
  ]);
  return { items: items.map((n) => n.toJSON()), unread };
}

async function markRead(user, id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError('NOT_FOUND', 'Notification not found');
  const n = await Notification.findOneAndUpdate({ _id: id, owner: user.id }, { read: true }, { new: true });
  if (!n) throw new AppError('NOT_FOUND', 'Notification not found');
  return n.toJSON();
}

async function markAllRead(user) {
  const res = await Notification.updateMany({ owner: user.id, read: false }, { read: true });
  return { updated: res.modifiedCount };
}

/** Notifications about deleted runs would only lead to a missing page. */
function removeFor(executionIds) {
  return Notification.deleteMany({ execution: { $in: executionIds } });
}

module.exports = { create, list, markRead, markAllRead, removeFor };
