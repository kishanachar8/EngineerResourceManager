const mongoose = require('mongoose');

const payrollRunSchema = new mongoose.Schema(
  {
    engineer: { type: mongoose.Schema.Types.ObjectId, ref: 'Engineer', required: true },
    period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, // YYYY-MM
    currency: {
      type: String,
      enum: ['USD', 'EUR', 'GBP', 'INR'],
      default: 'USD',
    },
    // Attendance & leave breakdown
    workingDays: { type: Number, required: true, min: 1 },
    presentDays: { type: Number, default: 0, min: 0 },
    wfhDays: { type: Number, default: 0, min: 0 },
    halfDays: { type: Number, default: 0, min: 0 },
    paidLeaveDays: { type: Number, default: 0, min: 0 },
    unpaidLeaveDays: { type: Number, default: 0, min: 0 },
    absentDays: { type: Number, default: 0, min: 0 },
    totalHoursWorked: { type: Number, default: 0, min: 0 },
    // Earnings
    baseSalary: { type: Number, required: true, min: 0 },
    dailyRate: { type: Number, required: true, min: 0 },
    allowances: { type: Number, default: 0, min: 0 },
    bonus: { type: Number, default: 0, min: 0 },
    overtimeHours: { type: Number, default: 0, min: 0 },
    overtimeRate: { type: Number, default: 0, min: 0 },
    overtimePay: { type: Number, default: 0, min: 0 },
    grossPay: { type: Number, required: true, min: 0 },
    // Deductions
    leaveDeduction: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 60 },
    taxAmount: { type: Number, default: 0, min: 0 },
    otherDeductions: { type: Number, default: 0, min: 0 },
    netPay: { type: Number, required: true, min: 0 },
    // Lifecycle
    status: {
      type: String,
      enum: ['Draft', 'Approved', 'Paid'],
      default: 'Draft',
    },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    paidAt: { type: Date, default: null },
    // Generated salary slip metadata
    slipNumber: { type: String, default: undefined },
    slipGeneratedAt: { type: Date, default: null },
    slipGeneratedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

payrollRunSchema.index({ engineer: 1, period: 1 }, { unique: true });
payrollRunSchema.index({ period: -1, status: 1 });
payrollRunSchema.index({ slipNumber: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('PayrollRun', payrollRunSchema);
