const express = require('express');
const router = express.Router();
const Group = require('../models/Group');
const Message = require('../models/Message');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { logActivity } = require('../utils/activity');
const { safeUnlinkUpload } = require('../utils/files');
const { canManageRole, canAccessGroup } = require('../utils/validators');

// GET groups — admin/manager see all; engineer sees only own groups
router.get('/', authenticate, async (req, res, next) => {
  try {
    const query = canManageRole(req.user.role) ? {} : { members: req.user._id };
    const groups = await Group.find(query)
      .populate('members', 'name email')
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 });
    res.json(groups);
  } catch (err) {
    next(err);
  }
});

// CREATE group — admin or manager
router.post('/', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const { name, description, type, projectName, members } = req.body || {};
    const group = await Group.create({
      name,
      description: description || '',
      type: type === 'project' ? 'project' : 'channel',
      projectName: projectName || '',
      members: Array.isArray(members) ? members : [],
      createdBy: req.user._id,
    });
    const populated = await group.populate('members', 'name email');
    await logActivity({
      user: req.user,
      action: 'group.created',
      entityType: 'group',
      entityId: group._id,
      summary: `${req.user.name} created ${group.type} "${group.name}"`,
    });
    res.status(201).json(populated);
  } catch (err) {
    next(err);
  }
});

// UPDATE group — admin or manager
router.put('/:id', authenticate, requireRole('admin', 'manager'), validateObjectId('id'), async (req, res, next) => {
  try {
    const { name, description, type, projectName, members } = req.body || {};
    const payload = {};
    if (name !== undefined) payload.name = name;
    if (description !== undefined) payload.description = description;
    if (type !== undefined) payload.type = type === 'project' ? 'project' : 'channel';
    if (projectName !== undefined) payload.projectName = projectName;
    if (Array.isArray(members)) payload.members = members;

    const group = await Group.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true })
      .populate('members', 'name email');
    if (!group) return res.status(404).json({ message: 'Group not found' });
    res.json(group);
  } catch (err) {
    next(err);
  }
});

// DELETE group — admin or manager (also cleans up uploaded attachment files)
router.delete('/:id', authenticate, requireRole('admin', 'manager'), validateObjectId('id'), async (req, res, next) => {
  try {
    const group = await Group.findByIdAndDelete(req.params.id);
    if (!group) return res.status(404).json({ message: 'Group not found' });

    const fileMsgs = await Message.find({ groupId: req.params.id, 'file.url': { $exists: true, $ne: '' } })
      .select('file.url')
      .lean();
    await Message.deleteMany({ groupId: req.params.id });
    await Promise.all(fileMsgs.map((m) => safeUnlinkUpload(m.file?.url)));

    await logActivity({
      user: req.user,
      action: 'group.deleted',
      entityType: 'group',
      entityId: req.params.id,
      summary: `${req.user.name} deleted group "${group.name}"`,
    });
    res.json({ message: 'Group deleted' });
  } catch (err) {
    next(err);
  }
});

// GET messages — supports optional cursor pagination (?before=<ISO date>&limit=50)
router.get('/:id/messages', authenticate, validateObjectId('id'), async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id).select('members').lean();
    if (!group) return res.status(404).json({ message: 'Group not found' });

    if (!canAccessGroup(req.user, group)) {
      return res.status(403).json({ message: 'Not a member of this group' });
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
    const query = { groupId: req.params.id };
    if (req.query.before) {
      const beforeDate = new Date(req.query.before);
      if (!Number.isNaN(beforeDate.getTime())) {
        query.createdAt = { $lt: beforeDate };
      }
    }

    const messages = await Message.find(query)
      .populate('fromUser', 'name')
      .sort({ createdAt: -1 })
      .limit(limit);

    messages.reverse();
    res.json(messages);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
