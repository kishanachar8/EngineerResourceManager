const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const Engineer = require('../models/Engineer');
const LeaveRequest = require('../models/LeaveRequest');
const { authenticate, requireRole } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const { findEngineerForUser } = require('../utils/engineerLink');
const { isValidObjectId, startOfDayUTC } = require('../utils/validators');

const VALID_ATT_STATUSES = new Set(['Present', 'WFH', 'Sick Leave', 'OOO', 'On Vacation', 'Half Day']);

// POST /api/attendance/checkin
// Engineer sets (or updates) their status for today
router.post('/checkin', authenticate, async (req, res, next) => {
  try {
    const engineer = await findEngineerForUser(req.user);
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked to this account' });

    const { status, note } = req.body || {};
    const nextStatus = status || 'Present';
    if (!VALID_ATT_STATUSES.has(nextStatus)) {
      return res.status(400).json({ message: 'Invalid attendance status.' });
    }

    const today = startOfDayUTC();
    const approvedLeave = await LeaveRequest.findOne({
      engineer: engineer._id,
      status: 'Approved',
      type: { $in: ['Vacation', 'Sick Leave', 'Personal'] },
      startDate: { $lte: today },
      endDate: { $gte: today },
    }).select('type startDate endDate').lean();

    const existing = await Attendance.findOne({ engineer: engineer._id, date: today });
    let record;
    const isNew = !existing;
    if (existing) {
      existing.status = nextStatus;
      existing.note = note !== undefined ? String(note).slice(0, 500) : existing.note;
      if (!existing.checkInTime) existing.checkInTime = new Date();
      record = await existing.save();
    } else {
      record = await Attendance.create({
        engineer: engineer._id,
        date: today,
        status: nextStatus,
        checkInTime: new Date(),
        note: String(note || '').slice(0, 500),
      });
    }

    const populated = await record.populate('engineer', 'name email role');
    await logActivity({
      user: req.user,
      action: isNew ? 'attendance.checkin' : 'attendance.updated',
      entityType: 'attendance',
      entityId: record._id,
      summary: `${engineer.name} ${isNew ? 'checked in as' : 'updated status to'} ${record.status}`,
    });

    const json = populated.toJSON();
    if (approvedLeave && ['Present', 'WFH'].includes(nextStatus)) {
      json.warning = `Note: You have an approved ${approvedLeave.type} scheduled for today.`;
    }
    res.json(json);
  } catch (err) {
    next(err);
  }
});

// GET /api/attendance/me?days=30
// Engineer's own attendance history
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const engineer = await findEngineerForUser(req.user);
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked' });

    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 90);
    const from = startOfDayUTC(new Date(Date.now() - days * 24 * 60 * 60 * 1000));

    const records = await Attendance.find({
      engineer: engineer._id,
      date: { $gte: from },
    }).sort({ date: -1 });

    res.json(records);
  } catch (err) {
    next(err);
  }
});

// GET /api/attendance/today
// Manager/admin: all engineers' status for today
router.get('/today', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const today = startOfDayUTC();
    const [engineers, records] = await Promise.all([
      Engineer.find().sort({ name: 1 }),
      Attendance.find({ date: today }).populate('engineer', 'name email role status'),
    ]);

    const checkedInMap = {};
    for (const r of records) {
      if (r.engineer?._id) checkedInMap[r.engineer._id.toString()] = r;
    }

    const board = engineers.map((eng) => {
      const rec = checkedInMap[eng._id.toString()];
      return {
        engineer: { _id: eng._id, name: eng.name, email: eng.email, role: eng.role, workStatus: eng.status },
        attendance: rec
          ? {
              _id: rec._id,
              status: rec.status,
              checkInTime: rec.checkInTime,
              checkOutTime: rec.checkOutTime || null,
              minutesWorked: rec.minutesWorked,
              note: rec.note,
            }
          : null,
      };
    });

    res.json(board);
  } catch (err) {
    next(err);
  }
});

// GET /api/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD&engineerId=xxx&page=1&limit=200
// Manager/admin: historical records with optional filters & pagination
router.get('/', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.engineerId) {
      if (!isValidObjectId(req.query.engineerId)) {
        return res.status(400).json({ message: 'Invalid engineerId identifier.' });
      }
      filter.engineer = req.query.engineerId;
    }
    if (req.query.from || req.query.to) {
      filter.date = {};
      if (req.query.from) filter.date.$gte = startOfDayUTC(new Date(req.query.from));
      if (req.query.to) filter.date.$lte = startOfDayUTC(new Date(req.query.to));
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    const records = await Attendance.find(filter)
      .populate('engineer', 'name email role')
      .sort({ date: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json(records);
  } catch (err) {
    next(err);
  }
});

// POST /api/attendance/checkout
router.post('/checkout', authenticate, async (req, res, next) => {
  try {
    const engineer = await findEngineerForUser(req.user);
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked to this account' });

    const today = startOfDayUTC();
    const record = await Attendance.findOne({ engineer: engineer._id, date: today });
    if (!record) return res.status(404).json({ message: 'No check-in found for today. Please check in first.' });
    if (!record.checkInTime) return res.status(400).json({ message: 'You have not checked in yet.' });
    if (record.checkOutTime) return res.status(400).json({ message: 'You have already checked out today.' });

    record.checkOutTime = new Date();
    await record.save();
    const populated = await record.populate('engineer', 'name email role');
    await logActivity({
      user: req.user,
      action: 'attendance.checkout',
      entityType: 'attendance',
      entityId: record._id,
      summary: `${engineer.name} checked out (${record.minutesWorked ?? 0}m worked)`,
    });
    res.json(populated);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
