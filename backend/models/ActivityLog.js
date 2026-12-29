const mongoose = require('mongoose');

const activityLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, required: true },
    actorRole: { type: String, default: 'system' },
    action: { type: String, required: true }, // e.g. 'task.created', 'leave.approved'
    entityType: {
      type: String,
      enum: ['engineer', 'task', 'attendance', 'leave', 'user', 'group', 'payroll'],
      required: true,
    },
    entityId: { type: String, default: '' },
    summary: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ entityType: 1, createdAt: -1 });

module.exports = mongoose.model('ActivityLog', activityLogSchema);
