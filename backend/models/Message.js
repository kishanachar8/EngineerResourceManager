const mongoose = require('mongoose');

const reactionSchema = new mongoose.Schema(
  {
    emoji: { type: String, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    // Group chat: groupId set, toUser null
    // DM: groupId null, toUser set
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', default: null },
    toUser:  { type: mongoose.Schema.Types.ObjectId, ref: 'User',  default: null },
    fromUser:{ type: mongoose.Schema.Types.ObjectId, ref: 'User',  required: true },
    text: { type: String, trim: true, default: '', maxlength: 4000 },
    file: {
      url:      { type: String },
      name:     { type: String },
      mimeType: { type: String },
      size:     { type: Number },
    },
    reactions: [reactionSchema],
    // DM delivery/read lifecycle
    status: {
      type: String,
      enum: ['sent', 'delivered', 'read'],
      default: 'sent',
    },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

messageSchema.index({ groupId: 1, createdAt: -1 });
messageSchema.index({ fromUser: 1, toUser: 1, createdAt: -1 });
messageSchema.index({ toUser: 1, fromUser: 1, status: 1 });

module.exports = mongoose.model('Message', messageSchema);
