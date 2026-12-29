const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { validateEnv, getAllowedOrigins } = require('../config/env');
const {
  isValidObjectId,
  escapeRegex,
  canAccessGroup,
  sanitizeFilePayload,
} = require('../utils/validators');
const { extractFilenameFromUrl, resolveUploadPath } = require('../utils/files');
const { verifyFileSignature } = require('../utils/fileMagic');

describe('config/env', () => {
  it('throws when required env vars are missing', () => {
    const prevMongo = process.env.MONGO_URI;
    const prevJwt = process.env.JWT_SECRET;
    delete process.env.MONGO_URI;
    delete process.env.JWT_SECRET;
    try {
      assert.throws(() => validateEnv(), /MONGO_URI/);
    } finally {
      if (prevMongo !== undefined) process.env.MONGO_URI = prevMongo;
      if (prevJwt !== undefined) process.env.JWT_SECRET = prevJwt;
    }
  });

  it('rejects short JWT_SECRET in production', () => {
    const prev = { ...process.env };
    process.env.NODE_ENV = 'production';
    process.env.MONGO_URI = 'mongodb://localhost/test';
    process.env.JWT_SECRET = 'short-secret';
    try {
      assert.throws(() => validateEnv(), /32 characters/);
    } finally {
      process.env = prev;
    }
  });

  it('parses comma-separated allowed origins', () => {
    const prev = process.env.CORS_ORIGIN;
    process.env.CORS_ORIGIN = 'http://localhost:5173, https://app.example.com';
    try {
      assert.deepEqual(getAllowedOrigins(), ['http://localhost:5173', 'https://app.example.com']);
    } finally {
      if (prev === undefined) delete process.env.CORS_ORIGIN;
      else process.env.CORS_ORIGIN = prev;
    }
  });
});

describe('utils/validators', () => {
  it('validates ObjectIds strictly', () => {
    assert.equal(isValidObjectId('507f1f77bcf86cd799439011'), true);
    assert.equal(isValidObjectId('not-an-id'), false);
    assert.equal(isValidObjectId('123456789012'), false);
    assert.equal(isValidObjectId(null), false);
  });

  it('escapes regex metacharacters', () => {
    assert.equal(escapeRegex('a+b*(c)?'), 'a\\+b\\*\\(c\\)\\?');
  });

  it('enforces group membership access control', () => {
    const group = { members: ['u1', 'u2'] };
    assert.equal(canAccessGroup({ _id: 'u1', role: 'engineer' }, group), true);
    assert.equal(canAccessGroup({ _id: 'u3', role: 'engineer' }, group), false);
    assert.equal(canAccessGroup({ _id: 'u3', role: 'manager' }, group), true);
    assert.equal(canAccessGroup({ _id: 'u3', role: 'admin' }, group), true);
  });

  it('sanitizes valid internal upload URLs and rejects spoofing', () => {
    const ok = sanitizeFilePayload({
      url: '/api/files/550e8400-e29b-41d4-a716-446655440000.png',
      name: 'pic.png',
      mimeType: 'image/png',
      size: 1024,
    });
    assert.equal(ok.url, '/api/files/550e8400-e29b-41d4-a716-446655440000.png');
    assert.equal(sanitizeFilePayload({ url: 'javascript:alert(1)' }), null);
    assert.equal(sanitizeFilePayload({ url: 'https://evil.example/a.png' }), null);
    assert.equal(sanitizeFilePayload({ url: '/api/files/../../etc/passwd' }), null);
    assert.equal(sanitizeFilePayload(undefined), undefined);
  });
});

describe('utils/files', () => {
  it('blocks path traversal in upload paths', () => {
    assert.equal(extractFilenameFromUrl('/api/files/../../secret.env'), null);
    assert.equal(resolveUploadPath('../../secret.env'), null);
    assert.equal(extractFilenameFromUrl('/api/files/abc-123.pdf'), 'abc-123.pdf');
    assert.equal(extractFilenameFromUrl('/uploads/legacy-123.png'), 'legacy-123.png');
  });
});

describe('utils/fileMagic', () => {
  it('accepts genuine PNG magic bytes and rejects disguised HTML', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erm-magic-'));
    const goodPng = path.join(dir, 'good.png');
    const badPng = path.join(dir, 'bad.png');
    const htmlTxt = path.join(dir, 'xss.txt');

    fs.writeFileSync(goodPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
    fs.writeFileSync(badPng, Buffer.from('<html><script>alert(1)</script></html>'));
    fs.writeFileSync(htmlTxt, Buffer.from('<!doctype html><html><body>hi</body></html>'));

    try {
      assert.equal(verifyFileSignature(goodPng, 'image/png'), true);
      assert.equal(verifyFileSignature(badPng, 'image/png'), false);
      assert.equal(verifyFileSignature(htmlTxt, 'text/plain'), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
