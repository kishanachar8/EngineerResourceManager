function validateEnv() {
  const missing = [];
  if (!process.env.MONGO_URI?.trim()) missing.push('MONGO_URI');
  if (!process.env.JWT_SECRET?.trim()) missing.push('JWT_SECRET');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && process.env.JWT_SECRET.trim().length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }
  if (!isProd && process.env.JWT_SECRET.trim().length < 16) {
    console.warn('Warning: JWT_SECRET is shorter than 16 characters. Use a strong random secret.');
  }
}

function getAllowedOrigins() {
  const raw = process.env.CORS_ORIGIN || process.env.CLIENT_URL || 'http://localhost:5173';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

module.exports = { validateEnv, getAllowedOrigins };
