const mongoose = require('mongoose');

const { Schema } = mongoose;

const nodeSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, default: 'agentNode' },
    position: {
      x: { type: Number, default: 0 },
      y: { type: Number, default: 0 },
    },
    data: {
      label: { type: String, default: '' },
      nodeType: { type: String, required: true },
      category: { type: String, enum: ['trigger', 'action', 'ai', 'logic'] },
      config: { type: Schema.Types.Mixed, default: {} },
    },
  },
  { _id: false, minimize: false }
);

const edgeSchema = new Schema(
  {
    id: { type: String, required: true },
    source: { type: String, required: true },
    target: { type: String, required: true },
    sourceHandle: { type: String, default: null },
    targetHandle: { type: String, default: null },
    label: { type: String, default: '' },
  },
  { _id: false }
);

const workflowSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 2000 },
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['draft', 'active', 'paused', 'archived'], default: 'draft' },
    trigger: {
      type: { type: String, default: null },
      config: { type: Schema.Types.Mixed, default: {} },
    },
    nodes: { type: [nodeSchema], default: [] },
    edges: { type: [edgeSchema], default: [] },
    version: { type: Number, default: 1 },
    tags: { type: [String], default: [] },
    generatedBy: { type: String, enum: ['manual', 'openrouter', 'gemini', 'rule-based'], default: 'manual' },
    sourcePrompt: { type: String, default: '' },
    executionCount: { type: Number, default: 0 },
    lastExecutedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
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

workflowSchema.index({ owner: 1, updatedAt: -1 });
workflowSchema.index({ owner: 1, status: 1 });

module.exports = mongoose.model('Workflow', workflowSchema);
