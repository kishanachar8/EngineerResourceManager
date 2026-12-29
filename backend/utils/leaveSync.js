const Engineer = require('../models/Engineer');
const LeaveRequest = require('../models/LeaveRequest');
const Task = require('../models/Task');
const { startOfDayUTC } = require('./validators');

const OUT_OF_OFFICE_TYPES = ['Vacation', 'Sick Leave', 'Personal'];

async function syncEngineerLeaveStatuses() {
  try {
    const today = startOfDayUTC();
    const sevenDaysAgo = startOfDayUTC(new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000));

    // 1. Mark engineers with an active approved leave covering today as "On Leave"
    const activeLeaves = await LeaveRequest.find({
      status: 'Approved',
      type: { $in: OUT_OF_OFFICE_TYPES },
      startDate: { $lte: today },
      endDate: { $gte: today },
    }).select('engineer').lean();

    const activeOnLeaveIds = [...new Set(activeLeaves.map((l) => l.engineer.toString()))];
    if (activeOnLeaveIds.length > 0) {
      await Engineer.updateMany(
        { _id: { $in: activeOnLeaveIds }, status: { $ne: 'On Leave' } },
        { $set: { status: 'On Leave' } }
      );
    }

    // 2. Restore engineers whose recent approved leave ended and have no active leave today
    const onLeaveEngineers = await Engineer.find({
      status: 'On Leave',
      ...(activeOnLeaveIds.length ? { _id: { $nin: activeOnLeaveIds } } : {}),
    }).select('_id').lean();

    if (onLeaveEngineers.length === 0) return;

    const candidateIds = onLeaveEngineers.map((e) => e._id);
    const recentlyEnded = await LeaveRequest.find({
      engineer: { $in: candidateIds },
      status: 'Approved',
      type: { $in: OUT_OF_OFFICE_TYPES },
      endDate: { $gte: sevenDaysAgo, $lt: today },
    }).select('engineer').lean();

    const restoreIds = [...new Set(recentlyEnded.map((l) => l.engineer.toString()))];
    if (restoreIds.length === 0) return;

    const activeTaskOwners = await Task.distinct('assignedTo', {
      assignedTo: { $in: restoreIds },
      status: { $nin: ['Done'] },
    });
    const busySet = new Set(activeTaskOwners.map((id) => id.toString()));

    await Promise.all(
      restoreIds.map((engId) =>
        Engineer.updateOne(
          { _id: engId, status: 'On Leave' },
          { $set: { status: busySet.has(engId) ? 'Allocated' : 'Available' } }
        )
      )
    );
  } catch (err) {
    console.error('syncEngineerLeaveStatuses error:', err.message);
  }
}

module.exports = { syncEngineerLeaveStatuses };
