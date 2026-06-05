const express = require('express');
const router = express.Router();
const Group = require('../models/Group');
const Message = require('../models/Message');
const { authenticate, requireRole } = require('../middleware/auth');

const canManage = (role) => role === 'admin' || role === 'manager';

// GET groups — admin/manager see all; engineer sees only own groups
router.get('/', authenticate, async (req, res) => {
  try {
    const query = canManage(req.user.role) ? {} : { members: req.user._id };
    const groups = await Group.find(query)
      .populate('members', 'name email')
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 });
    res.json(groups);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// CREATE group — admin or manager
router.post('/', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const group = await Group.create({ ...req.body, createdBy: req.user._id });
    const populated = await group.populate('members', 'name email');
    res.status(201).json(populated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// UPDATE group — admin or manager
router.put('/:id', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    const group = await Group.findByIdAndUpdate(req.params.id, req.body, { new: true })
      .populate('members', 'name email');
    if (!group) return res.status(404).json({ message: 'Group not found' });
    res.json(group);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE group — admin or manager
router.delete('/:id', authenticate, requireRole('admin', 'manager'), async (req, res) => {
  try {
    await Group.findByIdAndDelete(req.params.id);
    await Message.deleteMany({ groupId: req.params.id });
    res.json({ message: 'Group deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET messages — admin/manager bypass membership; engineer must be a member
router.get('/:id/messages', authenticate, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ message: 'Group not found' });

    if (!canManage(req.user.role)) {
      const isMember = group.members.some((m) => m.toString() === req.user._id.toString());
      if (!isMember) return res.status(403).json({ message: 'Not a member of this group' });
    }

    const messages = await Message.find({ groupId: req.params.id })
      .populate('fromUser', 'name')
      .sort({ createdAt: 1 })
      .limit(200);
    res.json(messages);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
