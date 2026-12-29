const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const Engineer = require('../models/Engineer');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { logActivity } = require('../utils/activity');
const { sendNotification } = require('../utils/notify');
const { findEngineerForUser } = require('../utils/engineerLink');
const { isValidObjectId, canManageRole, startOfDayUTC } = require('../utils/validators');

// Per-engineer async mutex to prevent concurrent assignments from exceeding 100% occupancy
const engineerLocks = new Map();
async function withEngineerLock(engineerId, fn) {
  if (!engineerId) return fn();
  const key = engineerId.toString();
  const prev = engineerLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => { release = resolve; });
  engineerLocks.set(key, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (engineerLocks.get(key) === next) {
      engineerLocks.delete(key);
    }
  }
}

const VALID_STATUSES = new Set(['Todo', 'In Progress', 'In Review', 'Done', 'Blocked']);
const VALID_PRIORITIES = new Set(['Low', 'Medium', 'High', 'Critical']);
const VALID_ISSUE_TYPES = new Set(['Task', 'Bug', 'Story', 'Feature', 'Chore']);

function normalizeStringArray(val) {
  if (Array.isArray(val)) return val.map((s) => String(s).trim()).filter(Boolean);
  if (typeof val === 'string') return val.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function populateTask(doc) {
  return doc.populate([
    { path: 'assignedTo', select: 'name email role status' },
    { path: 'createdBy', select: 'name' },
  ]);
}

// Helper: sum estimatedLoad of active (non-Done) tasks for an engineer
async function getOccupancy(engineerId, excludeTaskId = null) {
  const query = {
    assignedTo: engineerId,
    status: { $nin: ['Done'] },
  };
  if (excludeTaskId) query._id = { $ne: excludeTaskId };
  const tasks = await Task.find(query).select('estimatedLoad');
  return tasks.reduce((sum, t) => sum + (t.estimatedLoad || 0), 0);
}

// GET all tasks — any authenticated user
// ?engineerId=xxx filters by engineer
router.get('/', authenticate, async (req, res) => {
  try {
    const filter = {};
    if (req.query.engineerId === 'unassigned') filter.assignedTo = null;
    else if (req.query.engineerId) {
      if (!isValidObjectId(req.query.engineerId)) {
        return res.status(400).json({ message: 'Invalid engineerId identifier.' });
      }
      filter.assignedTo = req.query.engineerId;
    }
    if (req.query.status && VALID_STATUSES.has(req.query.status)) filter.status = req.query.status;
    if (req.query.priority && VALID_PRIORITIES.has(req.query.priority)) filter.priority = req.query.priority;
    if (req.query.issueType && VALID_ISSUE_TYPES.has(req.query.issueType)) filter.issueType = req.query.issueType;
    if (req.query.label) filter.labels = req.query.label;

    let query = Task.find(filter)
      .populate('assignedTo', 'name email role status')
      .populate('createdBy', 'name')
      .sort({ order: 1, createdAt: -1 });
    if (req.query.lean === 'true') {
      query = query.select('-comments -history');
    }
    const tasks = await query;
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET occupancy summary for all engineers
router.get('/occupancy', authenticate, async (req, res) => {
  try {
    const engineers = await Engineer.find().select('name email role status skills experience');
    const activeTasks = await Task.find({ status: { $nin: ['Done'] } }).select('assignedTo estimatedLoad');

    const occupancyMap = {};
    for (const t of activeTasks) {
      if (!t.assignedTo) continue;
      const id = t.assignedTo.toString();
      occupancyMap[id] = (occupancyMap[id] || 0) + (t.estimatedLoad || 0);
    }

    const result = engineers.map((eng) => {
      const total = occupancyMap[eng._id.toString()] || 0;
      return {
        _id: eng._id,
        name: eng.name,
        email: eng.email,
        role: eng.role,
        status: eng.status,
        skills: eng.skills,
        experience: eng.experience,
        occupancy: total,
        overloaded: total > 100,
      };
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/tasks/recommend — Smart Engineer Recommender
// Scores engineers on skill overlap, available capacity, today's attendance, and experience
router.post('/recommend', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const requiredSkills = Array.isArray(req.body.requiredSkills)
      ? req.body.requiredSkills.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : String(req.body.requiredSkills || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
    const estimatedLoad = Math.max(1, Number(req.body.estimatedLoad) || 20);
    const excludeTaskId = req.body.excludeTaskId || null;

    const [engineers, activeTasks, todayAtt] = await Promise.all([
      Engineer.find().lean(),
      Task.find({
        status: { $nin: ['Done'] },
        ...(excludeTaskId ? { _id: { $ne: excludeTaskId } } : {}),
      }).select('assignedTo estimatedLoad').lean(),
      Attendance.find({ date: startOfDayUTC() }).select('engineer status').lean(),
    ]);

    const occMap = {};
    for (const t of activeTasks) {
      if (!t.assignedTo) continue;
      const id = t.assignedTo.toString();
      occMap[id] = (occMap[id] || 0) + (t.estimatedLoad || 0);
    }

    const attMap = {};
    for (const a of todayAtt) {
      if (a.engineer) attMap[a.engineer.toString()] = a.status;
    }

    const ranked = engineers.map((eng) => {
      const id = eng._id.toString();
      const currentLoad = occMap[id] || 0;
      const freeCapacity = Math.max(0, 100 - currentLoad);
      const canFit = currentLoad + estimatedLoad <= 100;
      const attStatus = attMap[id] || null;
      const onLeaveToday =
        eng.status === 'On Leave' || ['Sick Leave', 'OOO', 'On Vacation'].includes(attStatus);

      // Skill match (0 - 50 pts)
      const engSkillsLower = (eng.skills || []).map((s) => s.toLowerCase());
      const matchedSkills = requiredSkills.filter((reqSkill) =>
        engSkillsLower.some((es) => es === reqSkill || es.includes(reqSkill) || reqSkill.includes(es))
      );
      const skillScore = requiredSkills.length
        ? Math.round((matchedSkills.length / requiredSkills.length) * 50)
        : 25;

      // Capacity score (0 - 30 pts)
      const capacityScore = canFit ? Math.round((freeCapacity / 100) * 30) : 0;

      // Availability / attendance score (0 - 10 pts)
      let availScore = 6;
      if (onLeaveToday) availScore = 0;
      else if (attStatus === 'Present' || attStatus === 'WFH') availScore = 10;
      else if (attStatus === 'Half Day') availScore = 5;

      // Experience score (0 - 10 pts)
      const expScore = Math.min(10, Math.round((eng.experience || 0) * 1.5));

      const score = Math.max(0, Math.min(100, skillScore + capacityScore + availScore + expScore));

      const reasons = [];
      if (requiredSkills.length) {
        reasons.push(`${matchedSkills.length}/${requiredSkills.length} skill match`);
      }
      reasons.push(canFit ? `${freeCapacity}% free capacity` : `Overloaded (${currentLoad}%)`);
      if (onLeaveToday) reasons.push('On leave / OOO');
      else if (attStatus) reasons.push(`Today: ${attStatus}`);
      reasons.push(`${eng.experience}y exp`);

      return {
        _id: eng._id,
        name: eng.name,
        role: eng.role,
        skills: eng.skills,
        currentLoad,
        freeCapacity,
        canFit,
        onLeaveToday,
        attendanceToday: attStatus,
        matchedSkills,
        score,
        reasons,
      };
    });

    ranked.sort((a, b) => {
      if (a.canFit !== b.canFit) return a.canFit ? -1 : 1;
      if (a.onLeaveToday !== b.onLeaveToday) return a.onLeaveToday ? 1 : -1;
      return b.score - a.score;
    });

    res.json(ranked);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET single task
router.get('/:id', authenticate, validateObjectId('id'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assignedTo', 'name email role status')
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
    const {
      title,
      description,
      issueType,
      assignedTo,
      priority,
      estimatedLoad,
      storyPoints,
      labels,
      dueDate,
      status,
      requiredSkills,
      subtasks,
    } = req.body;

    const cleanAssignee = assignedTo || null;
    const loadNum = estimatedLoad !== undefined && estimatedLoad !== '' ? Number(estimatedLoad) : 10;
    if (Number.isNaN(loadNum) || loadNum < 1 || loadNum > 100) {
      return res.status(400).json({ message: 'Estimated load must be between 1 and 100.' });
    }

    const parsedStoryPoints =
      storyPoints === '' || storyPoints === null || storyPoints === undefined
        ? null
        : Number(storyPoints);

    const taskStatus = VALID_STATUSES.has(status) ? status : 'Todo';
    const taskPriority = VALID_PRIORITIES.has(priority) ? priority : 'Medium';
    const taskType = VALID_ISSUE_TYPES.has(issueType) ? issueType : 'Task';

    let engineer = null;
    let saved = null;
    const outcome = await withEngineerLock(cleanAssignee, async () => {
      if (cleanAssignee) {
        if (!isValidObjectId(cleanAssignee)) {
          return { error: { status: 400, message: 'Invalid assignee identifier.' } };
        }
        engineer = await Engineer.findById(cleanAssignee);
        if (!engineer) return { error: { status: 404, message: 'Engineer not found' } };

        if (taskStatus !== 'Done') {
          const currentOccupancy = await getOccupancy(cleanAssignee);
          if (currentOccupancy + loadNum > 100) {
            return {
              error: {
                status: 400,
                message: `${engineer.name} is ${currentOccupancy}% occupied. Adding ${loadNum}% would exceed 100%.`,
                currentOccupancy,
              },
            };
          }
        }
      }

      const history = [
        {
          actor: req.user._id,
          actorName: req.user.name,
          field: 'created',
          from: '',
          to: engineer ? engineer.name : 'Unassigned',
          summary: engineer
            ? `created this ${taskType.toLowerCase()} and assigned it to ${engineer.name}`
            : `created this ${taskType.toLowerCase()} in backlog (unassigned)`,
        },
      ];

      const task = new Task({
        title,
        description: description || '',
        issueType: taskType,
        assignedTo: cleanAssignee,
        priority: taskPriority,
        estimatedLoad: loadNum,
        storyPoints: Number.isNaN(parsedStoryPoints) ? null : parsedStoryPoints,
        labels: normalizeStringArray(labels),
        dueDate: dueDate || undefined,
        status: taskStatus,
        requiredSkills: normalizeStringArray(requiredSkills),
        subtasks: Array.isArray(subtasks) ? subtasks : [],
        history,
        createdBy: req.user._id,
      });
      saved = await task.save();
      return { saved };
    });

    if (outcome.error) {
      const { status: st, ...body } = outcome.error;
      return res.status(st).json(body);
    }
    const populated = await populateTask(saved);

    const io = req.app.get('io');
    if (engineer) {
      const assigneeUser = await User.findOne({ email: engineer.email.toLowerCase() }).select('_id');
      if (assigneeUser) {
        await sendNotification(io, {
          userId: assigneeUser._id,
          type: 'task_assigned',
          title: `New ${taskType}: ${saved.ticketNumber}`,
          message: `${req.user.name} assigned "${saved.title}" (${saved.priority}, ${saved.estimatedLoad}% load) to you.`,
          linkTab: 'tasks',
          meta: { taskId: saved._id, ticketNumber: saved.ticketNumber },
        });
      }
    }

    if (io) {
      io.emit('task_created', populated);
    }

    await logActivity({
      user: req.user,
      action: 'task.created',
      entityType: 'task',
      entityId: saved._id,
      summary: engineer
        ? `${req.user.name} assigned ${saved.ticketNumber} "${saved.title}" to ${engineer.name}`
        : `${req.user.name} created ${saved.ticketNumber} "${saved.title}" (unassigned)`,
    });

    res.status(201).json(populated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// UPDATE task
// manager/admin → any field; engineer → own tasks, status only
router.put('/:id', authenticate, validateObjectId('id'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate('assignedTo', 'email name');
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isManagerOrAdmin = canManageRole(req.user.role);
    const prevStatus = task.status;
    const io = req.app.get('io');

    if (!isManagerOrAdmin) {
      const engineer = await findEngineerForUser(req.user);
      if (!engineer || !task.assignedTo || task.assignedTo._id.toString() !== engineer._id.toString()) {
        return res.status(403).json({ message: 'You can only update your own tasks' });
      }
      if (!VALID_STATUSES.has(req.body.status)) {
        return res.status(400).json({ message: 'Invalid task status' });
      }
      task.status = req.body.status;
      const prevStatusChanged = prevStatus !== task.status;
      if (prevStatusChanged) {
        task.history.push({
          actor: req.user._id,
          actorName: req.user.name,
          field: 'status',
          from: prevStatus,
          to: task.status,
          summary: `moved status from ${prevStatus} → ${task.status}`,
        });
      }
      await task.save();
      const updated = await populateTask(task);

      if (prevStatusChanged && task.createdBy && task.createdBy.toString() !== req.user._id.toString()) {
        await sendNotification(io, {
          userId: task.createdBy,
          type: 'task_updated',
          title: `${task.ticketNumber} moved to ${task.status}`,
          message: `${req.user.name} updated "${task.title}" from ${prevStatus} to ${task.status}.`,
          linkTab: 'tasks',
          meta: { taskId: task._id, ticketNumber: task.ticketNumber },
        });
      }

      if (prevStatusChanged) {
        await logActivity({
          user: req.user,
          action: 'task.status_changed',
          entityType: 'task',
          entityId: task._id,
          summary: `${req.user.name} moved ${task.ticketNumber} from ${prevStatus} → ${task.status}`,
        });
      }

      if (io) {
        io.emit('task_updated', updated);
      }

      return res.json(updated);
    }

    // Manager/admin: check occupancy if estimatedLoad, assignedTo, or status changes
    const prevAssigneeId = task.assignedTo?._id?.toString() || null;
    const prevAssigneeName = task.assignedTo?.name || 'Unassigned';
    const prevPriority = task.priority;
    const prevIssueType = task.issueType || 'Task';
    const prevLoad = task.estimatedLoad;
    const prevDueStr = task.dueDate ? task.dueDate.toISOString().slice(0, 10) : '';

    const newLoad = req.body.estimatedLoad !== undefined && req.body.estimatedLoad !== ''
      ? Number(req.body.estimatedLoad)
      : task.estimatedLoad;
    if (Number.isNaN(newLoad) || newLoad < 1 || newLoad > 100) {
      return res.status(400).json({ message: 'Estimated load must be between 1 and 100.' });
    }

    const hasAssigneeField = req.body.assignedTo !== undefined;
    const newAssignee = hasAssigneeField ? (req.body.assignedTo || null) : prevAssigneeId;
    const newStatus = req.body.status !== undefined ? req.body.status : task.status;

    if (!VALID_STATUSES.has(newStatus)) {
      return res.status(400).json({ message: 'Invalid task status' });
    }
    if (req.body.priority !== undefined && !VALID_PRIORITIES.has(req.body.priority)) {
      return res.status(400).json({ message: 'Invalid priority' });
    }
    if (req.body.issueType !== undefined && !VALID_ISSUE_TYPES.has(req.body.issueType)) {
      return res.status(400).json({ message: 'Invalid issue type' });
    }

    let newEngineer = null;
    const updateOutcome = await withEngineerLock(newAssignee, async () => {
      if (newAssignee) {
        if (!isValidObjectId(newAssignee)) {
          return { error: { status: 400, message: 'Invalid assignee identifier.' } };
        }
        newEngineer = await Engineer.findById(newAssignee).select('name email user');
        if (!newEngineer) return { error: { status: 404, message: 'Engineer not found' } };

        if (newStatus !== 'Done') {
          const currentOccupancy = await getOccupancy(newAssignee, req.params.id);
          if (currentOccupancy + newLoad > 100) {
            return {
              error: {
                status: 400,
                message: `${newEngineer.name} is ${currentOccupancy}% occupied. This update would exceed 100%.`,
                currentOccupancy,
              },
            };
          }
        }
      }

      if (req.body.title !== undefined) {
        const trimmedTitle = String(req.body.title).trim();
        if (!trimmedTitle) return { error: { status: 400, message: 'Task title is required.' } };
        task.title = trimmedTitle;
      }
      if (req.body.description !== undefined) task.description = req.body.description;
      if (req.body.issueType !== undefined) task.issueType = req.body.issueType;
      if (hasAssigneeField) task.assignedTo = newAssignee;
      if (req.body.status !== undefined) task.status = newStatus;
      if (req.body.priority !== undefined) task.priority = req.body.priority;
      if (req.body.estimatedLoad !== undefined && req.body.estimatedLoad !== '') task.estimatedLoad = newLoad;
      if (req.body.dueDate !== undefined) task.dueDate = req.body.dueDate || null;
      if (req.body.order !== undefined) task.order = Number(req.body.order) || 0;
      if (req.body.storyPoints !== undefined) {
        task.storyPoints = req.body.storyPoints === '' || req.body.storyPoints === null
          ? null
          : Number(req.body.storyPoints);
      }
      if (req.body.labels !== undefined) task.labels = normalizeStringArray(req.body.labels);
      if (req.body.requiredSkills !== undefined) task.requiredSkills = normalizeStringArray(req.body.requiredSkills);

      // Record field history entries for Jira-like Activity feed
      const pushHist = (field, from, to, summary) => {
        task.history.push({ actor: req.user._id, actorName: req.user.name, field, from, to, summary });
      };
      const assigneeChangedInner = prevAssigneeId !== (newAssignee || null);
      const newAssigneeNameInner = newEngineer?.name || 'Unassigned';
      if (assigneeChangedInner) {
        pushHist('assignee', prevAssigneeName, newAssigneeNameInner, `reassigned from ${prevAssigneeName} → ${newAssigneeNameInner}`);
      }
      if (prevStatus !== task.status) {
        pushHist('status', prevStatus, task.status, `moved status from ${prevStatus} → ${task.status}`);
      }
      if (prevPriority !== task.priority) {
        pushHist('priority', prevPriority, task.priority, `changed priority from ${prevPriority} → ${task.priority}`);
      }
      if (prevIssueType !== task.issueType) {
        pushHist('issueType', prevIssueType, task.issueType, `changed type from ${prevIssueType} → ${task.issueType}`);
      }
      if (prevLoad !== task.estimatedLoad) {
        pushHist('load', `${prevLoad}%`, `${task.estimatedLoad}%`, `changed load from ${prevLoad}% → ${task.estimatedLoad}%`);
      }
      const newDueStr = task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 10) : '';
      if (prevDueStr !== newDueStr) {
        pushHist('dueDate', prevDueStr || 'None', newDueStr || 'None', `updated due date to ${newDueStr || 'None'}`);
      }

      await task.save();
      return { ok: true };
    });

    if (updateOutcome.error) {
      const { status: st, ...body } = updateOutcome.error;
      return res.status(st).json(body);
    }

    const assigneeChanged = prevAssigneeId !== (newAssignee || null);
    const newAssigneeName = newEngineer?.name || 'Unassigned';

    const updated = await populateTask(task);

    // Notify new assignee on reassignment
    if (assigneeChanged && newEngineer) {
      const assigneeUser = await User.findOne({ email: newEngineer.email.toLowerCase() }).select('_id');
      if (assigneeUser && assigneeUser._id.toString() !== req.user._id.toString()) {
        await sendNotification(io, {
          userId: assigneeUser._id,
          type: 'task_assigned',
          title: `Assigned: ${task.ticketNumber}`,
          message: `${req.user.name} assigned "${task.title}" (${task.priority}, ${task.estimatedLoad}% load) to you.`,
          linkTab: 'tasks',
          meta: { taskId: task._id, ticketNumber: task.ticketNumber },
        });
      }
    }

    if (io) {
      io.emit('task_updated', updated);
    }

    if (assigneeChanged) {
      await logActivity({
        user: req.user,
        action: 'task.assigned',
        entityType: 'task',
        entityId: task._id,
        summary: `${req.user.name} assigned ${task.ticketNumber} from ${prevAssigneeName} → ${newAssigneeName}`,
      });
    } else if (prevStatus !== task.status) {
      await logActivity({
        user: req.user,
        action: 'task.status_changed',
        entityType: 'task',
        entityId: task._id,
        summary: `${req.user.name} moved ${task.ticketNumber} from ${prevStatus} → ${task.status}`,
      });
    } else {
      await logActivity({
        user: req.user,
        action: 'task.updated',
        entityType: 'task',
        entityId: task._id,
        summary: `${req.user.name} updated ${task.ticketNumber} "${task.title}"`,
      });
    }

    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// POST /api/tasks/:id/comments — add a comment
router.post('/:id/comments', authenticate, validateObjectId('id'), async (req, res) => {
  try {
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ message: 'Comment text is required.' });

    const task = await Task.findById(req.params.id).populate('assignedTo', 'email name');
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const comment = {
      author: req.user._id,
      authorName: req.user.name,
      authorRole: req.user.role,
      text,
    };
    task.comments.push(comment);
    await task.save();

    const savedComment = task.comments[task.comments.length - 1];
    const io = req.app.get('io');

    // Notify task creator & assignee (excluding commenter)
    const recipients = new Set();
    if (task.createdBy && task.createdBy.toString() !== req.user._id.toString()) {
      recipients.add(task.createdBy.toString());
    }
    if (task.assignedTo?.email) {
      const assigneeUser = await User.findOne({ email: task.assignedTo.email.toLowerCase() }).select('_id');
      if (assigneeUser && assigneeUser._id.toString() !== req.user._id.toString()) {
        recipients.add(assigneeUser._id.toString());
      }
    }
    await Promise.all(
      [...recipients].map((uid) =>
        sendNotification(io, {
          userId: uid,
          type: 'task_comment',
          title: `Comment on ${task.ticketNumber}`,
          message: `${req.user.name}: ${text.slice(0, 90)}${text.length > 90 ? '…' : ''}`,
          linkTab: 'tasks',
          meta: { taskId: task._id, ticketNumber: task.ticketNumber },
        })
      )
    );

    if (io) {
      io.emit('task_comment_added', { taskId: task._id.toString(), comment: savedComment });
    }

    await logActivity({
      user: req.user,
      action: 'task.commented',
      entityType: 'task',
      entityId: task._id,
      summary: `${req.user.name} commented on ${task.ticketNumber}`,
    });

    res.status(201).json(savedComment);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE /api/tasks/:id/comments/:commentId
router.delete('/:id/comments/:commentId', authenticate, validateObjectId('id', 'commentId'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const comment = task.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });

    const isOwner = comment.author.toString() === req.user._id.toString();
    const isManager = canManageRole(req.user.role);
    if (!isOwner && !isManager) {
      return res.status(403).json({ message: 'Not authorized to delete this comment' });
    }

    comment.deleteOne();
    await task.save();
    const io = req.app.get('io');
    if (io) {
      io.emit('task_comment_deleted', { taskId: task._id.toString(), commentId: req.params.commentId });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// POST /api/tasks/:id/subtasks — add a checklist item
router.post('/:id/subtasks', authenticate, validateObjectId('id'), async (req, res) => {
  try {
    const title = String(req.body.title || '').trim();
    if (!title) return res.status(400).json({ message: 'Subtask title is required.' });

    const task = await Task.findById(req.params.id).populate('assignedTo', 'email user');
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isManager = canManageRole(req.user.role);
    const isAssignee =
      (task.assignedTo?.user && task.assignedTo.user.toString() === req.user._id.toString()) ||
      task.assignedTo?.email?.toLowerCase() === req.user.email.toLowerCase();
    if (!isManager && !isAssignee) {
      return res.status(403).json({ message: 'Not authorized to edit subtasks on this task' });
    }

    task.subtasks.push({ title, done: false });
    await task.save();
    const io = req.app.get('io');
    if (io) {
      io.emit('task_subtasks_updated', { taskId: task._id.toString(), subtasks: task.subtasks });
    }
    res.status(201).json(task.subtasks);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/tasks/:id/subtasks/:subtaskId — toggle or rename subtask
router.put('/:id/subtasks/:subtaskId', authenticate, validateObjectId('id', 'subtaskId'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate('assignedTo', 'email user');
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isManager = canManageRole(req.user.role);
    const isAssignee =
      (task.assignedTo?.user && task.assignedTo.user.toString() === req.user._id.toString()) ||
      task.assignedTo?.email?.toLowerCase() === req.user.email.toLowerCase();
    if (!isManager && !isAssignee) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const sub = task.subtasks.id(req.params.subtaskId);
    if (!sub) return res.status(404).json({ message: 'Subtask not found' });

    if (req.body.done !== undefined) sub.done = Boolean(req.body.done);
    if (req.body.title !== undefined && req.body.title.trim()) sub.title = req.body.title.trim();

    await task.save();
    const io = req.app.get('io');
    if (io) {
      io.emit('task_subtasks_updated', { taskId: task._id.toString(), subtasks: task.subtasks });
    }
    res.json(task.subtasks);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE /api/tasks/:id/subtasks/:subtaskId
router.delete('/:id/subtasks/:subtaskId', authenticate, validateObjectId('id', 'subtaskId'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate('assignedTo', 'email user');
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isManager = canManageRole(req.user.role);
    const isAssignee =
      (task.assignedTo?.user && task.assignedTo.user.toString() === req.user._id.toString()) ||
      task.assignedTo?.email?.toLowerCase() === req.user.email.toLowerCase();
    if (!isManager && !isAssignee) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const sub = task.subtasks.id(req.params.subtaskId);
    if (!sub) return res.status(404).json({ message: 'Subtask not found' });

    sub.deleteOne();
    await task.save();
    const io = req.app.get('io');
    if (io) {
      io.emit('task_subtasks_updated', { taskId: task._id.toString(), subtasks: task.subtasks });
    }
    res.json(task.subtasks);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE task — admin or manager only
router.delete('/:id', authenticate, requireRole('admin', 'manager'), validateObjectId('id'), async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    const io = req.app.get('io');
    if (io) {
      io.emit('task_deleted', { taskId: req.params.id });
    }
    await logActivity({
      user: req.user,
      action: 'task.deleted',
      entityType: 'task',
      entityId: req.params.id,
      summary: `${req.user.name} deleted ${task.ticketNumber} "${task.title}"`,
    });
    res.json({ message: 'Task deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
