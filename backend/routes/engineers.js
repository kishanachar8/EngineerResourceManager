const express = require('express');
const router = express.Router();
const Engineer = require('../models/Engineer');
const User = require('../models/User');
const Task = require('../models/Task');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { logActivity } = require('../utils/activity');
const { findEngineerForUser } = require('../utils/engineerLink');

// GET all engineers — any authenticated user
router.get('/', authenticate, async (req, res, next) => {
  try {
    const engineers = await Engineer.find().sort({ createdAt: -1 });
    res.json(engineers);
  } catch (err) {
    next(err);
  }
});

// GET own profile by explicit user link (with email fallback) — must come before /:id
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const engineer = await findEngineerForUser(req.user);
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked to this account' });
    res.json(engineer);
  } catch (err) {
    next(err);
  }
});

// GET single engineer — any authenticated user
router.get('/:id', authenticate, validateObjectId('id'), async (req, res, next) => {
  try {
    const engineer = await Engineer.findById(req.params.id);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });
    res.json(engineer);
  } catch (err) {
    next(err);
  }
});

// CREATE engineer — admin or manager
router.post('/', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const { name, email, role, skills, experience, status, project } = req.body || {};
    const normalizedEmail = email?.toLowerCase().trim();
    const linkedUser = normalizedUserId(normalizedEmail ? await User.findOne({ email: normalizedEmail }).select('_id').lean() : null);

    const engineer = new Engineer({
      user: linkedUser,
      name,
      email: normalizedEmail,
      role,
      skills: Array.isArray(skills) ? skills : [],
      experience,
      status,
      project,
    });
    const saved = await engineer.save();
    await logActivity({
      user: req.user,
      action: 'engineer.created',
      entityType: 'engineer',
      entityId: saved._id,
      summary: `${req.user.name} added engineer ${saved.name} (${saved.role})`,
    });
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
});

function normalizedUserId(doc) {
  return doc?._id || null;
}

// UPDATE engineer
// admin/manager → anyone   |   engineer → own record only (restricted fields)
router.put('/:id', authenticate, validateObjectId('id'), async (req, res, next) => {
  try {
    const engineer = await Engineer.findById(req.params.id);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });

    const role = req.user.role;
    let payload;
    if (role === 'engineer') {
      const isOwner =
        (engineer.user && engineer.user.toString() === req.user._id.toString()) ||
        engineer.email.toLowerCase() === req.user.email.toLowerCase();
      if (!isOwner) {
        return res.status(403).json({ message: 'You can only update your own profile' });
      }
      // Prevent engineers from escalating/altering email, role, or experience
      payload = {};
      for (const field of ['name', 'skills', 'status', 'project']) {
        if (req.body[field] !== undefined) payload[field] = req.body[field];
      }
    } else {
      const { name, email, role: engRole, skills, experience, status, project } = req.body || {};
      payload = {};
      if (name !== undefined) payload.name = name;
      if (email !== undefined) {
        payload.email = email.toLowerCase().trim();
        const linked = await User.findOne({ email: payload.email }).select('_id').lean();
        if (linked) payload.user = linked._id;
      }
      if (engRole !== undefined) payload.role = engRole;
      if (skills !== undefined) payload.skills = Array.isArray(skills) ? skills : [];
      if (experience !== undefined) payload.experience = experience;
      if (status !== undefined) payload.status = status;
      if (project !== undefined) payload.project = project;
    }

    const updated = await Engineer.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    await logActivity({
      user: req.user,
      action: 'engineer.updated',
      entityType: 'engineer',
      entityId: updated._id,
      summary: `${req.user.name} updated profile for ${updated.name}`,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DELETE engineer — admin or manager
router.delete('/:id', authenticate, requireRole('admin', 'manager'), validateObjectId('id'), async (req, res, next) => {
  try {
    const activeTasks = await Task.countDocuments({ assignedTo: req.params.id, status: { $nin: ['Done'] } });
    if (activeTasks > 0 && req.query.force !== 'true') {
      return res.status(409).json({
        message: `Engineer still has ${activeTasks} active task(s). Complete or reassign them before removing.`,
        activeTasks,
      });
    }
    const engineer = await Engineer.findByIdAndDelete(req.params.id);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });

    // Avoid dangling assignedTo refs when forced deletion occurs
    await Task.updateMany({ assignedTo: req.params.id }, { $set: { assignedTo: null } });

    await logActivity({
      user: req.user,
      action: 'engineer.deleted',
      entityType: 'engineer',
      entityId: req.params.id,
      summary: `${req.user.name} removed engineer ${engineer.name}`,
    });
    res.json({ message: 'Engineer removed successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
