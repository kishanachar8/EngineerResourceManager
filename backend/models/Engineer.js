const mongoose = require('mongoose');

const engineerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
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

engineerSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } });
engineerSchema.index({ status: 1, role: 1 });
engineerSchema.index({ skills: 1 });

module.exports = mongoose.model('Engineer', engineerSchema);
