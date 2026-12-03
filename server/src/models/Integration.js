const mongoose = require('mongoose');

const { Schema } = mongoose;

const PROVIDERS = ['gmail', 'slack', 'google-sheets', 'discord', 'openrouter', 'gemini'];

const integrationSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider: { type: String, enum: PROVIDERS, required: true },
    status: { type: String, enum: ['connected', 'disconnected', 'error', 'expired'], default: 'disconnected' },
    enabled: { type: Boolean, default: true },
    scopes: { type: [String], default: [] },
    accountLabel: { type: String, default: '' },
    // AES-256-GCM "iv:tag:cipher" strings; never returned by the API.
    accessTokenEncrypted: { type: String, default: null, select: false },
    refreshTokenEncrypted: { type: String, default: null, select: false },
    expiresAt: { type: Date, default: null },
    // Non-secret provider details, e.g. { guildId } for Discord or { teamId } for Slack.
    metadata: { type: Schema.Types.Mixed, default: {} },
    lastError: { type: String, default: null },
    lastCheckedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.accessTokenEncrypted;
        delete ret.refreshTokenEncrypted;
        return ret;
      },
    },
  }
);

integrationSchema.index({ owner: 1, provider: 1 }, { unique: true });

module.exports = mongoose.model('Integration', integrationSchema);
module.exports.PROVIDERS = PROVIDERS;
