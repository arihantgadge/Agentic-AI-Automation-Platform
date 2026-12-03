const mongoose = require('mongoose');

const { Schema } = mongoose;

const agentMemorySchema = new Schema(
  {
    workflow: { type: Schema.Types.ObjectId, ref: 'Workflow', index: true },
    execution: { type: Schema.Types.ObjectId, ref: 'Execution', index: true },
    agent: { type: String, enum: ['planner', 'execution', 'validation', 'recovery', 'monitoring'], required: true },
    key: { type: String, required: true },
    value: { type: Schema.Types.Mixed, default: null },
    confidence: { type: Number, default: null, min: 0, max: 1 },
    scope: { type: String, enum: ['execution', 'workflow'], default: 'execution' },
  },
  { timestamps: true, minimize: false }
);

agentMemorySchema.index({ execution: 1, agent: 1, key: 1 });

module.exports = mongoose.model('AgentMemory', agentMemorySchema);
