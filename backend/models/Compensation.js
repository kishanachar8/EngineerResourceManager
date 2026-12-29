const mongoose = require('mongoose');

const compensationSchema = new mongoose.Schema(
  {
    engineer: { type: mongoose.Schema.Types.ObjectId, ref: 'Engineer', required: true, unique: true },
    baseSalary: { type: Number, required: true, min: 0 }, // monthly base salary
    currency: {
      type: String,
      enum: ['USD', 'EUR', 'GBP', 'INR'],
      default: 'USD',
    },
    payFrequency: {
      type: String,
      enum: ['Monthly', 'Biweekly'],
      default: 'Monthly',
    },
    employmentType: {
      type: String,
      enum: ['Full-time', 'Part-time', 'Contractor'],
      default: 'Full-time',
    },
    allowances: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 15, min: 0, max: 60 }, // percentage
    paidLeaveQuota: { type: Number, default: 20, min: 0, max: 60 },
    bankLast4: { type: String, trim: true, maxlength: 4, default: '' },
    effectiveFrom: { type: Date, default: Date.now },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Compensation', compensationSchema);
