const express = require('express');
const router = express.Router();
const Engineer = require('../models/Engineer');
const Task = require('../models/Task');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const ActivityLog = require('../models/ActivityLog');
const { authenticate, requireRole } = require('../middleware/auth');

function startOfDayUTC(d = new Date()) {
  const dt = new Date(d);
  dt.setUTCHours(0, 0, 0, 0);
  return dt;
}

// GET /api/analytics/overview — rich manager/admin executive dashboard stats
router.get('/overview', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const today = startOfDayUTC();
    const sevenDaysAgo = startOfDayUTC(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));
    const sevenDaysAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [engineers, tasks, recentAttendance, pendingLeaves, pendingLeavesCount, recentActivity] = await Promise.all([
      Engineer.find().select('name email role skills experience status project').lean(),
      Task.find()
        .select('ticketNumber title status priority assignedTo estimatedLoad dueDate')
        .populate('assignedTo', 'name email role')
        .lean(),
      Attendance.find({ date: { $gte: sevenDaysAgo } }).select('date status').lean(),
      LeaveRequest.find({ status: 'Pending' })
        .populate('engineer', 'name role')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      LeaveRequest.countDocuments({ status: 'Pending' }),
      ActivityLog.find().sort({ createdAt: -1 }).limit(15).lean(),
    ]);

    // Engineer utilization map
    const occMap = {};
    for (const t of tasks) {
      if (t.status === 'Done' || !t.assignedTo) continue;
      const eid = (t.assignedTo._id || t.assignedTo).toString();
      occMap[eid] = (occMap[eid] || 0) + (t.estimatedLoad || 0);
    }

    const utilizations = engineers.map((e) => ({
      _id: e._id,
      name: e.name,
      role: e.role,
      status: e.status,
      load: occMap[e._id.toString()] || 0,
    }));

    const avgUtilization = utilizations.length
      ? Math.round(utilizations.reduce((s, u) => s + Math.min(u.load, 100), 0) / utilizations.length)
      : 0;

    const utilizationBuckets = {
      available: utilizations.filter((u) => u.load < 40).length,
      optimal: utilizations.filter((u) => u.load >= 40 && u.load < 75).length,
      high: utilizations.filter((u) => u.load >= 75 && u.load < 100).length,
      full: utilizations.filter((u) => u.load >= 100).length,
    };

    // Task breakdowns
    const taskByStatus = { Todo: 0, 'In Progress': 0, 'In Review': 0, Blocked: 0, Done: 0 };
    const taskByPriority = { Low: 0, Medium: 0, High: 0, Critical: 0 };
    let overdueCount = 0;
    const now = new Date();
    const upcomingDeadlines = [];

    for (const t of tasks) {
      if (taskByStatus[t.status] !== undefined) taskByStatus[t.status]++;
      if (taskByPriority[t.priority] !== undefined) taskByPriority[t.priority]++;

      if (t.status !== 'Done' && t.dueDate) {
        const due = new Date(t.dueDate);
        if (due < startOfDayUTC(now)) {
          overdueCount++;
          upcomingDeadlines.push({
            _id: t._id,
            ticketNumber: t.ticketNumber,
            title: t.title,
            dueDate: t.dueDate,
            priority: t.priority,
            status: t.status,
            assignee: t.assignedTo?.name || 'Unassigned',
            overdue: true,
          });
        } else if (due <= sevenDaysAhead) {
          upcomingDeadlines.push({
            _id: t._id,
            ticketNumber: t.ticketNumber,
            title: t.title,
            dueDate: t.dueDate,
            priority: t.priority,
            status: t.status,
            assignee: t.assignedTo?.name || 'Unassigned',
            overdue: false,
          });
        }
      }
    }

    upcomingDeadlines.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

    const completionRate = tasks.length
      ? Math.round((taskByStatus.Done / tasks.length) * 100)
      : 0;

    // Role breakdown
    const roleCounts = {};
    for (const e of engineers) {
      roleCounts[e.role] = (roleCounts[e.role] || 0) + 1;
    }

    // 7-day attendance trend
    const trend = [];
    for (let i = 6; i >= 0; i--) {
      const d = startOfDayUTC(new Date(Date.now() - i * 24 * 60 * 60 * 1000));
      const key = d.toISOString().slice(0, 10);
      const dayRecs = recentAttendance.filter((r) => new Date(r.date).toISOString().slice(0, 10) === key);
      trend.push({
        date: key,
        label: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        present: dayRecs.filter((r) => r.status === 'Present').length,
        wfh: dayRecs.filter((r) => r.status === 'WFH').length,
        leave: dayRecs.filter((r) => ['Sick Leave', 'OOO', 'On Vacation', 'Half Day'].includes(r.status)).length,
        total: dayRecs.length,
      });
    }

    const todayStr = today.toISOString().slice(0, 10);
    const todayRec = trend.find((t) => t.date === todayStr) || { present: 0, wfh: 0, leave: 0, total: 0 };
    const attendanceRateToday = engineers.length
      ? Math.round(((todayRec.present + todayRec.wfh) / engineers.length) * 100)
      : 0;

    // Top skills across team
    const skillMap = {};
    for (const e of engineers) {
      for (const s of e.skills || []) {
        const k = s.trim();
        if (k) skillMap[k] = (skillMap[k] || 0) + 1;
      }
    }
    const topSkills = Object.entries(skillMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([name, count]) => ({ name, count }));

    res.json({
      kpis: {
        totalEngineers: engineers.length,
        availableEngineers: engineers.filter((e) => e.status === 'Available').length,
        allocatedEngineers: engineers.filter((e) => e.status === 'Allocated').length,
        onLeaveEngineers: engineers.filter((e) => e.status === 'On Leave').length,
        avgUtilization,
        totalTasks: tasks.length,
        openTasks: tasks.length - taskByStatus.Done,
        overdueTasks: overdueCount,
        completionRate,
        attendanceRateToday,
        checkedInToday: todayRec.total,
        pendingLeavesCount,
      },
      utilizationBuckets,
      utilizations: utilizations.sort((a, b) => b.load - a.load),
      taskByStatus,
      taskByPriority,
      roleCounts,
      attendanceTrend: trend,
      upcomingDeadlines: upcomingDeadlines.slice(0, 8),
      pendingLeaves,
      recentActivity,
      topSkills,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
