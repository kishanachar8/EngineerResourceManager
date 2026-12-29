const fs = require('fs');

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
};

const INLINE_SAFE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

function startsWithBytes(buf, bytes, offset = 0) {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function isProbablySafeText(buf) {
  // Reject binary null bytes
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0) return false;
  }
  const head = buf.slice(0, 512).toString('utf8').trimStart().toLowerCase();
  // Guard against disguised HTML/SVG payloads
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<svg') || head.startsWith('<script')) {
    return false;
  }
  return true;
}

function verifyFileSignature(filePath, claimedMime) {
  if (!MIME_TO_EXT[claimedMime]) return false;

  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    const head = buf.subarray(0, bytesRead);

    switch (claimedMime) {
      case 'image/jpeg':
        return startsWithBytes(head, [0xff, 0xd8, 0xff]);
      case 'image/png':
        return startsWithBytes(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      case 'image/gif':
        return startsWithBytes(head, [0x47, 0x49, 0x46, 0x38]);
      case 'image/webp':
        return startsWithBytes(head, [0x52, 0x49, 0x46, 0x46]) && startsWithBytes(head, [0x57, 0x45, 0x42, 0x50], 8);
      case 'application/pdf':
        return startsWithBytes(head, [0x25, 0x50, 0x44, 0x46, 0x2d]);
      case 'application/zip':
      case 'application/x-zip-compressed':
      case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
        return startsWithBytes(head, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(head, [0x50, 0x4b, 0x05, 0x06]);
      case 'application/msword':
      case 'application/vnd.ms-excel':
      case 'application/vnd.ms-powerpoint':
        return startsWithBytes(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      case 'video/mp4':
        return startsWithBytes(head, [0x66, 0x74, 0x79, 0x70], 4);
      case 'video/webm':
        return startsWithBytes(head, [0x1a, 0x45, 0xdf, 0xa3]);
      case 'audio/wav':
        return startsWithBytes(head, [0x52, 0x49, 0x46, 0x46]) && startsWithBytes(head, [0x57, 0x41, 0x56, 0x45], 8);
      case 'audio/ogg':
        return startsWithBytes(head, [0x4f, 0x67, 0x67, 0x53]);
      case 'audio/mpeg':
        return startsWithBytes(head, [0x49, 0x44, 0x33]) || (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
      case 'text/plain':
      case 'text/csv': {
        const sample = Buffer.alloc(1024);
        const read = fs.readSync(fd, sample, 0, 1024, 0);
        return isProbablySafeText(sample.subarray(0, read));
      }
      default:
        return false;
    }
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

module.exports = { MIME_TO_EXT, INLINE_SAFE_MIME, verifyFileSignature, isProbablySafeText };
