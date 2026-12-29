const express = require('express');
const router = express.Router();
const Engineer = require('../models/Engineer');
const Task = require('../models/Task');
const Group = require('../models/Group');
const { authenticate } = require('../middleware/auth');
const { escapeRegex, canManageRole } = require('../utils/validators');

// GET /api/search?q=...
router.get('/', authenticate, async (req, res) => {
  try {
    const raw = (req.query.q || '').trim();
    if (!raw) return res.json({ engineers: [], tasks: [], groups: [] });

    const safe = escapeRegex(raw.slice(0, 80));
    const regex = new RegExp(safe, 'i');
    const isManager = canManageRole(req.user.role);

    const groupQuery = isManager
      ? { $or: [{ name: regex }, { projectName: regex }] }
      : { members: req.user._id, $or: [{ name: regex }, { projectName: regex }] };

    const [engineers, tasks, groups] = await Promise.all([
      Engineer.find({
        $or: [{ name: regex }, { email: regex }, { role: regex }, { skills: regex }, { project: regex }],
      })
        .select('name email role status')
        .limit(6)
        .lean(),
      Task.find({
        $or: [{ title: regex }, { ticketNumber: regex }, { description: regex }, { requiredSkills: regex }],
      })
        .populate('assignedTo', 'name')
        .select('ticketNumber title status priority assignedTo')
        .limit(8)
        .lean(),
      Group.find(groupQuery).select('name type projectName').limit(6).lean(),
    ]);

    res.json({ engineers, tasks, groups });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
