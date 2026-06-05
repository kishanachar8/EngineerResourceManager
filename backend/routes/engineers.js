const express = require('express');
const router = express.Router();
const Engineer = require('../models/Engineer');
const { authenticate, requireRole } = require('../middleware/auth');

// GET all engineers — any authenticated user
router.get('/', authenticate, async (req, res) => {
  try {
    const engineers = await Engineer.find().sort({ createdAt: -1 });
    res.json(engineers);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET own profile by email — must come before /:id
router.get('/me', authenticate, async (req, res) => {
  try {
    const engineer = await Engineer.findOne({ email: req.user.email });
    if (!engineer) return res.status(404).json({ message: 'No engineer profile linked to this account' });
    res.json(engineer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET single engineer — any authenticated user
router.get('/:id', authenticate, async (req, res) => {
  try {
    const engineer = await Engineer.findById(req.params.id);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });
    res.json(engineer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// CREATE engineer — admin or manager
router.post('/', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const engineer = new Engineer(req.body);
    const saved = await engineer.save();
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// UPDATE engineer
// admin/manager → anyone   |   engineer → own record only
router.put('/:id', authenticate, async (req, res) => {
  try {
    const engineer = await Engineer.findById(req.params.id);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });

    const role = req.user.role;
    if (role === 'engineer' && engineer.email !== req.user.email) {
      return res.status(403).json({ message: 'You can only update your own profile' });
    }

    const updated = await Engineer.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE engineer — admin or manager
router.delete('/:id', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const engineer = await Engineer.findByIdAndDelete(req.params.id);
    if (!engineer) return res.status(404).json({ message: 'Engineer not found' });
    res.json({ message: 'Engineer removed successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
