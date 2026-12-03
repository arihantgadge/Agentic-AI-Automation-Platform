const mongoose = require('mongoose');

const { Schema } = mongoose;

const AGENTS = ['planner', 'execution', 'validation', 'recovery', 'monitoring'];

const executionLogSchema = new Schema(
  {
    execution: { type: Schema.Types.ObjectId, ref: 'Execution', required: true, index: true },
    workflow: { type: Schema.Types.ObjectId, ref: 'Workflow' },
    nodeId: { type: String, default: null },
    agent: { type: String, enum: AGENTS, required: true },
    level: { type: String, enum: ['info', 'warning', 'error', 'success'], default: 'info' },
    eventType: { type: String, required: true },
    message: { type: String, default: '' },
    // Never contains decrypted tokens.
    metadata: { type: Schema.Types.Mixed, default: {} },
    seq: { type: Number, default: 0 },
    timestamp: { type: Date, default: Date.now },
  },
  {
    minimize: false,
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

executionLogSchema.index({ execution: 1, seq: 1 });

module.exports = mongoose.model('ExecutionLog', executionLogSchema);
module.exports.AGENTS = AGENTS;
