const mongoose = require('mongoose');
const Counter = require('./Counter');

const commentSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true },
    authorRole: { type: String, default: 'engineer' },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

const subtaskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    done: { type: Boolean, default: false },
  },
  { _id: true }
);

const historySchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, required: true },
    field: { type: String, required: true },
    from: { type: String, default: '' },
    to: { type: String, default: '' },
    summary: { type: String, default: '' },
  },
  { timestamps: true, _id: true }
);

const taskSchema = new mongoose.Schema(
  {
    ticketNumber: { type: String, unique: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    issueType: {
      type: String,
      enum: ['Task', 'Bug', 'Story', 'Feature', 'Chore'],
      default: 'Task',
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Engineer', default: null },
    status: {
      type: String,
      enum: ['Todo', 'In Progress', 'In Review', 'Done', 'Blocked'],
      default: 'Todo',
    },
    priority: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Medium',
    },
    estimatedLoad: { type: Number, default: 10, min: 1, max: 100 },
    storyPoints: { type: Number, default: null, min: 0, max: 100 },
    labels: [{ type: String, trim: true }],
    requiredSkills: [{ type: String, trim: true }],
    dueDate: { type: Date },
    completedAt: { type: Date, default: null },
    order: { type: Number, default: 0 },
    subtasks: [subtaskSchema],
    comments: [commentSchema],
    history: [historySchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

taskSchema.index({ assignedTo: 1, status: 1 });
taskSchema.index({ priority: 1, status: 1 });
taskSchema.index({ labels: 1 });
taskSchema.index({ dueDate: 1 });
taskSchema.index({ status: 1, order: 1 });
taskSchema.index({ createdAt: -1 });

taskSchema.pre('save', async function (next) {
  try {
    if (this.isNew && !this.ticketNumber) {
      let seq = await Counter.nextSeq('task_ticket');
      // Guard against counters initialized after tasks already exist
      const existing = await mongoose.model('Task').exists({
        ticketNumber: `ERM-${String(seq).padStart(4, '0')}`,
      });
      if (existing) {
        const latest = await mongoose
          .model('Task')
          .findOne({ ticketNumber: /^ERM-\d+$/ })
          .sort({ ticketNumber: -1 })
          .select('ticketNumber')
          .lean();
        const maxNum = latest ? parseInt(latest.ticketNumber.replace('ERM-', ''), 10) || 0 : 0;
        if (maxNum >= seq) {
          await Counter.findByIdAndUpdate('task_ticket', { $set: { seq: maxNum + 1 } }, { upsert: true });
          seq = maxNum + 1;
        }
      }
      this.ticketNumber = `ERM-${String(seq).padStart(4, '0')}`;
    }
    if (this.isModified('status')) {
      this.completedAt = this.status === 'Done' ? (this.completedAt || new Date()) : null;
    }
    next();
  } catch (err) {
    next(err);
  }
});

module.exports = mongoose.model('Task', taskSchema);
