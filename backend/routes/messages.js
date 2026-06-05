const express = require('express');
const router = express.Router();
const Message = require('../models/Message');
const { authenticate } = require('../middleware/auth');

// GET DM history between current user and another user
router.get('/dm/:userId', authenticate, async (req, res) => {
  try {
    const me = req.user._id;
    const other = req.params.userId;
    const messages = await Message.find({
      groupId: null,
      $or: [
        { fromUser: me, toUser: other },
        { fromUser: other, toUser: me },
      ],
    })
      .populate('fromUser', 'name')
      .sort({ createdAt: 1 })
      .limit(200);
    res.json(messages);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Mark all messages from another user as read (called when opening conversation)
router.put('/dm/:userId/read', authenticate, async (req, res) => {
  try {
    const now = new Date();
    await Message.updateMany(
      {
        fromUser: req.params.userId,
        toUser: req.user._id,
        status: { $in: ['sent', 'delivered'] },
      },
      { $set: { status: 'read', readAt: now } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
