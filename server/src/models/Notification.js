const mongoose = require('mongoose');

const { Schema } = mongoose;

const TYPES = [
  'execution.completed',
  'execution.failed',
  'execution.escalated',
  'integration.expired',
  'workflow.updated',
  'system',
];

const notificationSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    workflow: { type: Schema.Types.ObjectId, ref: 'Workflow', default: null },
    execution: { type: Schema.Types.ObjectId, ref: 'Execution', default: null },
    type: { type: String, enum: TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, default: '', maxlength: 2000 },
    read: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

notificationSchema.index({ owner: 1, createdAt: -1 });
notificationSchema.index({ owner: 1, read: 1 }); // unread count
notificationSchema.index({ execution: 1 }); // deleting runs

module.exports = mongoose.model('Notification', notificationSchema);
module.exports.TYPES = TYPES;
