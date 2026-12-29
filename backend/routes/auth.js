const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Group = require('../models/Group');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { logActivity } = require('../utils/activity');
const { canManageRole } = require('../utils/validators');

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });

const sanitize = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
});

// ── Bootstrap ────────────────────────────────────────────────────
// Creates the first admin account; disabled once any user exists.
router.post('/bootstrap', async (req, res, next) => {
  try {
    const count = await User.countDocuments();
    if (count > 0) {
      return res.status(403).json({ message: 'Bootstrap disabled — accounts already exist' });
    }
    const { name, email, password } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 8) {
      return res.status(400).json({ message: 'Name, email, and password (min 8 chars) are required' });
    }
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: String(password),
      role: 'admin',
    });
    // Race guard: if another concurrent bootstrap won, rollback this document
    const afterCount = await User.countDocuments();
    if (afterCount > 1) {
      await User.findByIdAndDelete(user._id);
      return res.status(403).json({ message: 'Bootstrap disabled — accounts already exist' });
    }
    res.status(201).json({ token: signToken(user._id), user: sanitize(user) });
  } catch (err) {
    next(err);
  }
});

// ── Login ────────────────────────────────────────────────────────
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (!user || !(await user.comparePassword(String(password)))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    res.json({ token: signToken(user._id), user: sanitize(user) });
  } catch (err) {
    next(err);
  }
});

// ── Get current user ─────────────────────────────────────────────
router.get('/me', authenticate, (req, res) => {
  res.json(sanitize(req.user));
});

// ── Create account ───────────────────────────────────────────────
// Admin   → can create admin / manager / engineer accounts
// Manager → can create engineer accounts only
router.post('/register', authenticate, async (req, res, next) => {
  try {
    const callerRole = req.user.role;
    const newRole = req.body?.role;

    if (!canManageRole(callerRole)) {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }
    if ((newRole === 'admin' || newRole === 'manager') && callerRole !== 'admin') {
      return res.status(403).json({ message: 'Only admins can create admin or manager accounts' });
    }

    const { name, email, password, role } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      return res.status(400).json({ message: 'Name, email, and password (min 6 chars) are required' });
    }
    const allowedRoles = callerRole === 'admin' ? ['admin', 'manager', 'engineer'] : ['engineer'];
    const safeRole = allowedRoles.includes(role) ? role : 'engineer';

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: String(password),
      role: safeRole,
    });
    await logActivity({
      user: req.user,
      action: 'user.created',
      entityType: 'user',
      entityId: user._id,
      summary: `${req.user.name} created ${user.role} account for ${user.name}`,
    });
    res.status(201).json({ user: sanitize(user) });
  } catch (err) {
    next(err);
  }
});

// ── List user accounts (scoped projection for engineers) ─────────
router.get('/users', authenticate, async (req, res, next) => {
  try {
    const projection = canManageRole(req.user.role)
      ? 'name email role createdAt'
      : 'name role email';
    const users = await User.find().select(projection).sort({ createdAt: -1 }).lean();
    res.json(users);
  } catch (err) {
    next(err);
  }
});

// ── Change own password ──────────────────────────────────────────
router.put('/change-password', authenticate, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }
    const user = await User.findById(req.user._id);
    if (!user || !(await user.comparePassword(String(currentPassword || '')))) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }
    user.password = String(newPassword);
    await user.save();
    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    next(err);
  }
});

// ── Reset another user's password ───────────────────────────────
// Admin   → can reset anyone
// Manager → can reset engineer accounts only
router.put('/reset-password/:userId', authenticate, validateObjectId('userId'), async (req, res, next) => {
  try {
    const callerRole = req.user.role;
    if (!canManageRole(callerRole)) {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }

    const target = await User.findById(req.params.userId);
    if (!target) return res.status(404).json({ message: 'User not found' });

    if (callerRole === 'manager' && target.role !== 'engineer') {
      return res.status(403).json({ message: 'Managers can only reset engineer passwords' });
    }

    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    target.password = String(newPassword);
    await target.save();
    res.json({ message: 'Password reset successfully' });
  } catch (err) {
    next(err);
  }
});

// ── Delete user account (admin only) ────────────────────────────
router.delete('/users/:userId', authenticate, requireRole('admin'), validateObjectId('userId'), async (req, res, next) => {
  try {
    if (req.params.userId === req.user._id.toString()) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }
    const user = await User.findByIdAndDelete(req.params.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Cascade cleanup: remove from group memberships and disconnect active sockets
    await Group.updateMany({ members: user._id }, { $pull: { members: user._id } });
    const io = req.app.get('io');
    if (io) {
      io.in(`user:${req.params.userId}`).disconnectSockets(true);
    }

    await logActivity({
      user: req.user,
      action: 'user.deleted',
      entityType: 'user',
      entityId: req.params.userId,
      summary: `${req.user.name} deleted account for ${user.name}`,
    });
    res.json({ message: 'Account deleted' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
