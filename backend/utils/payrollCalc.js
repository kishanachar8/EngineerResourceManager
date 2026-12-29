const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function toDateKeyUTC(dateVal) {
  const dt = dateVal instanceof Date ? dateVal : new Date(dateVal);
  return dt.toISOString().slice(0, 10);
}

function getMonthDateRangeUTC(period) {
  if (typeof period !== 'string' || !PERIOD_RE.test(period)) {
    throw new Error('Period must be in YYYY-MM format.');
  }
  const [yearStr, monthStr] = period.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr); // 1-12
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

  const weekdays = [];
  const cur = new Date(start);
  while (cur <= end) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) {
      weekdays.push(toDateKeyUTC(cur));
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return { start, end, year, month, weekdays, workingDays: weekdays.length };
}

function computeTotals({
  baseSalary = 0,
  workingDays = 22,
  allowances = 0,
  bonus = 0,
  overtimeHours = 0,
  overtimeRate = 0,
  halfDays = 0,
  unpaidLeaveDays = 0,
  taxRate = 0,
  otherDeductions = 0,
}) {
  const safeWorkingDays = Math.max(1, Number(workingDays) || 1);
  const base = Math.max(0, Number(baseSalary) || 0);
  const allow = Math.max(0, Number(allowances) || 0);
  const bonusAmt = Math.max(0, Number(bonus) || 0);
  const otHours = Math.max(0, Number(overtimeHours) || 0);
  const otherDed = Math.max(0, Number(otherDeductions) || 0);
  const clampedTax = Math.min(60, Math.max(0, Number(taxRate) || 0));

  const dailyRate = round2(base / safeWorkingDays);
  const hourlyRate = round2(dailyRate / 8);
  const effectiveOtRate = Number(overtimeRate) > 0 ? round2(Number(overtimeRate)) : round2(hourlyRate * 1.5);
  const overtimePay = round2(otHours * effectiveOtRate);

  const unpaidHalfEquivalent = Math.max(0, Number(halfDays) || 0) * 0.5;
  const unpaidTotal = unpaidHalfEquivalent + Math.max(0, Number(unpaidLeaveDays) || 0);
  const leaveDeduction = round2(unpaidTotal * dailyRate);

  const grossPay = round2(base + allow + bonusAmt + overtimePay);
  const taxableIncome = Math.max(0, round2(grossPay - leaveDeduction));
  const taxAmount = round2(taxableIncome * (clampedTax / 100));
  const netPay = Math.max(0, round2(taxableIncome - taxAmount - otherDed));

  return {
    baseSalary: round2(base),
    dailyRate,
    allowances: round2(allow),
    bonus: round2(bonusAmt),
    overtimeHours: round2(otHours),
    overtimeRate: effectiveOtRate,
    overtimePay,
    leaveDeduction,
    grossPay,
    taxRate: clampedTax,
    taxAmount,
    otherDeductions: round2(otherDed),
    netPay,
  };
}

function calculatePayroll({
  compensation,
  weekdays,
  attendanceRecords = [],
  approvedLeaves = [],
  bonus = 0,
  overtimeHours = 0,
  overtimeRate = 0,
  otherDeductions = 0,
  unpaidLeaveDays = 0,
}) {
  const attByDay = new Map();
  let totalMinutes = 0;

  for (const rec of attendanceRecords) {
    if (!rec?.date) continue;
    const key = toDateKeyUTC(rec.date);
    attByDay.set(key, rec.status);
    if (rec.checkInTime && rec.checkOutTime) {
      const diff = (new Date(rec.checkOutTime) - new Date(rec.checkInTime)) / 60000;
      if (diff > 0 && diff < 24 * 60) totalMinutes += diff;
    }
  }

  // Fallback map from approved LeaveRequests for weekdays without an Attendance row
  const leaveByDay = new Map();
  for (const lv of approvedLeaves) {
    if (lv.status !== 'Approved') continue;
    const cur = new Date(lv.startDate);
    cur.setUTCHours(0, 0, 0, 0);
    const end = new Date(lv.endDate);
    end.setUTCHours(0, 0, 0, 0);
    let safety = 0;
    while (cur <= end && safety < 62) {
      safety++;
      const day = cur.getUTCDay();
      if (day !== 0 && day !== 6) {
        const key = toDateKeyUTC(cur);
        if (!leaveByDay.has(key)) leaveByDay.set(key, lv.type);
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }

  let presentDays = 0;
  let wfhDays = 0;
  let halfDays = 0;
  let paidLeaveDays = 0;
  let absentDays = 0;

  for (const dayKey of weekdays) {
    const status = attByDay.get(dayKey) || leaveByDay.get(dayKey) || null;
    if (status === 'Present') presentDays++;
    else if (status === 'WFH') wfhDays++;
    else if (status === 'Half Day') halfDays++;
    else if (['On Vacation', 'Vacation', 'Sick Leave', 'OOO', 'Personal'].includes(status)) paidLeaveDays++;
    else absentDays++;
  }

  const workingDays = weekdays.length;
  const totals = computeTotals({
    baseSalary: compensation.baseSalary,
    workingDays,
    allowances: compensation.allowances || 0,
    bonus,
    overtimeHours,
    overtimeRate,
    halfDays,
    unpaidLeaveDays,
    taxRate: compensation.taxRate ?? 15,
    otherDeductions,
  });

  return {
    currency: compensation.currency || 'USD',
    workingDays,
    presentDays,
    wfhDays,
    halfDays,
    paidLeaveDays,
    unpaidLeaveDays: Math.max(0, Number(unpaidLeaveDays) || 0),
    absentDays,
    totalHoursWorked: round2(totalMinutes / 60),
    ...totals,
  };
}

module.exports = {
  PERIOD_RE,
  round2,
  getMonthDateRangeUTC,
  computeTotals,
  calculatePayroll,
};
