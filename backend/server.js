const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const { validateEnv, getAllowedOrigins } = require('./config/env');
const { setupSockets } = require('./socket');
const { errorHandler } = require('./middleware/errorHandler');
const { syncEngineerLeaveStatuses } = require('./utils/leaveSync');
const User = require('./models/User');

validateEnv();

const allowedOrigins = getAllowedOrigins();
const corsOptions = {
  origin: (origin, cb) => {
    // Allow same-origin / non-browser requests (no Origin header)
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
};

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: corsOptions });
app.set('io', io);

// Security headers & body limits
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors(corsOptions));
app.use(express.json({ limit: '256kb' }));

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests, please slow down.' },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Try again later.' },
});
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many file uploads. Try again later.' },
});

app.use('/api', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/bootstrap', authLimiter);
app.use('/api/upload', uploadLimiter);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
});

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/engineers', require('./routes/engineers'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/groups', require('./routes/groups'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/files', require('./routes/files'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/leaves', require('./routes/leaves'));
app.use('/api/payroll', require('./routes/payroll'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/activity', require('./routes/activity'));
app.use('/api/search', require('./routes/search'));

// Global error handler
app.use(errorHandler);

// Socket.IO
setupSockets(io);

// Connect DB & start server
mongoose
  .connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('MongoDB connected');

    if (process.env.SEED_DEFAULT_ADMIN === 'true') {
      const count = await User.countDocuments();
      if (count === 0) {
        const email = process.env.DEFAULT_ADMIN_EMAIL;
        const password = process.env.DEFAULT_ADMIN_PASSWORD;
        if (!email || !password || password.length < 8) {
          console.warn('SEED_DEFAULT_ADMIN=true skipped: set DEFAULT_ADMIN_EMAIL and DEFAULT_ADMIN_PASSWORD (min 8 chars).');
        } else {
          await User.create({ name: 'Admin', email, password, role: 'admin' });
          console.log(`Default admin created → ${email}`);
        }
      }
    }

    // Sync engineer leave statuses on startup and every 6 hours
    await syncEngineerLeaveStatuses();
    const syncTimer = setInterval(syncEngineerLeaveStatuses, 6 * 60 * 60 * 1000);
    syncTimer.unref?.();

    const PORT = process.env.PORT || 5000;
    server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    process.exit(1);
  });
