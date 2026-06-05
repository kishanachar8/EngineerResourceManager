const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    // Group chat: groupId set, toUser null
    // DM: groupId null, toUser set
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', default: null },
    toUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    fromUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true },
    // DM delivery/read lifecycle
    // 'sent'      → message saved, recipient not yet online
    // 'delivered' → recipient's socket received it
    // 'read'      → recipient opened the conversation
    status: {
      type: String,
      enum: ['sent', 'delivered', 'read'],
      default: 'sent',
    },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Message', messageSchema);
