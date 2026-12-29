const ActivityLog = require('../models/ActivityLog');

async function logActivity({ user, action, entityType, entityId = '', summary, details = {} }) {
  try {
    await ActivityLog.create({
      actor: user?._id || null,
      actorName: user?.name || 'System',
      actorRole: user?.role || 'system',
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      summary,
      details,
    });
  } catch (err) {
    console.error('logActivity error:', err.message);
  }
}

module.exports = { logActivity };
