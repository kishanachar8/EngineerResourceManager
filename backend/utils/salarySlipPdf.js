const PDFDocument = require('pdfkit');

function fmtCurrency(amount, currency = 'USD') {
  const num = Number(amount) || 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toFixed(2)}`;
  }
}

function fmtPeriodLabel(period = '') {
  const [y, m] = period.split('-').map(Number);
  if (!y || !m) return period;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function generateSalarySlipPdf(run, meta = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const cur = run.currency || 'USD';
    const pageW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;
    const right = left + pageW;

    const brandColor = '#3f0e40';
    const accentColor = '#007a5a';
    const muted = '#616061';
    const border = '#dcdcdc';
    const lightBg = '#f8f9fa';

    // ── Header banner ────────────────────────────────────────────
    doc.save();
    doc.rect(left, 42, pageW, 74).fill(brandColor);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18)
      .text('Engineer Resource Manager', left + 18, 58);
    doc.font('Helvetica').fontSize(10).fillColor('#e2d4e3')
      .text('OFFICIAL SALARY SLIP', left + 18, 84);

    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12)
      .text(fmtPeriodLabel(run.period), left, 58, { width: pageW - 18, align: 'right' });
    doc.font('Helvetica').fontSize(9.5).fillColor('#f4d67a')
      .text(`Slip #: ${run.slipNumber || 'PREVIEW'}`, left, 78, { width: pageW - 18, align: 'right' });
    doc.fillColor('#e2d4e3')
      .text(`Status: ${(run.status || 'Draft').toUpperCase()}`, left, 93, { width: pageW - 18, align: 'right' });
    doc.restore();

    // ── Employee & Pay Period Details ────────────────────────────
    let y = 136;
    doc.save();
    doc.roundedRect(left, y, pageW, 78, 4).fillAndStroke(lightBg, border);
    doc.restore();

    const col1 = left + 14;
    const col2 = left + pageW * 0.52;

    const drawMeta = (label, value, x, yy) => {
      doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(label.toUpperCase(), x, yy);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#1d1c1d').text(value || '—', x, yy + 10);
    };

    drawMeta('Employee Name', run.engineer?.name || '—', col1, y + 12);
    drawMeta('Email', run.engineer?.email || '—', col2, y + 12);
    drawMeta('Role / Type', `${run.engineer?.role || '—'} · ${meta.employmentType || 'Full-time'}`, col1, y + 44);
    drawMeta(
      'Pay Period / Account',
      `${run.period} (${run.workingDays} workdays)${meta.bankLast4 ? ` · •••• ${meta.bankLast4}` : ''}`,
      col2,
      y + 44
    );

    // ── Attendance Summary Strip ─────────────────────────────────
    y += 96;
    doc.save();
    doc.roundedRect(left, y, pageW, 42, 4).stroke(border);
    doc.restore();

    const stats = [
      ['Present', `${run.presentDays ?? 0}d`],
      ['WFH', `${run.wfhDays ?? 0}d`],
      ['Half Day', `${run.halfDays ?? 0}d`],
      ['Paid Leave', `${run.paidLeaveDays ?? 0}d`],
      ['Unpaid Leave', `${run.unpaidLeaveDays ?? 0}d`],
      ['Hours Logged', `${run.totalHoursWorked ?? 0}h`],
    ];
    const cellW = pageW / stats.length;
    stats.forEach(([label, val], idx) => {
      const cx = left + idx * cellW;
      doc.font('Helvetica').fontSize(7.5).fillColor(muted)
        .text(label, cx, y + 8, { width: cellW, align: 'center' });
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#1d1c1d')
        .text(val, cx, y + 21, { width: cellW, align: 'center' });
    });

    // ── Earnings vs Deductions Two-Column Table ──────────────────
    y += 64;
    const halfW = (pageW - 20) / 2;
    const rightColX = left + halfW + 20;

    // Column Headers
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(brandColor).text('EARNINGS', left, y);
    doc.text('AMOUNT', left, y, { width: halfW, align: 'right' });
    doc.text('DEDUCTIONS', rightColX, y);
    doc.text('AMOUNT', rightColX, y, { width: halfW, align: 'right' });
    y += 16;
    doc.moveTo(left, y).lineTo(left + halfW, y).strokeColor(brandColor).lineWidth(1).stroke();
    doc.moveTo(rightColX, y).lineTo(rightColX + halfW, y).strokeColor(brandColor).lineWidth(1).stroke();
    y += 10;

    const earnings = [
      ['Base Salary', fmtCurrency(run.baseSalary, cur)],
      ['Allowances', fmtCurrency(run.allowances, cur)],
      ['Bonus', fmtCurrency(run.bonus, cur)],
      [`Overtime (${run.overtimeHours || 0}h)`, fmtCurrency(run.overtimePay, cur)],
    ];

    const deductions = [
      ['Leave / Half-Day Deduction', fmtCurrency(run.leaveDeduction, cur)],
      [`Income Tax (${run.taxRate || 0}%)`, fmtCurrency(run.taxAmount, cur)],
      ['Other Deductions', fmtCurrency(run.otherDeductions, cur)],
      ['', ''],
    ];

    for (let i = 0; i < earnings.length; i++) {
      doc.font('Helvetica').fontSize(9.5).fillColor('#1d1c1d').text(earnings[i][0], left, y);
      doc.font('Helvetica').text(earnings[i][1], left, y, { width: halfW, align: 'right' });
      if (deductions[i][0]) {
        doc.font('Helvetica').text(deductions[i][0], rightColX, y);
        doc.font('Helvetica').text(deductions[i][1], rightColX, y, { width: halfW, align: 'right' });
      }
      y += 22;
    }

    const totalDed =
      (Number(run.leaveDeduction) || 0) +
      (Number(run.taxAmount) || 0) +
      (Number(run.otherDeductions) || 0);

    doc.moveTo(left, y).lineTo(left + halfW, y).strokeColor(border).lineWidth(0.75).stroke();
    doc.moveTo(rightColX, y).lineTo(rightColX + halfW, y).strokeColor(border).lineWidth(0.75).stroke();
    y += 8;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#1d1c1d').text('Gross Earnings', left, y);
    doc.text(fmtCurrency(run.grossPay, cur), left, y, { width: halfW, align: 'right' });
    doc.text('Total Deductions', rightColX, y);
    doc.text(fmtCurrency(totalDed, cur), rightColX, y, { width: halfW, align: 'right' });

    // ── Net Pay Highlight Box ────────────────────────────────────
    y += 40;
    doc.save();
    doc.roundedRect(left, y, pageW, 56, 5).fillAndStroke('#ebf7f3', accentColor);
    doc.restore();

    doc.font('Helvetica-Bold').fontSize(11).fillColor(accentColor)
      .text('NET PAYABLE AMOUNT', left + 18, y + 20);
    doc.font('Helvetica-Bold').fontSize(20).fillColor(accentColor)
      .text(fmtCurrency(run.netPay, cur), left, y + 16, { width: pageW - 18, align: 'right' });

    // ── Optional Notes ───────────────────────────────────────────
    y += 76;
    if (run.notes) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor(muted).text('NOTES', left, y);
      doc.font('Helvetica').fontSize(9.5).fillColor('#1d1c1d').text(run.notes, left, y + 13, { width: pageW });
      y += 42;
    }

    // ── Footer Metadata ──────────────────────────────────────────
    const footerY = Math.max(y + 40, doc.page.height - 96);
    doc.moveTo(left, footerY).lineTo(right, footerY).strokeColor(border).lineWidth(0.75).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(muted);

    const generatedAt = run.slipGeneratedAt ? new Date(run.slipGeneratedAt) : new Date();
    doc.text(`Generated: ${generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`, left, footerY + 10);
    if (run.approvedBy?.name) {
      doc.text(`Approved by: ${run.approvedBy.name}`, left, footerY + 22);
    }
    if (run.paidAt) {
      doc.text(`Paid on: ${new Date(run.paidAt).toISOString().slice(0, 10)}`, left, footerY + 10, {
        width: pageW,
        align: 'right',
      });
    }
    doc.text('This is a computer-generated salary slip and does not require a physical signature.', left, footerY + 38, {
      width: pageW,
      align: 'center',
    });

    doc.end();
  });
}

module.exports = { generateSalarySlipPdf };
