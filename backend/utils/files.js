const path = require('path');
const fs = require('fs');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const SAFE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/;

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function extractFilenameFromUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  const match = trimmed.match(/^\/(?:api\/files|uploads)\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,120})$/);
  if (!match) return null;
  const name = path.basename(match[1]);
  if (!SAFE_NAME_RE.test(name) || name.includes('..')) return null;
  return name;
}

function resolveUploadPath(filename) {
  if (!filename || typeof filename !== 'string') return null;
  const base = path.basename(filename);
  if (base !== filename || !SAFE_NAME_RE.test(base) || base.includes('..')) return null;
  const resolved = path.resolve(UPLOADS_DIR, base);
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null;
  return resolved;
}

async function safeUnlinkUpload(url) {
  const filename = extractFilenameFromUrl(url);
  if (!filename) return;
  const fullPath = resolveUploadPath(filename);
  if (!fullPath) return;
  try {
    await fs.promises.unlink(fullPath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('safeUnlinkUpload error:', err.message);
    }
  }
}

module.exports = { UPLOADS_DIR, ensureUploadsDir, extractFilenameFromUrl, resolveUploadPath, safeUnlinkUpload };
