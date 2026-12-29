const express = require('express');
const router = express.Router();
const Message = require('../models/Message');
const { authenticate } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { safeUnlinkUpload } = require('../utils/files');
const { canManageRole } = require('../utils/validators');

// GET unread DM counts per sender — persists unread badges across reloads
router.get('/unread', authenticate, async (req, res, next) => {
  try {
    const rows = await Message.aggregate([
      {
        $match: {
          groupId: null,
          toUser: req.user._id,
          status: { $in: ['sent', 'delivered'] },
        },
      },
      {
        $group: {
          _id: '$fromUser',
          count: { $sum: 1 },
        },
      },
    ]);
    const counts = {};
    for (const r of rows) {
      counts[r._id.toString()] = r.count;
    }
    res.json(counts);
  } catch (err) {
    next(err);
  }
});

// GET DM history between current user and another user (supports ?before=<ISO>&limit=100)
router.get('/dm/:userId', authenticate, validateObjectId('userId'), async (req, res, next) => {
  try {
    const me = req.user._id;
    const other = req.params.userId;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
    const query = {
      groupId: null,
      $or: [
        { fromUser: me, toUser: other },
        { fromUser: other, toUser: me },
      ],
    };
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

// Mark all messages from another user as read (called when opening conversation)
router.put('/dm/:userId/read', authenticate, validateObjectId('userId'), async (req, res, next) => {
  try {
    const now = new Date();
    await Message.updateMany(
      {
        fromUser: req.params.userId,
        toUser: req.user._id,
        groupId: null,
        status: { $in: ['sent', 'delivered'] },
      },
      { $set: { status: 'read', readAt: now } }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// DELETE a message (sender, or admin/manager for group messages) + unlink attachment
router.delete('/:id', authenticate, validateObjectId('id'), async (req, res, next) => {
  try {
    const msg = await Message.findById(req.params.id);
    if (!msg) return res.status(404).json({ message: 'Message not found' });

    const isOwner = msg.fromUser.toString() === req.user._id.toString();
    if (!isOwner && !(msg.groupId && canManageRole(req.user.role))) {
      return res.status(403).json({ message: 'Not authorized to delete this message' });
    }

    const fileUrl = msg.file?.url;
    await Message.findByIdAndDelete(msg._id);
    if (fileUrl) await safeUnlinkUpload(fileUrl);

    const io = req.app.get('io');
    if (io) {
      if (msg.groupId) {
        io.to(`group:${msg.groupId}`).emit('message_deleted', { msgId: msg._id.toString() });
      } else {
        io.to(`user:${msg.toUser}`).emit('message_deleted', { msgId: msg._id.toString() });
        io.to(`user:${msg.fromUser}`).emit('message_deleted', { msgId: msg._id.toString() });
      }
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
