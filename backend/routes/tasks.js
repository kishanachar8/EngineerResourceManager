const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const Engineer = require('../models/Engineer');
const { authenticate, requireRole } = require('../middleware/auth');

// Helper: sum estimatedLoad of active (non-Done) tasks for an engineer
async function getOccupancy(engineerId, excludeTaskId = null) {
  const query = {
    assignedTo: engineerId,
    status: { $nin: ['Done'] },
  };
  if (excludeTaskId) query._id = { $ne: excludeTaskId };
  const tasks = await Task.find(query).select('estimatedLoad');
  return tasks.reduce((sum, t) => sum + t.estimatedLoad, 0);
}

// GET all tasks — any authenticated user
// ?engineerId=xxx filters by engineer
router.get('/', authenticate, async (req, res) => {
  try {
    const filter = {};
    if (req.query.engineerId) filter.assignedTo = req.query.engineerId;
    const tasks = await Task.find(filter)
      .populate('assignedTo', 'name email role')
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET occupancy summary for all engineers
router.get('/occupancy', authenticate, async (req, res) => {
  try {
    const engineers = await Engineer.find().select('name email role status');
    const activeTasks = await Task.find({ status: { $nin: ['Done'] } }).select('assignedTo estimatedLoad');

    const occupancyMap = {};
    for (const t of activeTasks) {
      const id = t.assignedTo.toString();
      occupancyMap[id] = (occupancyMap[id] || 0) + t.estimatedLoad;
    }

    const result = engineers.map((eng) => ({
      _id: eng._id,
      name: eng.name,
      email: eng.email,
      role: eng.role,
      status: eng.status,
      occupancy: Math.min(occupancyMap[eng._id.toString()] || 0, 100),
    }));

    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET single task
router.get('/:id', authenticate, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assignedTo', 'name email role')
      .populate('createdBy', 'name');
    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json(task);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// CREATE task — admin or manager only
router.post('/', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const { assignedTo, estimatedLoad } = req.body;

    const engineer = await Engineer.findById(assignedTo);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });

    const currentOccupancy = await getOccupancy(assignedTo);
    if (currentOccupancy + Number(estimatedLoad) > 100) {
      return res.status(400).json({
        message: `Engineer is ${currentOccupancy}% occupied. Adding ${estimatedLoad}% would exceed 100%.`,
        currentOccupancy,
      });
    }

    const task = new Task({ ...req.body, createdBy: req.user._id });
    const saved = await task.save();
    const populated = await saved.populate([
      { path: 'assignedTo', select: 'name email role' },
      { path: 'createdBy', select: 'name' },
    ]);
    res.status(201).json(populated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// UPDATE task
// manager/admin → any field; engineer → own tasks, status only
router.put('/:id', authenticate, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate('assignedTo', 'email');
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isManagerOrAdmin = ['admin', 'manager'].includes(req.user.role);

    if (!isManagerOrAdmin) {
      // Engineers can only update status of their own tasks
      const engineer = await Engineer.findOne({ email: req.user.email });
      if (!engineer || task.assignedTo._id.toString() !== engineer._id.toString()) {
        return res.status(403).json({ message: 'You can only update your own tasks' });
      }
      const allowed = { status: req.body.status };
      const updated = await Task.findByIdAndUpdate(req.params.id, allowed, { new: true, runValidators: true })
        .populate('assignedTo', 'name email role')
        .populate('createdBy', 'name');
      return res.json(updated);
    }

    // Manager/admin: check occupancy if estimatedLoad or assignedTo changes
    const newLoad = req.body.estimatedLoad !== undefined ? Number(req.body.estimatedLoad) : task.estimatedLoad;
    const newAssignee = req.body.assignedTo || task.assignedTo._id.toString();
    const newStatus = req.body.status || task.status;

    if (newStatus !== 'Done') {
      const currentOccupancy = await getOccupancy(newAssignee, req.params.id);
      if (currentOccupancy + newLoad > 100) {
        return res.status(400).json({
          message: `Engineer is ${currentOccupancy}% occupied. This update would exceed 100%.`,
          currentOccupancy,
        });
      }
    }

    const updated = await Task.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true })
      .populate('assignedTo', 'name email role')
      .populate('createdBy', 'name');
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE task — admin or manager only
router.delete('/:id', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json({ message: 'Task deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
