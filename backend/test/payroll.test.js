const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  getMonthDateRangeUTC,
  computeTotals,
  calculatePayroll,
} = require('../utils/payrollCalc');

describe('utils/payrollCalc', () => {
  it('computes weekdays and UTC boundaries for a given month', () => {
    const dec = getMonthDateRangeUTC('2026-12');
    assert.equal(dec.year, 2026);
    assert.equal(dec.month, 12);
    assert.equal(dec.workingDays, 23); // Dec 2026 has 23 weekdays
    assert.equal(dec.weekdays[0], '2026-12-01');
    assert.equal(dec.weekdays[dec.weekdays.length - 1], '2026-12-31');
    assert.throws(() => getMonthDateRangeUTC('2026-13'), /YYYY-MM/);
    assert.throws(() => getMonthDateRangeUTC('invalid'), /YYYY-MM/);
  });

  it('calculates gross, auto 1.5x overtime, leave deductions, tax, and net pay', () => {
    const result = computeTotals({
      baseSalary: 4400,
      workingDays: 22, // dailyRate = 200, hourlyRate = 25, auto OT = 37.5
      allowances: 400,
      bonus: 200,
      overtimeHours: 4, // 4 * 37.5 = 150
      overtimeRate: 0,
      halfDays: 2, // 1 day deduction = 200
      unpaidLeaveDays: 1, // 1 day deduction = 200
      taxRate: 10,
      otherDeductions: 50,
    });

    assert.equal(result.dailyRate, 200);
    assert.equal(result.overtimeRate, 37.5);
    assert.equal(result.overtimePay, 150);
    assert.equal(result.leaveDeduction, 400);
    assert.equal(result.grossPay, 5150); // 4400 + 400 + 200 + 150
    // taxable = 5150 - 400 = 4750; tax = 475; net = 4750 - 475 - 50 = 4225
    assert.equal(result.taxAmount, 475);
    assert.equal(result.netPay, 4225);
  });

  it('deduplicates overlapping attendance and approved leave days', () => {
    const weekdays = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    const payroll = calculatePayroll({
      compensation: { baseSalary: 4000, allowances: 0, taxRate: 10, currency: 'USD' },
      weekdays,
      attendanceRecords: [
        {
          date: '2026-12-01T00:00:00Z',
          status: 'Present',
          checkInTime: '2026-12-01T09:00:00Z',
          checkOutTime: '2026-12-01T17:30:00Z',
        },
        {
          date: '2026-12-02T00:00:00Z',
          status: 'WFH',
          checkInTime: '2026-12-02T09:00:00Z',
          checkOutTime: '2026-12-02T17:00:00Z',
        },
      ],
      approvedLeaves: [
        {
          status: 'Approved',
          type: 'Vacation',
          startDate: '2026-12-02T00:00:00Z', // overlaps WFH attendance row; attendance takes precedence
          endDate: '2026-12-03T00:00:00Z',
        },
      ],
    });

    assert.equal(payroll.presentDays, 1);
    assert.equal(payroll.wfhDays, 1);
    assert.equal(payroll.paidLeaveDays, 1);
    assert.equal(payroll.absentDays, 1);
    assert.equal(payroll.totalHoursWorked, 16.5);
    assert.equal(payroll.netPay, 3600);
  });

  it('never produces negative net pay', () => {
    const res = computeTotals({
      baseSalary: 100,
      workingDays: 20,
      otherDeductions: 9999,
      taxRate: 50,
    });
    assert.equal(res.netPay, 0);
  });
});
