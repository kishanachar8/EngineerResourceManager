const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const Engineer = require('../models/Engineer');
const { authenticate, requireRole } = require('../middleware/auth');

function startOfDay(d = new Date()) {
  const dt = new Date(d);
  dt.setUTCHours(0, 0, 0, 0);
  return dt;
}

// POST /api/attendance/checkin
// Engineer sets (or updates) their status for today
router.post('/checkin', authenticate, async (req, res) => {
  try {
    const engineer = await Engineer.findOne({ email: req.user.email });
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked to this account' });

    const { status, note } = req.body;
    const today = startOfDay();

    const existing = await Attendance.findOne({ engineer: engineer._id, date: today });
    let record;
    if (existing) {
      existing.status = status || existing.status;
      existing.note   = note ?? existing.note;
      record = await existing.save();
    } else {
      record = await Attendance.create({
        engineer: engineer._id,
        date: today,
        status: status || 'Present',
        checkInTime: new Date(),
        note: note || '',
      });
    }

    const populated = await record.populate('engineer', 'name email role');
    res.json(populated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET /api/attendance/me?days=30
// Engineer's own attendance history
router.get('/me', authenticate, async (req, res) => {
  try {
    const engineer = await Engineer.findOne({ email: req.user.email });
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked' });

    const days = Math.min(parseInt(req.query.days) || 30, 90);
    const from = startOfDay(new Date(Date.now() - days * 24 * 60 * 60 * 1000));

    const records = await Attendance.find({
      engineer: engineer._id,
      date: { $gte: from },
    }).sort({ date: -1 });

    res.json(records);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/attendance/today
// Manager/admin: all engineers' status for today
router.get('/today', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const today = startOfDay();
    const engineers = await Engineer.find().sort({ name: 1 });

    const records = await Attendance.find({ date: today })
      .populate('engineer', 'name email role status');

    const checkedInMap = {};
    for (const r of records) {
      if (r.engineer?._id) checkedInMap[r.engineer._id.toString()] = r;
    }

    const board = engineers.map((eng) => {
      const rec = checkedInMap[eng._id.toString()];
      return {
        engineer: { _id: eng._id, name: eng.name, email: eng.email, role: eng.role, workStatus: eng.status },
        attendance: rec
          ? { _id: rec._id, status: rec.status, checkInTime: rec.checkInTime, note: rec.note }
          : null,
      };
    });

    res.json(board);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD&engineerId=xxx
// Manager/admin: historical records with optional filters
router.get('/', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const filter = {};
    if (req.query.engineerId) filter.engineer = req.query.engineerId;
    if (req.query.from || req.query.to) {
      filter.date = {};
      if (req.query.from) filter.date.$gte = startOfDay(new Date(req.query.from));
      if (req.query.to)   filter.date.$lte = startOfDay(new Date(req.query.to));
    }

    const records = await Attendance.find(filter)
      .populate('engineer', 'name email role')
      .sort({ date: -1 })
      .limit(500);

    res.json(records);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/attendance/checkout
router.post('/checkout', authenticate, async (req, res) => {
  try {
    const engineer = await Engineer.findOne({ email: req.user.email });
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked to this account' });

    const today = startOfDay();
    const record = await Attendance.findOne({ engineer: engineer._id, date: today });
    if (!record) return res.status(404).json({ message: 'No check-in found for today. Please check in first.' });
    if (!record.checkInTime) return res.status(400).json({ message: 'You have not checked in yet.' });
    if (record.checkOutTime) return res.status(400).json({ message: 'You have already checked out today.' });

    record.checkOutTime = new Date();
    await record.save();
    const populated = await record.populate('engineer', 'name email role');
    res.json(populated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
