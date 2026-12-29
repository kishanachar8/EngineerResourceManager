const express = require('express');
const router = express.Router();
const LeaveRequest = require('../models/LeaveRequest');
const Attendance = require('../models/Attendance');
const Engineer = require('../models/Engineer');
const User = require('../models/User');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { logActivity } = require('../utils/activity');
const { sendNotification, notifyManagers } = require('../utils/notify');
const { findEngineerForUser } = require('../utils/engineerLink');
const { syncEngineerLeaveStatuses } = require('../utils/leaveSync');
const { isValidObjectId, canManageRole, startOfDayUTC } = require('../utils/validators');

function calcDays(start, end, type) {
  if (type === 'Half Day') return 0.5;
  const s = startOfDayUTC(start);
  const e = startOfDayUTC(end);
  let count = 0;
  const cur = new Date(s);
  while (cur <= e) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return Math.max(count, 1);
}

const LEAVE_TO_ATT_STATUS = {
  'Vacation': 'On Vacation',
  'Sick Leave': 'Sick Leave',
  'Personal': 'OOO',
  'WFH': 'WFH',
  'Half Day': 'Half Day',
};

// GET /api/leaves — manager/admin see all (optionally filtered); engineer sees own
router.get('/', authenticate, async (req, res, next) => {
  try {
    const isManager = canManageRole(req.user.role);
    const filter = {};

    if (!isManager) {
      const engineer = await findEngineerForUser(req.user);
      if (!engineer) return res.json([]);
      filter.engineer = engineer._id;
    } else if (req.query.engineerId) {
      if (!isValidObjectId(req.query.engineerId)) {
        return res.status(400).json({ message: 'Invalid engineerId identifier.' });
      }
      filter.engineer = req.query.engineerId;
    }

    if (req.query.status && req.query.status !== 'All') {
      filter.status = req.query.status;
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    const leaves = await LeaveRequest.find(filter)
      .populate('engineer', 'name email role status')
      .populate('reviewedBy', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json(leaves);
  } catch (err) {
    next(err);
  }
});

// GET /api/leaves/pending-count — for sidebar badge
router.get('/pending-count', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const count = await LeaveRequest.countDocuments({ status: 'Pending' });
    res.json({ count });
  } catch (err) {
    next(err);
  }
});

// POST /api/leaves — engineer submits a leave request
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { type, startDate, endDate, reason } = req.body || {};
    if (!type || !startDate || !endDate) {
      return res.status(400).json({ message: 'Leave type, start date, and end date are required.' });
    }

    const engineer = await findEngineerForUser(req.user);
    if (!engineer) {
      return res.status(404).json({ message: 'No engineer profile linked to your account.' });
    }

    const s = startOfDayUTC(startDate);
    const e = startOfDayUTC(endDate);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
      return res.status(400).json({ message: 'Invalid date range.' });
    }
    if (e < s) {
      return res.status(400).json({ message: 'End date cannot be before start date.' });
    }

    // Reject overlapping pending or approved leave requests for the same engineer
    const overlap = await LeaveRequest.findOne({
      engineer: engineer._id,
      status: { $in: ['Pending', 'Approved'] },
      startDate: { $lte: e },
      endDate: { $gte: s },
    }).select('type startDate endDate status').lean();

    if (overlap) {
      return res.status(409).json({
        message: `Overlaps with an existing ${overlap.status.toLowerCase()} ${overlap.type} request (${overlap.startDate.toISOString().slice(0, 10)} → ${overlap.endDate.toISOString().slice(0, 10)}).`,
      });
    }

    const days = calcDays(s, e, type);
    const leave = await LeaveRequest.create({
      engineer: engineer._id,
      requestedBy: req.user._id,
      type,
      startDate: s,
      endDate: e,
      days,
      reason: String(reason || '').trim(),
    });

    const populated = await leave.populate([
      { path: 'engineer', select: 'name email role status' },
      { path: 'reviewedBy', select: 'name' },
    ]);

    const io = req.app.get('io');
    await notifyManagers(io, {
      excludeUserId: req.user._id,
      type: 'leave_requested',
      title: 'New Leave Request',
      message: `${engineer.name} requested ${days} day(s) of ${type} (${s.toISOString().slice(0, 10)} → ${e.toISOString().slice(0, 10)}).`,
      linkTab: 'leaves',
      meta: { leaveId: leave._id },
    });

    await logActivity({
      user: req.user,
      action: 'leave.requested',
      entityType: 'leave',
      entityId: leave._id,
      summary: `${engineer.name} requested ${days}d ${type} (${s.toISOString().slice(0, 10)})`,
    });

    res.status(201).json(populated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/leaves/:id/review — admin/manager approves or rejects
router.put('/:id/review', authenticate, requireRole('admin', 'manager'), validateObjectId('id'), async (req, res, next) => {
  try {
    const { status, reviewNote } = req.body || {};
    if (!['Approved', 'Rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status must be Approved or Rejected.' });
    }

    const leave = await LeaveRequest.findById(req.params.id).populate('engineer', 'name email user');
    if (!leave) return res.status(404).json({ message: 'Leave request not found.' });
    if (leave.status !== 'Pending') {
      return res.status(400).json({ message: `Leave request is already ${leave.status}.` });
    }

    leave.status = status;
    leave.reviewedBy = req.user._id;
    leave.reviewedAt = new Date();
    leave.reviewNote = String(reviewNote || '').trim();
    await leave.save();

    // Sync approved leave dates into Attendance records (up to 60 days safety cap)
    if (status === 'Approved' && leave.engineer) {
      const attStatus = LEAVE_TO_ATT_STATUS[leave.type] || 'OOO';
      const cur = startOfDayUTC(leave.startDate);
      const end = startOfDayUTC(leave.endDate);
      let safety = 0;

      while (cur <= end && safety < 60) {
        safety++;
        const day = cur.getUTCDay();
        if (day !== 0 && day !== 6) {
          await Attendance.findOneAndUpdate(
            { engineer: leave.engineer._id, date: new Date(cur) },
            {
              $set: {
                status: attStatus,
                note: `Approved ${leave.type}${leave.reason ? `: ${leave.reason}` : ''}`,
              },
            },
            { upsert: true }
          );
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
      }

      await syncEngineerLeaveStatuses();
    }

    const populated = await leave.populate([
      { path: 'engineer', select: 'name email role status' },
      { path: 'reviewedBy', select: 'name' },
    ]);

    const io = req.app.get('io');
    const targetUser = leave.requestedBy
      || leave.engineer?.user
      || (leave.engineer ? (await User.findOne({ email: leave.engineer.email.toLowerCase() }).select('_id'))?._id : null);
    if (targetUser) {
      await sendNotification(io, {
        userId: targetUser,
        type: 'leave_reviewed',
        title: `Leave Request ${status}`,
        message: `Your ${leave.type} request (${leave.startDate.toISOString().slice(0, 10)}) was ${status.toLowerCase()} by ${req.user.name}.${leave.reviewNote ? ` Note: ${leave.reviewNote}` : ''}`,
        linkTab: 'leaves',
        meta: { leaveId: leave._id, status },
      });
    }

    await logActivity({
      user: req.user,
      action: `leave.${status.toLowerCase()}`,
      entityType: 'leave',
      entityId: leave._id,
      summary: `${req.user.name} ${status.toLowerCase()} ${leave.engineer?.name || 'engineer'}'s ${leave.type} request`,
    });

    res.json(populated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/leaves/:id/cancel — requester cancels a pending request
router.put('/:id/cancel', authenticate, validateObjectId('id'), async (req, res, next) => {
  try {
    const leave = await LeaveRequest.findById(req.params.id).populate('engineer', 'name email');
    if (!leave) return res.status(404).json({ message: 'Leave request not found.' });

    const isOwner = leave.requestedBy?.toString() === req.user._id.toString();
    const isManager = canManageRole(req.user.role);
    if (!isOwner && !isManager) {
      return res.status(403).json({ message: 'Not authorized to cancel this request.' });
    }
    if (leave.status !== 'Pending') {
      return res.status(400).json({ message: 'Only pending requests can be cancelled.' });
    }

    leave.status = 'Cancelled';
    await leave.save();

    await logActivity({
      user: req.user,
      action: 'leave.cancelled',
      entityType: 'leave',
      entityId: leave._id,
      summary: `${req.user.name} cancelled a ${leave.type} request`,
    });

    res.json(leave);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
