const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    // Group chat: groupId set, toUser null
    // DM: groupId null, toUser set
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', default: null },
    toUser:  { type: mongoose.Schema.Types.ObjectId, ref: 'User',  default: null },
    fromUser:{ type: mongoose.Schema.Types.ObjectId, ref: 'User',  required: true },
    text: { type: String, trim: true, default: '' },
    file: {
      url:      { type: String },
      name:     { type: String },
      mimeType: { type: String },
      size:     { type: Number },
    },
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

module.exports = mongoose.model('Message', messageSchema);
