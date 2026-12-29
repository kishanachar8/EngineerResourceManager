const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { UPLOADS_DIR, ensureUploadsDir } = require('../utils/files');
const { MIME_TO_EXT, verifyFileSignature } = require('../utils/fileMagic');

ensureUploadsDir();

const ALLOWED_MIME = new Set(Object.keys(MIME_TO_EXT));

const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype] || '';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`File type "${file.mimetype}" is not allowed.`));
    }
  },
});

router.post('/', authenticate, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE'
        ? 'File is too large. Maximum size is 25 MB.'
        : err.message || 'Upload failed.';
      return res.status(400).json({ message: msg });
    }
    if (!req.file) return res.status(400).json({ message: 'No file uploaded.' });

    // Verify file magic bytes match the claimed MIME type
    if (!verifyFileSignature(req.file.path, req.file.mimetype)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore cleanup error
      }
      return res.status(400).json({ message: 'File content does not match the declared file type.' });
    }

    res.json({
      url: `/api/files/${req.file.filename}`,
      name: String(req.file.originalname || 'attachment').slice(0, 200),
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  });
});

module.exports = router;
