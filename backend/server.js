const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const Message = require('./models/Message');
const User = require('./models/User');
const Group = require('./models/Group');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

mongoose
  .connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('MongoDB connected');
    const count = await User.countDocuments();
    if (count === 0) {
      await User.create({
        name: 'Admin',
        email: 'Admin@admin.com',
        password: 'admin123',
        role: 'admin',
      });
      console.log('Default admin created → Admin@admin.com / admin123');
    }
  })
  .catch((err) => console.error('MongoDB connection error:', err));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/engineers', require('./routes/engineers'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/groups', require('./routes/groups'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/attendance', require('./routes/attendance'));

// ── Online presence: userId → socketId ──────────────────────────
const onlineUsers = new Map(); // userId → Set of socketIds

// ── Socket auth middleware ───────────────────────────────────────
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

// ── Connection ───────────────────────────────────────────────────
io.on('connection', (socket) => {
  const userId = socket.user._id.toString();

  // Track online presence
  if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId).add(socket.id);

  // Broadcast presence to everyone
  io.emit('presence_update', { userId, online: true });

  // Join personal room for DMs
  socket.join(`user:${userId}`);

  // Send current online list to the newly connected user
  socket.emit('online_users', [...onlineUsers.keys()]);

  // ── Groups ────────────────────────────────────────────────────
  socket.on('join_group', (groupId) => socket.join(`group:${groupId}`));
  socket.on('leave_group', (groupId) => socket.leave(`group:${groupId}`));

  // ── Group message ─────────────────────────────────────────────
  socket.on('group_message', async ({ groupId, text, file }) => {
    try {
      const group = await Group.findById(groupId);
      if (!group) return;
      const isMember =
        socket.user.role === 'admin' ||
        socket.user.role === 'manager' ||
        group.members.some((m) => m.toString() === userId);
      if (!isMember) return;
      if (!text?.trim() && !file?.url) return;

      const msg = await Message.create({ groupId, fromUser: userId, text: text || '', file: file || undefined });
      const populated = await msg.populate('fromUser', 'name');
      io.to(`group:${groupId}`).emit('new_message', populated);
    } catch (err) {
      socket.emit('error', err.message);
    }
  });

  // ── DM ────────────────────────────────────────────────────────
  socket.on('dm_message', async ({ toUserId, text, file }) => {
    try {
      if (!text?.trim() && !file?.url) return;
      // Determine initial status: delivered if recipient is online, else sent
      const recipientOnline = onlineUsers.has(toUserId) && onlineUsers.get(toUserId).size > 0;
      const status = recipientOnline ? 'delivered' : 'sent';

      const msg = await Message.create({ toUser: toUserId, fromUser: userId, text: text || '', file: file || undefined, status });
      const populated = await msg.populate('fromUser', 'name');

      // Deliver to recipient
      io.to(`user:${toUserId}`).emit('new_dm', populated);
      // Echo to sender
      io.to(`user:${userId}`).emit('new_dm', populated);

      // If recipient is online, immediately notify sender that it's delivered
      if (recipientOnline) {
        io.to(`user:${userId}`).emit('msg_status_update', {
          msgId: msg._id,
          status: 'delivered',
        });
      }
    } catch (err) {
      socket.emit('error', err.message);
    }
  });

  // ── Mark messages as read ─────────────────────────────────────
  // Client emits when they open a DM conversation
  socket.on('mark_read', async ({ fromUserId }) => {
    try {
      const now = new Date();
      const updated = await Message.updateMany(
        {
          fromUser: fromUserId,
          toUser: userId,
          status: { $in: ['sent', 'delivered'] },
        },
        { $set: { status: 'read', readAt: now } }
      );

      if (updated.modifiedCount > 0) {
        // Tell the sender their messages were read
        io.to(`user:${fromUserId}`).emit('msgs_read', {
          byUserId: userId,
          readAt: now,
        });
      }
    } catch (err) {
      socket.emit('error', err.message);
    }
  });

  // ── Disconnect ────────────────────────────────────────────────
  socket.on('disconnect', () => {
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

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
