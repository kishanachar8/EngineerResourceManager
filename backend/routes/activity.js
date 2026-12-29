const express = require('express');
const router = express.Router();
const ActivityLog = require('../models/ActivityLog');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/activity?entityType=&page=1&limit=60&before=<ISO>
router.get('/', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.entityType && req.query.entityType !== 'all') {
      filter.entityType = req.query.entityType;
    }
    if (req.query.before) {
      const beforeDate = new Date(req.query.before);
      if (!Number.isNaN(beforeDate.getTime())) {
        filter.createdAt = { $lt: beforeDate };
      }
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 200);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const skip = req.query.before ? 0 : (page - 1) * limit;

    const logs = await ActivityLog.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
    res.json(logs);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
