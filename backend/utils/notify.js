const Notification = require('../models/Notification');
const User = require('../models/User');

async function sendNotification(io, { userId, type, title, message, linkTab = '', meta = {} }) {
  try {
    if (!userId) return null;
    const notif = await Notification.create({
      user: userId,
      type,
      title,
      message,
      linkTab,
      meta,
    });
    if (io) {
      io.to(`user:${userId.toString()}`).emit('new_notification', notif);
    }
    return notif;
  } catch (err) {
    console.error('sendNotification error:', err.message);
    return null;
  }
}

async function notifyManagers(io, { excludeUserId, type, title, message, linkTab = '', meta = {} }) {
  try {
    const query = { role: { $in: ['admin', 'manager'] } };
    if (excludeUserId) query._id = { $ne: excludeUserId };
    const managers = await User.find(query).select('_id');
    await Promise.all(
      managers.map((m) =>
        sendNotification(io, { userId: m._id, type, title, message, linkTab, meta })
      )
    );
  } catch (err) {
    console.error('notifyManagers error:', err.message);
  }
}

module.exports = { sendNotification, notifyManagers };
