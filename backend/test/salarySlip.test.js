const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { generateSalarySlipPdf } = require('../utils/salarySlipPdf');

describe('utils/salarySlipPdf', () => {
  it('generates a valid PDF buffer for a payroll run', async () => {
    const buf = await generateSalarySlipPdf(
      {
        slipNumber: 'SLP-202612-0001',
        period: '2026-12',
        status: 'Paid',
        currency: 'USD',
        workingDays: 23,
        presentDays: 18,
        wfhDays: 3,
        halfDays: 1,
        paidLeaveDays: 1,
        unpaidLeaveDays: 0,
        totalHoursWorked: 168.5,
        baseSalary: 6000,
        allowances: 500,
        bonus: 250,
        overtimeHours: 2,
        overtimeRate: 48.91,
        overtimePay: 97.82,
        grossPay: 6847.82,
        leaveDeduction: 130.43,
        taxRate: 15,
        taxAmount: 1007.61,
        otherDeductions: 0,
        netPay: 5709.78,
        notes: 'Q4 performance bonus included.',
        engineer: { name: 'Dev Nair', email: 'dev.nair@erm.com', role: 'Data' },
        approvedBy: { name: 'Priya Menon' },
        paidAt: '2026-12-29T10:00:00Z',
        slipGeneratedAt: '2026-12-29T10:00:00Z',
      },
      { employmentType: 'Full-time', bankLast4: '4321' }
    );

    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.length > 1000, `Expected PDF > 1000 bytes, got ${buf.length}`);
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(buf.subarray(buf.length - 64).toString('ascii').includes('%%EOF'));
  });
});
