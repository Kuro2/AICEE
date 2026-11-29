const mongoose = require('mongoose');

const usageLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  sessionId: {
    type: String,
    default: null
  },
  requestType: {
    type: String,
    enum: ['text', 'image', 'document_stub', 'qr_local', 'scan_rule', 'quiz'],
    required: true,
    index: true
  },
  model: {
    type: String,
    default: null
  },
  source: {
    type: String,
    default: null
  },
  promptTokens: {
    type: Number,
    default: 0
  },
  candidatesTokens: {
    type: Number,
    default: 0
  },
  totalTokens: {
    type: Number,
    default: 0
  },
  estimatedCostVnd: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  }
});

usageLogSchema.index({ userId: 1, createdAt: -1 });
usageLogSchema.index({ requestType: 1, createdAt: -1 });

module.exports = mongoose.model('UsageLog', usageLogSchema);
