const express = require('express');
const router = express.Router();
const Engineer = require('../models/Engineer');
const User = require('../models/User');
const Compensation = require('../models/Compensation');
const PayrollRun = require('../models/PayrollRun');
const Counter = require('../models/Counter');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');
const { logActivity } = require('../utils/activity');
const { sendNotification } = require('../utils/notify');
const { findEngineerForUser } = require('../utils/engineerLink');
const { canManageRole } = require('../utils/validators');
const { generateSalarySlipPdf } = require('../utils/salarySlipPdf');
const {
  PERIOD_RE,
  round2,
  getMonthDateRangeUTC,
  computeTotals,
  calculatePayroll,
} = require('../utils/payrollCalc');

const ALLOWED_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'INR']);
const ALLOWED_FREQUENCIES = new Set(['Monthly', 'Biweekly']);
const ALLOWED_EMP_TYPES = new Set(['Full-time', 'Part-time', 'Contractor']);

async function ensureSlipNumber(run, actorId) {
  if (!run.slipNumber) {
    const seq = await Counter.nextSeq('salary_slip');
    const ym = (run.period || '').replace('-', '') || String(new Date().getUTCFullYear());
    run.slipNumber = `SLP-${ym}-${String(seq).padStart(4, '0')}`;
  }
  run.slipGeneratedAt = new Date();
  if (actorId) run.slipGeneratedBy = actorId;
  return run.slipNumber;
}

// ── GET /api/payroll/compensation — list all engineers with compensation config ──
router.get('/compensation', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const [engineers, comps] = await Promise.all([
      Engineer.find().select('name email role status project').sort({ name: 1 }).lean(),
      Compensation.find().populate('updatedBy', 'name').lean(),
    ]);

    const compMap = new Map(comps.map((c) => [c.engineer.toString(), c]));
    const rows = engineers.map((eng) => ({
      engineer: eng,
      compensation: compMap.get(eng._id.toString()) || null,
    }));

    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// ── PUT /api/payroll/compensation/:engineerId — upsert salary config ──
router.put(
  '/compensation/:engineerId',
  authenticate,
  requireRole('admin', 'manager'),
  validateObjectId('engineerId'),
  async (req, res, next) => {
    try {
      const engineer = await Engineer.findById(req.params.engineerId).select('name email role');
      if (!engineer) return res.status(404).json({ message: 'Engineer not found.' });

      const {
        baseSalary,
        currency,
        payFrequency,
        employmentType,
        allowances,
        taxRate,
        paidLeaveQuota,
        bankLast4,
        effectiveFrom,
      } = req.body || {};

      const baseNum = Number(baseSalary);
      if (!Number.isFinite(baseNum) || baseNum < 0) {
        return res.status(400).json({ message: 'Base salary must be a non-negative number.' });
      }
      const allowNum = allowances === undefined || allowances === '' ? 0 : Number(allowances);
      if (!Number.isFinite(allowNum) || allowNum < 0) {
        return res.status(400).json({ message: 'Allowances must be a non-negative number.' });
      }
      const taxNum = taxRate === undefined || taxRate === '' ? 15 : Number(taxRate);
      if (!Number.isFinite(taxNum) || taxNum < 0 || taxNum > 60) {
        return res.status(400).json({ message: 'Tax rate must be between 0 and 60.' });
      }
      const quotaNum = paidLeaveQuota === undefined || paidLeaveQuota === '' ? 20 : Number(paidLeaveQuota);
      if (!Number.isFinite(quotaNum) || quotaNum < 0 || quotaNum > 60) {
        return res.status(400).json({ message: 'Paid leave quota must be between 0 and 60.' });
      }

      const safeCurrency = ALLOWED_CURRENCIES.has(currency) ? currency : 'USD';
      const safeFreq = ALLOWED_FREQUENCIES.has(payFrequency) ? payFrequency : 'Monthly';
      const safeType = ALLOWED_EMP_TYPES.has(employmentType) ? employmentType : 'Full-time';
      const safeLast4 = String(bankLast4 || '').replace(/[^a-zA-Z0-9]/g, '').slice(-4);

      const update = {
        engineer: engineer._id,
        baseSalary: round2(baseNum),
        currency: safeCurrency,
        payFrequency: safeFreq,
        employmentType: safeType,
        allowances: round2(allowNum),
        taxRate: round2(taxNum),
        paidLeaveQuota: quotaNum,
        bankLast4: safeLast4,
        effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : new Date(),
        updatedBy: req.user._id,
      };

      const comp = await Compensation.findOneAndUpdate(
        { engineer: engineer._id },
        { $set: update },
        { new: true, upsert: true, runValidators: true }
      ).populate('updatedBy', 'name');

      await logActivity({
        user: req.user,
        action: 'payroll.compensation_updated',
        entityType: 'payroll',
        entityId: engineer._id,
        summary: `${req.user.name} updated compensation for ${engineer.name} (${safeCurrency} ${round2(baseNum)}/mo)`,
      });

      res.json(comp);
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/payroll/runs?period=YYYY-MM&status= ──
router.get('/runs', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.period) {
      if (!PERIOD_RE.test(req.query.period)) {
        return res.status(400).json({ message: 'Period must be in YYYY-MM format.' });
      }
      filter.period = req.query.period;
    }
    if (req.query.status && ['Draft', 'Approved', 'Paid'].includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const runs = await PayrollRun.find(filter)
      .populate('engineer', 'name email role status')
      .populate('approvedBy', 'name')
      .populate('paidBy', 'name')
      .sort({ period: -1, createdAt: -1 })
      .lean();

    const summary = runs.reduce(
      (acc, r) => {
        acc.count++;
        acc.totalGross = round2(acc.totalGross + (r.grossPay || 0));
        acc.totalNet = round2(acc.totalNet + (r.netPay || 0));
        acc.totalTax = round2(acc.totalTax + (r.taxAmount || 0));
        acc.totalDeductions = round2(
          acc.totalDeductions + (r.leaveDeduction || 0) + (r.otherDeductions || 0)
        );
        acc.totalBonus = round2(acc.totalBonus + (r.bonus || 0));
        acc.totalOvertime = round2(acc.totalOvertime + (r.overtimePay || 0));
        if (r.status === 'Draft') acc.draftCount++;
        else if (r.status === 'Approved') acc.approvedCount++;
        else if (r.status === 'Paid') acc.paidCount++;
        return acc;
      },
      {
        count: 0,
        draftCount: 0,
        approvedCount: 0,
        paidCount: 0,
        totalGross: 0,
        totalNet: 0,
        totalTax: 0,
        totalDeductions: 0,
        totalBonus: 0,
        totalOvertime: 0,
      }
    );

    res.json({ runs, summary });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/payroll/runs/generate — generate/recalculate Draft runs for period ──
router.post('/runs/generate', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const { period } = req.body || {};
    let range;
    try {
      range = getMonthDateRangeUTC(period);
    } catch (e) {
      return res.status(400).json({ message: e.message });
    }

    const comps = await Compensation.find().populate('engineer', 'name email role').lean();
    if (comps.length === 0) {
      return res.status(400).json({
        message: 'No compensation profiles configured yet. Set engineer salaries under Compensation first.',
      });
    }

    const engineerIds = comps.map((c) => c.engineer?._id).filter(Boolean);
    const [attendanceAll, leavesAll, existingRuns] = await Promise.all([
      Attendance.find({
        engineer: { $in: engineerIds },
        date: { $gte: range.start, $lte: range.end },
      }).lean(),
      LeaveRequest.find({
        engineer: { $in: engineerIds },
        status: 'Approved',
        startDate: { $lte: range.end },
        endDate: { $gte: range.start },
      }).lean(),
      PayrollRun.find({ period, engineer: { $in: engineerIds } }).lean(),
    ]);

    const attMap = new Map();
    for (const a of attendanceAll) {
      const k = a.engineer.toString();
      if (!attMap.has(k)) attMap.set(k, []);
      attMap.get(k).push(a);
    }

    const leaveMap = new Map();
    for (const l of leavesAll) {
      const k = l.engineer.toString();
      if (!leaveMap.has(k)) leaveMap.set(k, []);
      leaveMap.get(k).push(l);
    }

    const existingMap = new Map(existingRuns.map((r) => [r.engineer.toString(), r]));

    let created = 0;
    let updated = 0;
    let skippedLocked = 0;

    for (const comp of comps) {
      if (!comp.engineer) continue;
      const engId = comp.engineer._id.toString();
      const existing = existingMap.get(engId);

      // Never overwrite Approved or Paid runs
      if (existing && existing.status !== 'Draft') {
        skippedLocked++;
        continue;
      }

      const calc = calculatePayroll({
        compensation: comp,
        weekdays: range.weekdays,
        attendanceRecords: attMap.get(engId) || [],
        approvedLeaves: leaveMap.get(engId) || [],
        bonus: existing?.bonus || 0,
        overtimeHours: existing?.overtimeHours || 0,
        overtimeRate: existing?.overtimeRate || 0,
        otherDeductions: existing?.otherDeductions || 0,
        unpaidLeaveDays: existing?.unpaidLeaveDays || 0,
      });

      if (existing) {
        await PayrollRun.updateOne(
          { _id: existing._id },
          { $set: { ...calc, generatedBy: req.user._id } }
        );
        updated++;
      } else {
        await PayrollRun.create({
          engineer: comp.engineer._id,
          period,
          ...calc,
          status: 'Draft',
          generatedBy: req.user._id,
        });
        created++;
      }
    }

    await logActivity({
      user: req.user,
      action: 'payroll.generated',
      entityType: 'payroll',
      entityId: period,
      summary: `${req.user.name} generated payroll for ${period} (${created} created, ${updated} updated, ${skippedLocked} locked)`,
    });

    res.json({ period, created, updated, skippedLocked });
  } catch (err) {
    next(err);
  }
});

// ── PUT /api/payroll/runs/:id — adjust bonus, overtime, deductions on Draft ──
router.put(
  '/runs/:id',
  authenticate,
  requireRole('admin', 'manager'),
  validateObjectId('id'),
  async (req, res, next) => {
    try {
      const run = await PayrollRun.findById(req.params.id).populate('engineer', 'name email role');
      if (!run) return res.status(404).json({ message: 'Payroll record not found.' });
      if (run.status !== 'Draft') {
        return res.status(400).json({ message: `Cannot edit a ${run.status} payroll record.` });
      }

      const { bonus, overtimeHours, overtimeRate, otherDeductions, unpaidLeaveDays, notes } = req.body || {};
      const nextBonus = bonus !== undefined ? Math.max(0, Number(bonus) || 0) : run.bonus;
      const nextOtHours = overtimeHours !== undefined ? Math.max(0, Number(overtimeHours) || 0) : run.overtimeHours;
      const nextOtRate = overtimeRate !== undefined ? Math.max(0, Number(overtimeRate) || 0) : run.overtimeRate;
      const nextOtherDed = otherDeductions !== undefined ? Math.max(0, Number(otherDeductions) || 0) : run.otherDeductions;
      const nextUnpaid = unpaidLeaveDays !== undefined ? Math.max(0, Number(unpaidLeaveDays) || 0) : run.unpaidLeaveDays;

      const totals = computeTotals({
        baseSalary: run.baseSalary,
        workingDays: run.workingDays,
        allowances: run.allowances,
        bonus: nextBonus,
        overtimeHours: nextOtHours,
        overtimeRate: nextOtRate,
        halfDays: run.halfDays,
        unpaidLeaveDays: nextUnpaid,
        taxRate: run.taxRate,
        otherDeductions: nextOtherDed,
      });

      Object.assign(run, totals, {
        unpaidLeaveDays: nextUnpaid,
        notes: notes !== undefined ? String(notes).trim().slice(0, 500) : run.notes,
      });
      await run.save();

      await logActivity({
        user: req.user,
        action: 'payroll.adjusted',
        entityType: 'payroll',
        entityId: run._id,
        summary: `${req.user.name} adjusted ${run.period} payroll for ${run.engineer?.name || 'engineer'} (Net: ${run.currency} ${run.netPay})`,
      });

      res.json(run);
    } catch (err) {
      next(err);
    }
  }
);

// ── PUT /api/payroll/runs/:id/status — Draft → Approved → Paid ──
router.put(
  '/runs/:id/status',
  authenticate,
  requireRole('admin', 'manager'),
  validateObjectId('id'),
  async (req, res, next) => {
    try {
      const { status } = req.body || {};
      if (!['Draft', 'Approved', 'Paid'].includes(status)) {
        return res.status(400).json({ message: 'Status must be Draft, Approved, or Paid.' });
      }

      const run = await PayrollRun.findById(req.params.id).populate('engineer', 'name email role user');
      if (!run) return res.status(404).json({ message: 'Payroll record not found.' });

      if (run.status === 'Paid') {
        return res.status(400).json({ message: 'Paid payroll records are locked and cannot be changed.' });
      }
      if (run.status === 'Draft' && status === 'Paid') {
        return res.status(400).json({ message: 'Approve a payroll record before marking it as Paid.' });
      }

      run.status = status;
      if (status === 'Approved') {
        run.approvedBy = req.user._id;
        run.approvedAt = new Date();
        if (!run.slipNumber) await ensureSlipNumber(run, req.user._id);
      } else if (status === 'Paid') {
        run.paidBy = req.user._id;
        run.paidAt = new Date();
        if (!run.slipNumber) await ensureSlipNumber(run, req.user._id);
      } else if (status === 'Draft') {
        run.approvedBy = null;
        run.approvedAt = null;
      }

      await run.save();
      await run.populate([
        { path: 'approvedBy', select: 'name' },
        { path: 'paidBy', select: 'name' },
      ]);

      const io = req.app.get('io');
      if ((status === 'Approved' || status === 'Paid') && run.engineer) {
        const targetUser = run.engineer.user
          || (await User.findOne({ email: run.engineer.email.toLowerCase() }).select('_id'))?._id;
        if (targetUser) {
          await sendNotification(io, {
            userId: targetUser,
            type: status === 'Paid' ? 'payroll_paid' : 'payroll_approved',
            title: status === 'Paid' ? `Payslip Paid: ${run.period}` : `Payslip Approved: ${run.period}`,
            message:
              status === 'Paid'
                ? `Your ${run.period} payroll (${run.currency} ${run.netPay.toLocaleString()}) has been marked as paid.`
                : `Your ${run.period} payslip (${run.currency} ${run.netPay.toLocaleString()}) has been approved.`,
            linkTab: 'payroll',
            meta: { payrollId: run._id, period: run.period },
          });
        }
      }

      await logActivity({
        user: req.user,
        action: `payroll.${status.toLowerCase()}`,
        entityType: 'payroll',
        entityId: run._id,
        summary: `${req.user.name} marked ${run.engineer?.name || 'engineer'}'s ${run.period} payroll as ${status}`,
      });

      res.json(run);
    } catch (err) {
      next(err);
    }
  }
);

// ── POST /api/payroll/runs/generate-slips — bulk-generate salary slips for a period ──
router.post('/runs/generate-slips', authenticate, requireRole('admin', 'manager'), async (req, res, next) => {
  try {
    const { period } = req.body || {};
    if (!PERIOD_RE.test(period || '')) {
      return res.status(400).json({ message: 'Period must be in YYYY-MM format.' });
    }

    const runs = await PayrollRun.find({ period }).populate('engineer', 'name email user');
    if (runs.length === 0) {
      return res.status(404).json({ message: `No payroll runs found for ${period}.` });
    }

    let generated = 0;
    let refreshed = 0;
    for (const run of runs) {
      const isNew = !run.slipNumber;
      await ensureSlipNumber(run, req.user._id);
      await run.save();
      if (isNew) generated++;
      else refreshed++;
    }

    await logActivity({
      user: req.user,
      action: 'payroll.slips_generated',
      entityType: 'payroll',
      entityId: period,
      summary: `${req.user.name} generated salary slips for ${period} (${generated} new, ${refreshed} updated)`,
    });

    res.json({ period, total: runs.length, generated, refreshed });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/payroll/runs/:id/generate-slip — generate official salary slip number & timestamp ──
router.post(
  '/runs/:id/generate-slip',
  authenticate,
  requireRole('admin', 'manager'),
  validateObjectId('id'),
  async (req, res, next) => {
    try {
      const run = await PayrollRun.findById(req.params.id).populate('engineer', 'name email role user');
      if (!run) return res.status(404).json({ message: 'Payroll record not found.' });

      await ensureSlipNumber(run, req.user._id);
      await run.save();
      await run.populate([
        { path: 'approvedBy', select: 'name' },
        { path: 'paidBy', select: 'name' },
      ]);

      await logActivity({
        user: req.user,
        action: 'payroll.slip_generated',
        entityType: 'payroll',
        entityId: run._id,
        summary: `${req.user.name} generated salary slip ${run.slipNumber} for ${run.engineer?.name || 'engineer'} (${run.period})`,
      });

      res.json({
        ...run.toJSON(),
        slipUrl: `/api/payroll/runs/${run._id}/slip.pdf`,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/payroll/runs/:id/slip.pdf — stream downloadable PDF salary slip ──
router.get(
  '/runs/:id/slip.pdf',
  authenticate,
  validateObjectId('id'),
  async (req, res, next) => {
    try {
      const run = await PayrollRun.findById(req.params.id)
        .populate('engineer', 'name email role user project')
        .populate('approvedBy', 'name')
        .populate('paidBy', 'name');

      if (!run) return res.status(404).json({ message: 'Payslip not found.' });

      if (!canManageRole(req.user.role)) {
        const engineer = await findEngineerForUser(req.user);
        const isOwner = engineer && run.engineer?._id?.toString() === engineer._id.toString();
        if (!isOwner || !['Approved', 'Paid'].includes(run.status)) {
          return res.status(403).json({ message: 'Not authorized to download this salary slip.' });
        }
      }

      const comp = await Compensation.findOne({ engineer: run.engineer?._id })
        .select('employmentType payFrequency bankLast4')
        .lean();

      const pdfBuffer = await generateSalarySlipPdf(run.toJSON(), {
        employmentType: comp?.employmentType || 'Full-time',
        bankLast4: comp?.bankLast4 || '',
      });

      const safeFilePart = (run.slipNumber || `${run.period}-${run._id.toString().slice(-6)}`)
        .replace(/[^a-zA-Z0-9._-]/g, '_');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `attachment; filename="salary-slip-${safeFilePart}.pdf"`);
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }
);

// ── DELETE /api/payroll/runs/:id — Draft records only ──
router.delete(
  '/runs/:id',
  authenticate,
  requireRole('admin', 'manager'),
  validateObjectId('id'),
  async (req, res, next) => {
    try {
      const run = await PayrollRun.findById(req.params.id).populate('engineer', 'name');
      if (!run) return res.status(404).json({ message: 'Payroll record not found.' });
      if (run.status !== 'Draft') {
        return res.status(400).json({ message: 'Only Draft payroll records can be deleted.' });
      }
      await PayrollRun.findByIdAndDelete(run._id);
      await logActivity({
        user: req.user,
        action: 'payroll.deleted',
        entityType: 'payroll',
        entityId: run._id,
        summary: `${req.user.name} deleted Draft ${run.period} payroll for ${run.engineer?.name || 'engineer'}`,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/payroll/my-payslips — engineer sees own Approved/Paid payslips only ──
router.get('/my-payslips', authenticate, async (req, res, next) => {
  try {
    const engineer = await findEngineerForUser(req.user);
    if (!engineer) return res.json({ payslips: [], compensation: null, summary: { totalEarned: 0, count: 0 } });

    const [payslips, comp] = await Promise.all([
      PayrollRun.find({ engineer: engineer._id, status: { $in: ['Approved', 'Paid'] } })
        .populate('engineer', 'name email role')
        .populate('approvedBy', 'name')
        .populate('paidBy', 'name')
        .sort({ period: -1 })
        .lean(),
      Compensation.findOne({ engineer: engineer._id })
        .select('baseSalary currency payFrequency employmentType allowances taxRate bankLast4')
        .lean(),
    ]);

    const currentYear = String(new Date().getUTCFullYear());
    const ytdPaid = round2(
      payslips
        .filter((p) => p.status === 'Paid' && p.period.startsWith(currentYear))
        .reduce((s, p) => s + (p.netPay || 0), 0)
    );

    res.json({
      payslips,
      compensation: comp,
      summary: {
        count: payslips.length,
        ytdPaid,
        latestNet: payslips[0]?.netPay ?? 0,
        currency: payslips[0]?.currency || comp?.currency || 'USD',
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/payroll/runs/:id/payslip — single itemized payslip ──
router.get('/runs/:id/payslip', authenticate, validateObjectId('id'), async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id)
      .populate('engineer', 'name email role user project')
      .populate('approvedBy', 'name')
      .populate('paidBy', 'name')
      .lean();

    if (!run) return res.status(404).json({ message: 'Payslip not found.' });

    if (!canManageRole(req.user.role)) {
      const engineer = await findEngineerForUser(req.user);
      const isOwner = engineer && run.engineer?._id?.toString() === engineer._id.toString();
      if (!isOwner || !['Approved', 'Paid'].includes(run.status)) {
        return res.status(403).json({ message: 'Not authorized to view this payslip.' });
      }
    }

    const comp = await Compensation.findOne({ engineer: run.engineer?._id })
      .select('employmentType payFrequency bankLast4')
      .lean();

    res.json({ ...run, employmentType: comp?.employmentType || 'Full-time', bankLast4: comp?.bankLast4 || '' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
