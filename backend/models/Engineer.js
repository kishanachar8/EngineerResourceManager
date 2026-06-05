const mongoose = require('mongoose');

const engineerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, unique: true },
    role: {
      type: String,
      required: true,
      enum: ['Frontend', 'Backend', 'Full-stack', 'DevOps', 'QA', 'Mobile', 'Data'],
    },
    skills: [{ type: String, trim: true }],
    experience: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['Available', 'Allocated', 'On Leave'],
      default: 'Available',
    },
    project: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Engineer', engineerSchema);
