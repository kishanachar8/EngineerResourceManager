const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema(
  {
    ticketNumber: { type: String, unique: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Engineer', required: true },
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
    estimatedLoad: { type: Number, required: true, min: 1, max: 100 },
    dueDate: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

taskSchema.pre('save', async function (next) {
  if (this.isNew && !this.ticketNumber) {
    const count = await mongoose.model('Task').countDocuments();
    this.ticketNumber = `ERM-${String(count + 1).padStart(4, '0')}`;
  }
  next();
});

module.exports = mongoose.model('Task', taskSchema);
