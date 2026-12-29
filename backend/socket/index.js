const jwt = require('jsonwebtoken');
const Message = require('../models/Message');
const User = require('../models/User');
const Group = require('../models/Group');
const {
  MAX_CHAT_TEXT_LENGTH,
  isValidObjectId,
  canAccessGroup,
  sanitizeFilePayload,
} = require('../utils/validators');

function setupSockets(io) {
  // Online presence: userId → Set of socketIds
  const onlineUsers = new Map();

  // Auth middleware
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('No token'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = await User.findById(decoded.id).select('-password');
      if (!socket.user) return next(new Error('User not found'));
      next();
    } catch {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    // Track typing contexts active for this socket so disconnect clears them
    const activeTyping = new Map(); // `${type}:${targetId}` → { type, targetId }

    if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
    onlineUsers.get(userId).add(socket.id);

    io.emit('presence_update', { userId, online: true });
    socket.join(`user:${userId}`);
    socket.emit('online_users', [...onlineUsers.keys()]);

    // ── Groups (authorized membership check) ────────────────────
    socket.on('join_group', async (groupId) => {
      try {
        if (!isValidObjectId(groupId)) return;
        const group = await Group.findById(groupId).select('members').lean();
        if (!group || !canAccessGroup(socket.user, group)) {
          socket.emit('error', 'Not authorized to join this group');
          return;
        }
        socket.join(`group:${groupId}`);
      } catch (err) {
        socket.emit('error', 'Failed to join group');
      }
    });

    socket.on('leave_group', (groupId) => {
      if (!isValidObjectId(groupId)) return;
      socket.leave(`group:${groupId}`);
    });

    // ── Group message ───────────────────────────────────────────
    socket.on('group_message', async ({ groupId, text, file } = {}) => {
      try {
        if (!isValidObjectId(groupId)) return;
        const group = await Group.findById(groupId).select('members').lean();
        if (!group || !canAccessGroup(socket.user, group)) {
          socket.emit('error', 'Not authorized to post in this group');
          return;
        }

        const cleanText = typeof text === 'string' ? text.trim() : '';
        if (cleanText.length > MAX_CHAT_TEXT_LENGTH) {
          socket.emit('error', `Message exceeds ${MAX_CHAT_TEXT_LENGTH} characters`);
          return;
        }
        const safeFile = sanitizeFilePayload(file);
        if (safeFile === null) {
          socket.emit('error', 'Invalid file attachment');
          return;
        }
        if (!cleanText && !safeFile?.url) return;

        const msg = await Message.create({
          groupId,
          fromUser: userId,
          text: cleanText,
          file: safeFile,
        });
        const populated = await msg.populate('fromUser', 'name');
        io.to(`group:${groupId}`).emit('new_message', populated);
      } catch (err) {
        socket.emit('error', 'Failed to send message');
      }
    });

    // ── DM ──────────────────────────────────────────────────────
    socket.on('dm_message', async ({ toUserId, text, file } = {}) => {
      try {
        if (!isValidObjectId(toUserId) || toUserId === userId) return;

        const cleanText = typeof text === 'string' ? text.trim() : '';
        if (cleanText.length > MAX_CHAT_TEXT_LENGTH) {
          socket.emit('error', `Message exceeds ${MAX_CHAT_TEXT_LENGTH} characters`);
          return;
        }
        const safeFile = sanitizeFilePayload(file);
        if (safeFile === null) {
          socket.emit('error', 'Invalid file attachment');
          return;
        }
        if (!cleanText && !safeFile?.url) return;

        const recipientExists = await User.exists({ _id: toUserId });
        if (!recipientExists) {
          socket.emit('error', 'Recipient not found');
          return;
        }

        const recipientOnline = onlineUsers.has(toUserId) && onlineUsers.get(toUserId).size > 0;
        const status = recipientOnline ? 'delivered' : 'sent';

        const msg = await Message.create({
          toUser: toUserId,
          fromUser: userId,
          text: cleanText,
          file: safeFile,
          status,
        });
        const populated = await msg.populate('fromUser', 'name');

        io.to(`user:${toUserId}`).emit('new_dm', populated);
        io.to(`user:${userId}`).emit('new_dm', populated);

        if (recipientOnline) {
          io.to(`user:${userId}`).emit('msg_status_update', {
            msgId: msg._id,
            status: 'delivered',
          });
        }
      } catch (err) {
        socket.emit('error', 'Failed to send direct message');
      }
    });

    // ── Mark DM messages as read ────────────────────────────────
    socket.on('mark_read', async ({ fromUserId } = {}) => {
      try {
        if (!isValidObjectId(fromUserId)) return;
        const now = new Date();
        const updated = await Message.updateMany(
          {
            fromUser: fromUserId,
            toUser: userId,
            groupId: null,
            status: { $in: ['sent', 'delivered'] },
          },
          { $set: { status: 'read', readAt: now } }
        );

        if (updated.modifiedCount > 0) {
          io.to(`user:${fromUserId}`).emit('msgs_read', {
            byUserId: userId,
            readAt: now,
          });
        }
      } catch {
        socket.emit('error', 'Failed to update read receipts');
      }
    });

    // ── Typing indicators (authorized for group rooms) ──────────
    socket.on('typing', async ({ type, targetId } = {}) => {
      if (!isValidObjectId(targetId)) return;
      const payload = { type, targetId, fromUserId: userId, fromName: socket.user.name };
      if (type === 'group') {
        const group = await Group.findById(targetId).select('members').lean();
        if (!group || !canAccessGroup(socket.user, group)) return;
        activeTyping.set(`group:${targetId}`, { type: 'group', targetId });
        socket.to(`group:${targetId}`).emit('user_typing', payload);
      } else if (type === 'dm') {
        activeTyping.set(`dm:${targetId}`, { type: 'dm', targetId });
        io.to(`user:${targetId}`).emit('user_typing', payload);
      }
    });

    socket.on('stop_typing', ({ type, targetId } = {}) => {
      if (!isValidObjectId(targetId)) return;
      activeTyping.delete(`${type}:${targetId}`);
      const payload = { type, targetId, fromUserId: userId };
      if (type === 'group') {
        socket.to(`group:${targetId}`).emit('user_stop_typing', payload);
      } else if (type === 'dm') {
        io.to(`user:${targetId}`).emit('user_stop_typing', payload);
      }
    });

    // ── Toggle emoji reaction (authorized) ──────────────────────
    socket.on('toggle_reaction', async ({ msgId, emoji } = {}) => {
      try {
        if (!isValidObjectId(msgId) || !emoji || String(emoji).length > 8) return;
        const msg = await Message.findById(msgId);
        if (!msg) return;

        if (msg.groupId) {
          const group = await Group.findById(msg.groupId).select('members').lean();
          if (!group || !canAccessGroup(socket.user, group)) return;
        } else {
          const isParticipant =
            msg.fromUser.toString() === userId || msg.toUser?.toString() === userId;
          if (!isParticipant) return;
        }

        const emojiStr = String(emoji);
        const idx = msg.reactions.findIndex(
          (r) => r.emoji === emojiStr && r.user.toString() === userId
        );
        if (idx >= 0) {
          msg.reactions.splice(idx, 1);
        } else {
          msg.reactions.push({ emoji: emojiStr, user: userId });
        }
        await msg.save();

        const payload = { msgId: msg._id.toString(), reactions: msg.reactions };
        if (msg.groupId) {
          io.to(`group:${msg.groupId}`).emit('message_reactions', payload);
        } else {
          io.to(`user:${msg.toUser}`).emit('message_reactions', payload);
          io.to(`user:${msg.fromUser}`).emit('message_reactions', payload);
        }
      } catch {
        socket.emit('error', 'Failed to toggle reaction');
      }
    });

    // ── Disconnect & cleanup typing indicators ──────────────────
    socket.on('disconnect', () => {
      for (const { type, targetId } of activeTyping.values()) {
        const payload = { type, targetId, fromUserId: userId };
        if (type === 'group') {
          socket.to(`group:${targetId}`).emit('user_stop_typing', payload);
        } else if (type === 'dm') {
          io.to(`user:${targetId}`).emit('user_stop_typing', payload);
        }
      }
      activeTyping.clear();

      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          io.emit('presence_update', { userId, online: false });
        }
      }
    });
  });

  return { onlineUsers };
}

module.exports = { setupSockets };
