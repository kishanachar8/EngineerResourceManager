const mongoose = require('mongoose');

const SAFE_UPLOAD_URL_RE = /^\/(?:api\/files|uploads)\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,120})$/;
const MAX_CHAT_TEXT_LENGTH = 4000;

function isValidObjectId(id) {
  if (!id || typeof id !== 'string') return false;
  return mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === id;
}

function escapeRegex(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function canManageRole(role) {
  return role === 'admin' || role === 'manager';
}

function canAccessGroup(user, group) {
  if (!user || !group) return false;
  if (canManageRole(user.role)) return true;
  const uid = user._id?.toString();
  if (!uid) return false;
  return Array.isArray(group.members) && group.members.some((m) => (m._id || m).toString() === uid);
}

function sanitizeFilePayload(file) {
  if (!file || typeof file !== 'object') return undefined;
  const url = typeof file.url === 'string' ? file.url.trim() : '';
  const match = url.match(SAFE_UPLOAD_URL_RE);
  if (!match || match[1].includes('..')) return null; // invalid

  const name = typeof file.name === 'string' ? file.name.trim().slice(0, 200) : 'attachment';
  const mimeType = typeof file.mimeType === 'string' ? file.mimeType.trim().slice(0, 120) : 'application/octet-stream';
  const size = Number.isFinite(Number(file.size)) && Number(file.size) >= 0 ? Math.min(Number(file.size), 25 * 1024 * 1024) : 0;

  return { url, name, mimeType, size };
}

function startOfDayUTC(d = new Date()) {
  const dt = new Date(d);
  dt.setUTCHours(0, 0, 0, 0);
  return dt;
}

module.exports = {
  MAX_CHAT_TEXT_LENGTH,
  isValidObjectId,
  escapeRegex,
  canManageRole,
  canAccessGroup,
  sanitizeFilePayload,
  startOfDayUTC,
};
