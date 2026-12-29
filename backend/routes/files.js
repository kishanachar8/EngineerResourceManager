const express = require('express');
const fs = require('fs');
const router = express.Router();
const Message = require('../models/Message');
const Group = require('../models/Group');
const { authenticate } = require('../middleware/auth');
const { resolveUploadPath } = require('../utils/files');
const { canAccessGroup } = require('../utils/validators');
const { MIME_TO_EXT, INLINE_SAFE_MIME } = require('../utils/fileMagic');

// GET /api/files/:filename — authenticated, authorized attachment download
router.get('/:filename', authenticate, async (req, res, next) => {
  try {
    const filename = req.params.filename;
    const fullPath = resolveUploadPath(filename);
    if (!fullPath) {
      return res.status(400).json({ message: 'Invalid filename.' });
    }

    const msg = await Message.findOne({
      'file.url': { $in: [`/api/files/${filename}`, `/uploads/${filename}`] },
    }).lean();

    if (!msg) {
      return res.status(404).json({ message: 'File not found.' });
    }

    const userId = req.user._id.toString();
    if (msg.groupId) {
      const group = await Group.findById(msg.groupId).select('members').lean();
      if (!group || !canAccessGroup(req.user, group)) {
        return res.status(403).json({ message: 'Not authorized to access this file.' });
      }
    } else {
      const isParticipant =
        msg.fromUser?.toString() === userId || msg.toUser?.toString() === userId;
      if (!isParticipant) {
        return res.status(403).json({ message: 'Not authorized to access this file.' });
      }
    }

    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ message: 'File not found on disk.' });
    }

    const safeMime = msg.file?.mimeType && MIME_TO_EXT[msg.file.mimeType]
      ? msg.file.mimeType
      : 'application/octet-stream';
    const isInline = INLINE_SAFE_MIME.has(safeMime);
    const downloadName = (msg.file?.name || filename).replace(/["\r\n]/g, '_');

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Type', safeMime);
    res.setHeader(
      'Content-Disposition',
      `${isInline ? 'inline' : 'attachment'}; filename="${downloadName}"`
    );

    res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
