const mongoose = require('mongoose');

const { Schema } = mongoose;

const STATUSES = ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'RETRYING', 'PAUSED', 'CANCELLED'];
const TERMINAL = ['COMPLETED', 'FAILED', 'CANCELLED'];

const executionSchema = new Schema(
  {
    workflow: { type: Schema.Types.ObjectId, ref: 'Workflow', index: true },
    workflowName: { type: String, default: '' },
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Immutable copy of the graph at run time; later edits never change past runs.
    workflowSnapshot: {
      nodes: { type: Array, default: [] },
      edges: { type: Array, default: [] },
      trigger: { type: Schema.Types.Mixed, default: {} },
      version: { type: Number, default: 1 },
    },
    status: { type: String, enum: STATUSES, default: 'PENDING', index: true },
    currentNodeId: { type: String, default: null },
    // nodeId -> { status: pending|running|success|failed|skipped, output, error, attempts, startedAt, completedAt, durationMs }
    nodeStates: { type: Schema.Types.Mixed, default: {} },
    plan: { type: [String], default: [] },
    input: { type: Schema.Types.Mixed, default: {} },
    output: { type: Schema.Types.Mixed, default: null },
    error: {
      code: { type: String, default: null },
      message: { type: String, default: null },
      classification: { type: String, default: null },
      nodeId: { type: String, default: null },
    },
    retryCount: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    plannerConfidence: { type: Number, default: null },
    langGraph: { type: String, enum: ['available', 'not-installed', null], default: null },
    triggeredBy: { type: String, enum: ['manual', 'schedule', 'webhook', 'event', 'retry'], default: 'manual' },
    retryOf: { type: Schema.Types.ObjectId, ref: 'Execution', default: null },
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

executionSchema.index({ owner: 1, createdAt: -1 });
// Counts per status on the dashboard and the runs page.
executionSchema.index({ owner: 1, status: 1, createdAt: -1 });
// Runs of one workflow, and the list of workflow names, without reading the (large) runs themselves.
executionSchema.index({ owner: 1, workflow: 1, createdAt: 1, workflowName: 1 });

module.exports = mongoose.model('Execution', executionSchema);
module.exports.STATUSES = STATUSES;
module.exports.TERMINAL = TERMINAL;
