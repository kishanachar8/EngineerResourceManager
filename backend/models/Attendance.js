const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema(
  {
    engineer: { type: mongoose.Schema.Types.ObjectId, ref: 'Engineer', required: true },
    date: { type: Date, required: true }, // stored as start-of-day UTC
    status: {
      type: String,
      required: true,
      enum: ['Present', 'WFH', 'Sick Leave', 'OOO', 'On Vacation', 'Half Day'],
      default: 'Present',
    },
    checkInTime:  { type: Date },
    checkOutTime: { type: Date },
    note: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

// One record per engineer per day
attendanceSchema.index({ engineer: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: -1 });

// Virtual: minutes worked (null if not checked in)
attendanceSchema.virtual('minutesWorked').get(function () {
  if (!this.checkInTime) return null;
  const end = this.checkOutTime || new Date();
  return Math.floor((end - this.checkInTime) / 60000);
});

attendanceSchema.set('toJSON', { virtuals: true });

module.exports = mongoose.model('Attendance', attendanceSchema);
