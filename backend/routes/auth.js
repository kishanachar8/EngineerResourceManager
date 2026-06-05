const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authenticate, requireRole } = require('../middleware/auth');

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
router.post('/bootstrap', async (req, res) => {
  try {
    const count = await User.countDocuments();
    if (count > 0) {
      return res.status(403).json({ message: 'Bootstrap disabled — accounts already exist' });
    }
    const user = await User.create({ ...req.body, role: 'admin' });
    res.status(201).json({ token: signToken(user._id), user: sanitize(user) });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ── Login ────────────────────────────────────────────────────────
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase() });
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    res.json({ token: signToken(user._id), user: sanitize(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── Get current user ─────────────────────────────────────────────
router.get('/me', authenticate, (req, res) => {
  res.json(sanitize(req.user));
});

// ── Create account ───────────────────────────────────────────────
// Admin  → can create admin / manager / engineer accounts
// Manager → can create engineer accounts only
router.post('/register', authenticate, async (req, res) => {
  try {
    const callerRole = req.user.role;
    const newRole = req.body.role;

    if (callerRole !== 'admin' && callerRole !== 'manager') {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }
    if ((newRole === 'admin' || newRole === 'manager') && callerRole !== 'admin') {
      return res.status(403).json({ message: 'Only admins can create admin or manager accounts' });
    }

    const user = await User.create(req.body);
    res.status(201).json({ user: sanitize(user) });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ── List all user accounts (any authenticated user — needed for DM directory) ──
router.get('/users', authenticate, async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── Change own password ──────────────────────────────────────────
router.put('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }
    const user = await User.findById(req.user._id);
    if (!(await user.comparePassword(currentPassword))) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }
    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ── Reset another user's password ───────────────────────────────
// Admin  → can reset anyone
// Manager → can reset engineer accounts only
router.put('/reset-password/:userId', authenticate, async (req, res) => {
  try {
    const callerRole = req.user.role;
    if (callerRole !== 'admin' && callerRole !== 'manager') {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }

    const target = await User.findById(req.params.userId);
    if (!target) return res.status(404).json({ message: 'User not found' });

    if (callerRole === 'manager' && target.role !== 'engineer') {
      return res.status(403).json({ message: 'Managers can only reset engineer passwords' });
    }

    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    target.password = newPassword;
    await target.save();
    res.json({ message: 'Password reset successfully' });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ── Delete user account (admin only) ────────────────────────────
router.delete('/users/:userId', authenticate, requireRole('admin'), async (req, res) => {
  try {
    if (req.params.userId === req.user._id.toString()) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }
    const user = await User.findByIdAndDelete(req.params.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ message: 'Account deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
