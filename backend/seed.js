const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const User = require('./models/User');
const Engineer = require('./models/Engineer');
const Task = require('./models/Task');
const Group = require('./models/Group');
const Message = require('./models/Message');
const Attendance = require('./models/Attendance');
const LeaveRequest = require('./models/LeaveRequest');
const Notification = require('./models/Notification');
const ActivityLog = require('./models/ActivityLog');
const Counter = require('./models/Counter');

const MONGO_URI = process.env.SEED_MONGO_URI || process.env.MONGO_URI;
const RESET = process.argv.includes('--reset');

function startOfDayUTC(date = new Date()) {
  const dt = new Date(date);
  dt.setUTCHours(0, 0, 0, 0);
  return dt;
}

function daysFromToday(offset) {
  const dt = startOfDayUTC();
  dt.setUTCDate(dt.getUTCDate() + offset);
  return dt;
}

function recentWeekdays(count) {
  const dates = [];
  let offset = 0;
  while (dates.length < count) {
    const d = daysFromToday(-offset);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(d);
    }
    offset++;
  }
  return dates.reverse();
}

function countWeekdays(start, end, type) {
  if (type === 'Half Day') return 0.5;
  let count = 0;
  const cur = new Date(startOfDayUTC(start));
  const last = startOfDayUTC(end);
  while (cur <= last) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return Math.max(count, 1);
}

const DEFAULT_PASSWORDS = {
  admin: process.env.SEED_ADMIN_PASSWORD || 'admin123',
  manager: process.env.SEED_MANAGER_PASSWORD || 'manager123',
  engineer: process.env.SEED_ENGINEER_PASSWORD || 'engineer123',
};

const USERS_DATA = [
  { name: 'Admin', email: 'admin@admin.com', role: 'admin', password: DEFAULT_PASSWORDS.admin },
  { name: 'Priya Menon', email: 'manager@erm.com', role: 'manager', password: DEFAULT_PASSWORDS.manager },
  { name: 'Elena Torres', email: 'elena.manager@erm.com', role: 'manager', password: DEFAULT_PASSWORDS.manager },
  { name: 'Aarav Sharma', email: 'aarav.sharma@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
  { name: 'Maya Patel', email: 'maya.patel@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
  { name: 'Rohan Verma', email: 'rohan.verma@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
  { name: 'Sofia Chen', email: 'sofia.chen@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
  { name: 'Liam Brooks', email: 'liam.brooks@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
  { name: 'Nina Kapoor', email: 'nina.kapoor@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
  { name: 'Dev Nair', email: 'dev.nair@erm.com', role: 'engineer', password: DEFAULT_PASSWORDS.engineer },
];

const ENGINEERS_DATA = [
  {
    name: 'Aarav Sharma',
    email: 'aarav.sharma@erm.com',
    role: 'Full-stack',
    skills: ['React', 'Node.js', 'Express', 'MongoDB', 'TypeScript'],
    experience: 5,
    status: 'Allocated',
    project: 'ERM Platform v2',
  },
  {
    name: 'Maya Patel',
    email: 'maya.patel@erm.com',
    role: 'Frontend',
    skills: ['React', 'Vite', 'CSS', 'Accessibility', 'Chart.js'],
    experience: 4,
    status: 'Allocated',
    project: 'Analytics Portal',
  },
  {
    name: 'Rohan Verma',
    email: 'rohan.verma@erm.com',
    role: 'Backend',
    skills: ['Node.js', 'MongoDB', 'Redis', 'Socket.IO', 'REST APIs'],
    experience: 6,
    status: 'Allocated',
    project: 'ERM Platform v2',
  },
  {
    name: 'Sofia Chen',
    email: 'sofia.chen@erm.com',
    role: 'DevOps',
    skills: ['Docker', 'Kubernetes', 'AWS', 'CI/CD', 'Terraform'],
    experience: 5,
    status: 'Available',
    project: 'Cloud Infra',
  },
  {
    name: 'Liam Brooks',
    email: 'liam.brooks@erm.com',
    role: 'QA',
    skills: ['Playwright', 'Jest', 'API Testing', 'Load Testing'],
    experience: 3,
    status: 'On Leave',
    project: 'Analytics Portal',
  },
  {
    name: 'Nina Kapoor',
    email: 'nina.kapoor@erm.com',
    role: 'Mobile',
    skills: ['React Native', 'TypeScript', 'iOS', 'Android'],
    experience: 4,
    status: 'Available',
    project: 'ERM Mobile Companion',
  },
  {
    name: 'Dev Nair',
    email: 'dev.nair@erm.com',
    role: 'Data',
    skills: ['Python', 'SQL', 'MongoDB Aggregation', 'ETL', 'BI'],
    experience: 4,
    status: 'Allocated',
    project: 'Analytics Portal',
  },
];

async function run() {
  if (!MONGO_URI) {
    console.error('Error: MONGO_URI (or SEED_MONGO_URI) is not set.');
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI);
  const dbName = mongoose.connection.name;
  console.log(`Connected to MongoDB database: "${dbName}"`);

  if (dbName === 'test') {
    console.warn(
      'Warning: MONGO_URI has no database name and resolved to "test". ' +
        'Set a dedicated DB name (e.g. mongodb://localhost:27017/engineer-resource-manager) or pass SEED_MONGO_URI.'
    );
  }

  if (RESET) {
    console.log('Reset flag detected — clearing ERM collections...');
    await Promise.all([
      Message.deleteMany({}),
      Group.deleteMany({}),
      Notification.deleteMany({}),
      ActivityLog.deleteMany({}),
      LeaveRequest.deleteMany({}),
      Attendance.deleteMany({}),
      Task.deleteMany({}),
      Engineer.deleteMany({}),
      User.deleteMany({ email: { $in: USERS_DATA.map((u) => u.email) } }),
      Counter.deleteOne({ _id: 'task_ticket' }),
    ]);
    console.log('Cleared existing ERM seed data.');
  }

  // ── 1. Users ───────────────────────────────────────────────────
  const usersByEmail = new Map();
  let usersCreated = 0;
  for (const data of USERS_DATA) {
    const email = data.email.toLowerCase();
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({ ...data, email });
      usersCreated++;
    }
    usersByEmail.set(email, user);
  }
  console.log(`Users: ${usersCreated} created, ${USERS_DATA.length - usersCreated} already existed.`);

  const manager = usersByEmail.get('manager@erm.com');
  const elena = usersByEmail.get('elena.manager@erm.com');
  const admin = usersByEmail.get('admin@admin.com');

  // ── 2. Engineers ───────────────────────────────────────────────
  const engineersByEmail = new Map();
  let engineersCreated = 0;
  for (const data of ENGINEERS_DATA) {
    const email = data.email.toLowerCase();
    let engineer = await Engineer.findOne({ email });
    if (!engineer) {
      engineer = await Engineer.create({ ...data, email });
      engineersCreated++;
    }
    engineersByEmail.set(email, engineer);
  }
  console.log(`Engineers: ${engineersCreated} created, ${ENGINEERS_DATA.length - engineersCreated} already existed.`);

  const aaravEng = engineersByEmail.get('aarav.sharma@erm.com');
  const mayaEng = engineersByEmail.get('maya.patel@erm.com');
  const rohanEng = engineersByEmail.get('rohan.verma@erm.com');
  const sofiaEng = engineersByEmail.get('sofia.chen@erm.com');
  const liamEng = engineersByEmail.get('liam.brooks@erm.com');
  const ninaEng = engineersByEmail.get('nina.kapoor@erm.com');
  const devEng = engineersByEmail.get('dev.nair@erm.com');

  const aaravUser = usersByEmail.get('aarav.sharma@erm.com');
  const mayaUser = usersByEmail.get('maya.patel@erm.com');
  const rohanUser = usersByEmail.get('rohan.verma@erm.com');
  const sofiaUser = usersByEmail.get('sofia.chen@erm.com');
  const liamUser = usersByEmail.get('liam.brooks@erm.com');
  const ninaUser = usersByEmail.get('nina.kapoor@erm.com');
  const devUser = usersByEmail.get('dev.nair@erm.com');

  // ── 3. Tasks ───────────────────────────────────────────────────
  const tasksData = [
    {
      ticketNumber: 'ERM-0001',
      title: 'Implement role-based Kanban drag-and-drop guards',
      description: 'Restrict task reassignment to managers/admins while allowing engineers to move their own tickets.',
      assignedTo: aaravEng._id,
      status: 'In Progress',
      priority: 'High',
      estimatedLoad: 35,
      requiredSkills: ['React', 'TypeScript'],
      dueDate: daysFromToday(3),
      createdBy: manager._id,
      subtasks: [
        { title: 'Add permission helper in TaskKanban', done: true },
        { title: 'Show inline toast on blocked drop', done: false },
        { title: 'Verify with engineer account', done: false },
      ],
      comments: [
        {
          author: manager._id,
          authorName: manager.name,
          authorRole: manager.role,
          text: 'Please make sure engineers can still move tickets between Todo, In Progress, and In Review.',
        },
        {
          author: aaravUser._id,
          authorName: aaravUser.name,
          authorRole: aaravUser.role,
          text: 'On it — guard helper is done, wiring up the toast feedback today.',
        },
      ],
    },
    {
      ticketNumber: 'ERM-0002',
      title: 'Build utilization heatmap chart in Overview tab',
      description: 'Display weekly engineer capacity vs. estimated load with color-coded thresholds.',
      assignedTo: mayaEng._id,
      status: 'In Review',
      priority: 'High',
      estimatedLoad: 40,
      requiredSkills: ['React', 'Chart.js', 'CSS'],
      dueDate: daysFromToday(1),
      createdBy: manager._id,
      subtasks: [
        { title: 'Create responsive chart container', done: true },
        { title: 'Add dark-mode palette support', done: true },
        { title: 'Accessibility contrast check', done: false },
      ],
      comments: [
        {
          author: mayaUser._id,
          authorName: mayaUser.name,
          authorRole: mayaUser.role,
          text: 'Ready for design review. Dark mode colors are tested.',
        },
      ],
    },
    {
      ticketNumber: 'ERM-0003',
      title: 'Add Redis caching for analytics summary endpoint',
      description: 'Cache heavy aggregation responses for 60s and invalidate on task/attendance updates.',
      assignedTo: rohanEng._id,
      status: 'Todo',
      priority: 'Medium',
      estimatedLoad: 30,
      requiredSkills: ['Node.js', 'Redis', 'MongoDB'],
      dueDate: daysFromToday(7),
      createdBy: manager._id,
      subtasks: [
        { title: 'Wire cache middleware with graceful fallback', done: false },
        { title: 'Add invalidation hooks in tasks route', done: false },
      ],
      comments: [],
    },
    {
      ticketNumber: 'ERM-0004',
      title: 'Harden Socket.IO reconnect and typing indicator cleanup',
      description: 'Ensure stale typing indicators clear on disconnect and reconnect restores room membership.',
      assignedTo: rohanEng._id,
      status: 'Done',
      priority: 'High',
      estimatedLoad: 25,
      requiredSkills: ['Socket.IO', 'Node.js'],
      dueDate: daysFromToday(-2),
      completedAt: daysFromToday(-2),
      createdBy: elena._id,
      subtasks: [
        { title: 'Rejoin group rooms after reconnect', done: true },
        { title: 'Clear typing state on disconnect', done: true },
      ],
      comments: [
        {
          author: rohanUser._id,
          authorName: rohanUser.name,
          authorRole: rohanUser.role,
          text: 'Deployed and verified across two browser sessions.',
        },
      ],
    },
    {
      ticketNumber: 'ERM-0005',
      title: 'Dockerize backend & frontend with docker-compose',
      description: 'Provide reproducible local stack with Node API, Vite build served via Nginx, and MongoDB.',
      assignedTo: sofiaEng._id,
      status: 'In Progress',
      priority: 'Medium',
      estimatedLoad: 35,
      requiredSkills: ['Docker', 'CI/CD'],
      dueDate: daysFromToday(5),
      createdBy: manager._id,
      subtasks: [
        { title: 'Write backend Dockerfile', done: true },
        { title: 'Add healthcheck to compose file', done: false },
      ],
      comments: [],
    },
    {
      ticketNumber: 'ERM-0006',
      title: 'Automate regression suite for leave approval workflow',
      description: 'Cover request creation, manager approval, attendance sync, and cancellation edge cases.',
      assignedTo: liamEng._id,
      status: 'Blocked',
      priority: 'Medium',
      estimatedLoad: 20,
      requiredSkills: ['Playwright', 'API Testing'],
      dueDate: daysFromToday(4),
      createdBy: elena._id,
      subtasks: [
        { title: 'Draft E2E test fixtures', done: true },
        { title: 'Wait for staging seed script', done: false },
      ],
      comments: [
        {
          author: liamUser._id,
          authorName: liamUser.name,
          authorRole: liamUser.role,
          text: 'Blocked until the staging seed script is merged.',
        },
      ],
    },
    {
      ticketNumber: 'ERM-0007',
      title: 'Design offline check-in flow for mobile companion',
      description: 'Queue attendance check-ins locally when offline and sync once connectivity returns.',
      assignedTo: ninaEng._id,
      status: 'Todo',
      priority: 'Low',
      estimatedLoad: 25,
      requiredSkills: ['React Native', 'TypeScript'],
      dueDate: daysFromToday(10),
      createdBy: manager._id,
      subtasks: [],
      comments: [],
    },
    {
      ticketNumber: 'ERM-0008',
      title: 'Build monthly attendance & leave CSV export pipeline',
      description: 'Aggregate attendance records and approved leaves per engineer for payroll reporting.',
      assignedTo: devEng._id,
      status: 'In Progress',
      priority: 'Critical',
      estimatedLoad: 45,
      requiredSkills: ['MongoDB Aggregation', 'SQL', 'ETL'],
      dueDate: daysFromToday(2),
      createdBy: manager._id,
      subtasks: [
        { title: 'Validate UTC date range boundaries', done: true },
        { title: 'Add half-day calculation tests', done: false },
      ],
      comments: [
        {
          author: manager._id,
          authorName: manager.name,
          authorRole: manager.role,
          text: 'Finance needs this by end of week — highest priority.',
        },
      ],
    },
    {
      ticketNumber: 'ERM-0009',
      title: 'Add keyboard shortcut hints to Command Palette',
      description: 'Show quick jump shortcuts for Tasks, Engineers, Leaves, and Chat tabs.',
      assignedTo: mayaEng._id,
      status: 'Done',
      priority: 'Low',
      estimatedLoad: 15,
      requiredSkills: ['React', 'Accessibility'],
      dueDate: daysFromToday(-4),
      completedAt: daysFromToday(-3),
      createdBy: elena._id,
      subtasks: [{ title: 'Update CommandPalette list items', done: true }],
      comments: [],
    },
    {
      ticketNumber: 'ERM-0010',
      title: 'Configure JWT secret validation on server startup',
      description: 'Fail fast with a clear error message if JWT_SECRET or MONGO_URI is missing.',
      assignedTo: aaravEng._id,
      status: 'Todo',
      priority: 'High',
      estimatedLoad: 15,
      requiredSkills: ['Node.js', 'Express'],
      dueDate: daysFromToday(2),
      createdBy: admin._id,
      subtasks: [],
      comments: [],
    },
  ];

  let tasksCreated = 0;
  for (const data of tasksData) {
    const exists = await Task.exists({ ticketNumber: data.ticketNumber });
    if (!exists) {
      await new Task(data).save();
      tasksCreated++;
    }
  }
  await Counter.findByIdAndUpdate(
    'task_ticket',
    { $max: { seq: tasksData.length } },
    { upsert: true }
  );
  console.log(`Tasks: ${tasksCreated} created, ${tasksData.length - tasksCreated} already existed.`);

  // ── 4. Groups ──────────────────────────────────────────────────
  const allUserIds = [...usersByEmail.values()].map((u) => u._id);
  const groupsData = [
    {
      name: 'general',
      description: 'Company-wide engineering updates and announcements.',
      type: 'channel',
      projectName: '',
      createdBy: manager._id,
      members: allUserIds,
    },
    {
      name: 'ERM Platform v2',
      description: 'Core platform features, API changes, and release coordination.',
      type: 'project',
      projectName: 'ERM Platform v2',
      createdBy: manager._id,
      members: [manager._id, elena._id, aaravUser._id, rohanUser._id, sofiaUser._id],
    },
    {
      name: 'Analytics Portal',
      description: 'Dashboards, utilization heatmaps, and CSV reporting pipelines.',
      type: 'project',
      projectName: 'Analytics Portal',
      createdBy: elena._id,
      members: [manager._id, elena._id, mayaUser._id, liamUser._id, devUser._id],
    },
  ];

  const groupsByName = new Map();
  let groupsCreated = 0;
  for (const data of groupsData) {
    let group = await Group.findOne({ name: data.name });
    if (!group) {
      group = await Group.create(data);
      groupsCreated++;
    }
    groupsByName.set(data.name, group);
  }
  console.log(`Groups: ${groupsCreated} created, ${groupsData.length - groupsCreated} already existed.`);

  // ── 5. Messages (only seed when empty or on fresh reset) ───────
  let messagesCreated = 0;
  const existingMsgCount = await Message.countDocuments();
  if (existingMsgCount === 0) {
    const generalGroup = groupsByName.get('general');
    const platformGroup = groupsByName.get('ERM Platform v2');
    const analyticsGroup = groupsByName.get('Analytics Portal');

    const msgs = await Message.insertMany([
      {
        groupId: generalGroup._id,
        fromUser: manager._id,
        text: 'Welcome to Engineer Resource Manager! Please check in daily from the Attendance tab.',
        reactions: [
          { emoji: '👍', user: aaravUser._id },
          { emoji: '👍', user: mayaUser._id },
        ],
      },
      {
        groupId: platformGroup._id,
        fromUser: aaravUser._id,
        text: 'Working on ERM-0001 Kanban drag-and-drop guards today. Will share a preview shortly.',
      },
      {
        groupId: platformGroup._id,
        fromUser: rohanUser._id,
        text: 'ERM-0004 Socket.IO cleanup is merged. Let me know if anyone sees stale typing states.',
      },
      {
        groupId: analyticsGroup._id,
        fromUser: mayaUser._id,
        text: 'Heatmap chart (ERM-0002) is in review — check dark mode colors when you have a minute.',
      },
      {
        groupId: analyticsGroup._id,
        fromUser: devUser._id,
        text: 'Monthly attendance CSV aggregation (ERM-0008) is nearly done; validating UTC edges now.',
      },
      {
        toUser: aaravUser._id,
        fromUser: manager._id,
        text: 'Hey Aarav, can you prioritize ERM-0010 right after ERM-0001 wraps up?',
        status: 'read',
        readAt: new Date(),
      },
      {
        toUser: manager._id,
        fromUser: aaravUser._id,
        text: 'Sure thing! I will pick it up tomorrow morning.',
        status: 'delivered',
      },
    ]);
    messagesCreated = msgs.length;
  }
  console.log(`Messages: ${messagesCreated} created${existingMsgCount > 0 ? ' (skipped — messages already exist)' : ''}.`);

  // ── 6. Attendance (last 5 weekdays including today if weekday) ─
  const weekdays = recentWeekdays(5);
  const allEngineers = [aaravEng, mayaEng, rohanEng, sofiaEng, liamEng, ninaEng, devEng];
  let attendanceCreated = 0;

  for (let dIdx = 0; dIdx < weekdays.length; dIdx++) {
    const date = weekdays[dIdx];
    for (let eIdx = 0; eIdx < allEngineers.length; eIdx++) {
      const eng = allEngineers[eIdx];
      let status = 'Present';
      let note = '';

      if (eng.email === 'liam.brooks@erm.com' && dIdx >= weekdays.length - 2) {
        status = 'On Vacation';
        note = 'Approved family vacation';
      } else if (eng.email === 'maya.patel@erm.com' && dIdx === weekdays.length - 1) {
        status = 'WFH';
        note = 'Working from home today';
      } else if (eng.email === 'rohan.verma@erm.com' && dIdx === 1) {
        status = 'WFH';
        note = 'Focus day';
      } else if (eng.email === 'dev.nair@erm.com' && dIdx === 2) {
        status = 'Half Day';
        note = 'Morning appointment';
      }

      const checkInTime = ['On Vacation', 'Sick Leave', 'OOO'].includes(status)
        ? undefined
        : new Date(date.getTime() + 9 * 3600 * 1000 + eIdx * 5 * 60 * 1000);
      const checkOutTime =
        !checkInTime || dIdx === weekdays.length - 1
          ? undefined
          : new Date(date.getTime() + (status === 'Half Day' ? 13 : 17.5) * 3600 * 1000);

      const res = await Attendance.updateOne(
        { engineer: eng._id, date },
        {
          $setOnInsert: {
            engineer: eng._id,
            date,
            status,
            checkInTime,
            checkOutTime,
            note,
          },
        },
        { upsert: true }
      );
      if (res.upsertedCount > 0) attendanceCreated++;
    }
  }
  console.log(`Attendance: ${attendanceCreated} created.`);

  // ── 7. Leave Requests ──────────────────────────────────────────
  const leaveSeeds = [
    {
      engineer: liamEng._id,
      requestedBy: liamUser._id,
      type: 'Vacation',
      startDate: daysFromToday(-1),
      endDate: daysFromToday(2),
      reason: 'Scheduled family trip.',
      status: 'Approved',
      reviewedBy: manager._id,
      reviewedAt: daysFromToday(-5),
      reviewNote: 'Approved — enjoy your trip!',
    },
    {
      engineer: ninaEng._id,
      requestedBy: ninaUser._id,
      type: 'Sick Leave',
      startDate: daysFromToday(4),
      endDate: daysFromToday(4),
      reason: 'Dental procedure and recovery.',
      status: 'Pending',
    },
    {
      engineer: sofiaEng._id,
      requestedBy: sofiaUser._id,
      type: 'WFH',
      startDate: daysFromToday(3),
      endDate: daysFromToday(4),
      reason: 'Home fiber installation.',
      status: 'Pending',
    },
    {
      engineer: devEng._id,
      requestedBy: devUser._id,
      type: 'Half Day',
      startDate: daysFromToday(-3),
      endDate: daysFromToday(-3),
      reason: 'Morning medical checkup.',
      status: 'Rejected',
      reviewedBy: elena._id,
      reviewedAt: daysFromToday(-4),
      reviewNote: 'Conflicts with payroll report dry-run; rescheduled to afternoon.',
    },
  ];

  let leavesCreated = 0;
  for (const data of leaveSeeds) {
    const exists = await LeaveRequest.exists({
      engineer: data.engineer,
      type: data.type,
      startDate: data.startDate,
    });
    if (!exists) {
      await LeaveRequest.create({
        ...data,
        days: countWeekdays(data.startDate, data.endDate, data.type),
      });
      leavesCreated++;
    }
  }
  console.log(`LeaveRequests: ${leavesCreated} created, ${leaveSeeds.length - leavesCreated} already existed.`);

  // ── 8. Notifications (seed when empty) ─────────────────────────
  let notificationsCreated = 0;
  const existingNotifCount = await Notification.countDocuments();
  if (existingNotifCount === 0) {
    const notifs = await Notification.insertMany([
      {
        user: manager._id,
        type: 'leave_requested',
        title: 'New leave request',
        message: 'Nina Kapoor requested 1 day of Sick Leave.',
        linkTab: 'leaves',
        read: false,
      },
      {
        user: manager._id,
        type: 'leave_requested',
        title: 'New WFH request',
        message: 'Sofia Chen requested 2 days of WFH.',
        linkTab: 'leaves',
        read: false,
      },
      {
        user: aaravUser._id,
        type: 'task_assigned',
        title: 'Task assigned',
        message: 'You were assigned ERM-0010: Configure JWT secret validation on server startup.',
        linkTab: 'tasks',
        read: false,
      },
      {
        user: liamUser._id,
        type: 'leave_reviewed',
        title: 'Leave request approved',
        message: 'Your Vacation request was approved by Priya Menon.',
        linkTab: 'leaves',
        read: true,
      },
    ]);
    notificationsCreated = notifs.length;
  }
  console.log(`Notifications: ${notificationsCreated} created${existingNotifCount > 0 ? ' (skipped — already exist)' : ''}.`);

  // ── 9. Activity Log (seed when empty) ──────────────────────────
  let logsCreated = 0;
  const existingLogCount = await ActivityLog.countDocuments();
  if (existingLogCount === 0) {
    const logs = await ActivityLog.insertMany([
      {
        actor: admin._id,
        actorName: admin.name,
        actorRole: admin.role,
        action: 'user.created',
        entityType: 'user',
        entityId: manager._id.toString(),
        summary: 'Admin created manager account for Priya Menon',
      },
      {
        actor: manager._id,
        actorName: manager.name,
        actorRole: manager.role,
        action: 'task.created',
        entityType: 'task',
        entityId: 'ERM-0001',
        summary: 'Priya Menon created ERM-0001 and assigned it to Aarav Sharma',
      },
      {
        actor: manager._id,
        actorName: manager.name,
        actorRole: manager.role,
        action: 'leave.approved',
        entityType: 'leave',
        summary: 'Priya Menon approved Vacation request for Liam Brooks',
      },
      {
        actor: rohanUser._id,
        actorName: rohanUser.name,
        actorRole: rohanUser.role,
        action: 'task.updated',
        entityType: 'task',
        entityId: 'ERM-0004',
        summary: 'Rohan Verma moved ERM-0004 to Done',
      },
      {
        actor: mayaUser._id,
        actorName: mayaUser.name,
        actorRole: mayaUser.role,
        action: 'attendance.checkin',
        entityType: 'attendance',
        summary: 'Maya Patel checked in as WFH',
      },
    ]);
    logsCreated = logs.length;
  }
  console.log(`ActivityLogs: ${logsCreated} created${existingLogCount > 0 ? ' (skipped — already exist)' : ''}.`);

  // ── Summary ────────────────────────────────────────────────────
  console.log('\nSeed complete! Demo login credentials:');
  console.log('  Admin:    admin@admin.com        / ' + DEFAULT_PASSWORDS.admin);
  console.log('  Manager:  manager@erm.com        / ' + DEFAULT_PASSWORDS.manager);
  console.log('  Manager:  elena.manager@erm.com  / ' + DEFAULT_PASSWORDS.manager);
  console.log('  Engineer: aarav.sharma@erm.com   / ' + DEFAULT_PASSWORDS.engineer);
  console.log('  Engineer: maya.patel@erm.com     / ' + DEFAULT_PASSWORDS.engineer);
  console.log('  Engineer: rohan.verma@erm.com    / ' + DEFAULT_PASSWORDS.engineer);
  console.log('  Engineer: sofia.chen@erm.com     / ' + DEFAULT_PASSWORDS.engineer);
  console.log('  Engineer: liam.brooks@erm.com    / ' + DEFAULT_PASSWORDS.engineer);
  console.log('  Engineer: nina.kapoor@erm.com    / ' + DEFAULT_PASSWORDS.engineer);
  console.log('  Engineer: dev.nair@erm.com       / ' + DEFAULT_PASSWORDS.engineer);

  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('Seed failed:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore disconnect error
  }
  process.exit(1);
});
