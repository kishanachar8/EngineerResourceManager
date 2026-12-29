import { useState, useEffect, useCallback } from 'react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { exportToCsv } from '../utils/csv';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR'];
const FREQUENCIES = ['Monthly', 'Biweekly'];
const EMP_TYPES = ['Full-time', 'Part-time', 'Contractor'];

const STATUS_BADGE = {
  Draft: 'payroll-draft',
  Approved: 'payroll-approved',
  Paid: 'payroll-paid',
};

function currentPeriod() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function fmtMoney(amount, currency = 'USD') {
  const val = Number(amount) || 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(val);
  } catch {
    return `${currency} ${val.toFixed(2)}`;
  }
}

function fmtPeriodLabel(period) {
  if (!period) return '';
  const [y, m] = period.split('-').map(Number);
  if (!y || !m) return period;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function PayslipModal({ payslip, onClose, onDownloadPdf, downloadingPdf }) {
  if (!payslip) return null;
  const cur = payslip.currency || 'USD';
  const totalDeductions =
    (payslip.leaveDeduction || 0) + (payslip.taxAmount || 0) + (payslip.otherDeductions || 0);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-box payslip-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Payslip ${payslip.period}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="td-modal-header payslip-no-print">
          <div className="td-modal-badges">
            <span className={`payroll-badge ${STATUS_BADGE[payslip.status] || ''}`}>
              {payslip.status}
            </span>
            {payslip.slipNumber && (
              <span className="ticket-badge">{payslip.slipNumber}</span>
            )}
            <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>
              Payslip · {fmtPeriodLabel(payslip.period)}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onDownloadPdf?.(payslip)}
              disabled={downloadingPdf}
            >
              {downloadingPdf ? 'Preparing…' : '⬇ Download PDF'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              🖨 Print
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        <div className="payslip-sheet">
          <div className="payslip-brand-row">
            <div>
              <h2 style={{ border: 'none', padding: 0, margin: 0 }}>Engineer Resource Manager</h2>
              <p className="card-sub">Statement of Earnings · {fmtPeriodLabel(payslip.period)}</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span className={`payroll-badge ${STATUS_BADGE[payslip.status] || ''}`}>
                {payslip.status}
              </span>
              {payslip.slipNumber && (
                <div className="eng-email" style={{ marginTop: '0.3rem', fontWeight: 600 }}>
                  {payslip.slipNumber}
                </div>
              )}
              {payslip.bankLast4 && (
                <div className="eng-email" style={{ marginTop: '0.2rem' }}>
                  Account •••• {payslip.bankLast4}
                </div>
              )}
            </div>
          </div>

          <div className="payslip-meta-grid">
            <div>
              <span className="payslip-meta-label">Employee</span>
              <div className="eng-name">{payslip.engineer?.name || '—'}</div>
              <div className="eng-email">{payslip.engineer?.email || ''}</div>
            </div>
            <div>
              <span className="payslip-meta-label">Role</span>
              <div>{payslip.engineer?.role || '—'}</div>
            </div>
            <div>
              <span className="payslip-meta-label">Employment</span>
              <div>{payslip.employmentType || 'Full-time'}</div>
            </div>
            <div>
              <span className="payslip-meta-label">Pay Period</span>
              <div>{payslip.period} ({payslip.workingDays} workdays)</div>
            </div>
          </div>

          <div className="payslip-att-strip">
            <span>Present: <strong>{payslip.presentDays}d</strong></span>
            <span>WFH: <strong>{payslip.wfhDays}d</strong></span>
            <span>Half Day: <strong>{payslip.halfDays}d</strong></span>
            <span>Paid Leave: <strong>{payslip.paidLeaveDays}d</strong></span>
            <span>Unpaid Leave: <strong>{payslip.unpaidLeaveDays}d</strong></span>
            <span>Hours Logged: <strong>{payslip.totalHoursWorked}h</strong></span>
          </div>

          <div className="payslip-columns">
            <div className="payslip-col">
              <h3>Earnings</h3>
              <div className="payslip-line">
                <span>Base Salary</span>
                <span>{fmtMoney(payslip.baseSalary, cur)}</span>
              </div>
              <div className="payslip-line">
                <span>Allowances</span>
                <span>{fmtMoney(payslip.allowances, cur)}</span>
              </div>
              <div className="payslip-line">
                <span>Bonus</span>
                <span>{fmtMoney(payslip.bonus, cur)}</span>
              </div>
              <div className="payslip-line">
                <span>
                  Overtime ({payslip.overtimeHours}h × {fmtMoney(payslip.overtimeRate, cur)})
                </span>
                <span>{fmtMoney(payslip.overtimePay, cur)}</span>
              </div>
              <div className="payslip-line payslip-subtotal">
                <span>Gross Earnings</span>
                <span>{fmtMoney(payslip.grossPay, cur)}</span>
              </div>
            </div>

            <div className="payslip-col">
              <h3>Deductions</h3>
              <div className="payslip-line">
                <span>Leave / Half-Day Deduction</span>
                <span>-{fmtMoney(payslip.leaveDeduction, cur)}</span>
              </div>
              <div className="payslip-line">
                <span>Income Tax ({payslip.taxRate}%)</span>
                <span>-{fmtMoney(payslip.taxAmount, cur)}</span>
              </div>
              <div className="payslip-line">
                <span>Other Deductions</span>
                <span>-{fmtMoney(payslip.otherDeductions, cur)}</span>
              </div>
              <div className="payslip-line payslip-subtotal">
                <span>Total Deductions</span>
                <span>-{fmtMoney(totalDeductions, cur)}</span>
              </div>
            </div>
          </div>

          <div className="payslip-net-bar">
            <span>Net Pay</span>
            <strong>{fmtMoney(payslip.netPay, cur)}</strong>
          </div>

          {payslip.notes && (
            <div className="payslip-notes">
              <strong>Notes:</strong> {payslip.notes}
            </div>
          )}

          <div className="payslip-footer">
            {payslip.approvedBy?.name && (
              <span>Approved by {payslip.approvedBy.name}</span>
            )}
            {payslip.paidAt && (
              <span>Paid on {new Date(payslip.paidAt).toLocaleDateString()}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PayrollTab() {
  const { user } = useAuth();
  const toast = useToast();
  const isManager = user?.role === 'admin' || user?.role === 'manager';

  // Manager state
  const [subTab, setSubTab] = useState('runs'); // 'runs' | 'compensation'
  const [period, setPeriod] = useState(currentPeriod());
  const [statusFilter, setStatusFilter] = useState('All');
  const [runs, setRuns] = useState([]);
  const [summary, setSummary] = useState({
    count: 0, draftCount: 0, approvedCount: 0, paidCount: 0,
    totalGross: 0, totalNet: 0, totalTax: 0, totalDeductions: 0,
  });
  const [compRows, setCompRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generatingSlips, setGeneratingSlips] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState(null);

  // Engineer state
  const [myPayslips, setMyPayslips] = useState([]);
  const [myComp, setMyComp] = useState(null);
  const [mySummary, setMySummary] = useState({ count: 0, ytdPaid: 0, latestNet: 0, currency: 'USD' });

  // Modals
  const [editingComp, setEditingComp] = useState(null); // { engineer, form }
  const [editingRun, setEditingRun] = useState(null); // { run, form }
  const [activePayslip, setActivePayslip] = useState(null);
  const [saving, setSaving] = useState(false);

  const fetchManagerRuns = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ period });
      if (statusFilter !== 'All') params.set('status', statusFilter);
      const { data } = await api.get(`/api/payroll/runs?${params}`);
      setRuns(data.runs || []);
      setSummary(data.summary || {});
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load payroll runs.');
    } finally {
      setLoading(false);
    }
  }, [period, statusFilter, toast]);

  const fetchCompensation = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/api/payroll/compensation');
      setCompRows(data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load compensation profiles.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const fetchMyPayslips = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/api/payroll/my-payslips');
      setMyPayslips(data.payslips || []);
      setMyComp(data.compensation || null);
      setMySummary(data.summary || { count: 0, ytdPaid: 0, latestNet: 0, currency: 'USD' });
    } catch {
      toast.error('Failed to load payslips.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!isManager) {
      fetchMyPayslips();
    } else if (subTab === 'runs') {
      fetchManagerRuns();
    } else {
      fetchCompensation();
    }
  }, [isManager, subTab, fetchManagerRuns, fetchCompensation, fetchMyPayslips]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { data } = await api.post('/api/payroll/runs/generate', { period });
      toast.success(
        `Generated ${period}: ${data.created} created, ${data.updated} updated` +
          (data.skippedLocked ? `, ${data.skippedLocked} locked skipped` : '')
      );
      fetchManagerRuns();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not generate payroll.');
    } finally {
      setGenerating(false);
    }
  };

  const handleStatusChange = async (run, nextStatus) => {
    try {
      await api.put(`/api/payroll/runs/${run._id}/status`, { status: nextStatus });
      toast.success(`${run.engineer?.name || 'Payroll'} marked ${nextStatus}.`);
      fetchManagerRuns();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Status update failed.');
    }
  };

  const handleDeleteRun = async (run) => {
    if (!window.confirm(`Delete Draft payroll for ${run.engineer?.name || 'engineer'} (${run.period})?`)) return;
    try {
      await api.delete(`/api/payroll/runs/${run._id}`);
      toast.info('Draft payroll deleted.');
      fetchManagerRuns();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete draft.');
    }
  };

  const openPayslip = async (runId) => {
    try {
      const { data } = await api.get(`/api/payroll/runs/${runId}/payslip`);
      setActivePayslip(data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load payslip.');
    }
  };

  const handleGenerateSlip = async (run, alsoDownload = false) => {
    try {
      const { data } = await api.post(`/api/payroll/runs/${run._id}/generate-slip`);
      toast.success(`Salary slip ${data.slipNumber} generated.`);
      fetchManagerRuns();
      if (alsoDownload) {
        await handleDownloadPdf(data);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate salary slip.');
    }
  };

  const handleGenerateAllSlips = async () => {
    setGeneratingSlips(true);
    try {
      const { data } = await api.post('/api/payroll/runs/generate-slips', { period });
      toast.success(`Salary slips ready for ${period}: ${data.generated} new, ${data.refreshed} updated.`);
      fetchManagerRuns();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate salary slips.');
    } finally {
      setGeneratingSlips(false);
    }
  };

  const handleDownloadPdf = async (run) => {
    setDownloadingPdfId(run._id);
    try {
      const res = await api.get(`/api/payroll/runs/${run._id}/slip.pdf`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `salary-slip-${run.slipNumber || run.period}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to download PDF salary slip.');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const openCompModal = (row) => {
    const c = row.compensation;
    setEditingComp({
      engineer: row.engineer,
      form: {
        baseSalary: c?.baseSalary ?? '',
        currency: c?.currency || 'USD',
        payFrequency: c?.payFrequency || 'Monthly',
        employmentType: c?.employmentType || 'Full-time',
        allowances: c?.allowances ?? 0,
        taxRate: c?.taxRate ?? 15,
        paidLeaveQuota: c?.paidLeaveQuota ?? 20,
        bankLast4: c?.bankLast4 || '',
      },
    });
  };

  const saveComp = async (e) => {
    e.preventDefault();
    if (!editingComp || saving) return;
    setSaving(true);
    try {
      await api.put(`/api/payroll/compensation/${editingComp.engineer._id}`, editingComp.form);
      toast.success(`Saved compensation for ${editingComp.engineer.name}.`);
      setEditingComp(null);
      fetchCompensation();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save compensation.');
    } finally {
      setSaving(false);
    }
  };

  const openRunModal = (run) => {
    setEditingRun({
      run,
      form: {
        bonus: run.bonus ?? 0,
        overtimeHours: run.overtimeHours ?? 0,
        overtimeRate: run.overtimeRate ?? 0,
        otherDeductions: run.otherDeductions ?? 0,
        unpaidLeaveDays: run.unpaidLeaveDays ?? 0,
        notes: run.notes || '',
      },
    });
  };

  const saveRun = async (e) => {
    e.preventDefault();
    if (!editingRun || saving) return;
    setSaving(true);
    try {
      await api.put(`/api/payroll/runs/${editingRun.run._id}`, editingRun.form);
      toast.success(`Adjusted payroll for ${editingRun.run.engineer?.name || 'engineer'}.`);
      setEditingRun(null);
      fetchManagerRuns();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to adjust payroll.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    exportToCsv(`payroll-${period}.csv`, [
      { label: 'Slip #', get: (r) => r.slipNumber || '' },
      { label: 'Engineer', get: (r) => r.engineer?.name || '' },
      { label: 'Role', get: (r) => r.engineer?.role || '' },
      { label: 'Period', get: (r) => r.period },
      { label: 'Currency', get: (r) => r.currency },
      { label: 'Status', get: (r) => r.status },
      { label: 'Working Days', get: (r) => r.workingDays },
      { label: 'Present', get: (r) => r.presentDays },
      { label: 'WFH', get: (r) => r.wfhDays },
      { label: 'Half Days', get: (r) => r.halfDays },
      { label: 'Paid Leave', get: (r) => r.paidLeaveDays },
      { label: 'Unpaid Leave', get: (r) => r.unpaidLeaveDays },
      { label: 'Base Salary', get: (r) => r.baseSalary },
      { label: 'Allowances', get: (r) => r.allowances },
      { label: 'Bonus', get: (r) => r.bonus },
      { label: 'Overtime Pay', get: (r) => r.overtimePay },
      { label: 'Gross Pay', get: (r) => r.grossPay },
      { label: 'Leave Deduction', get: (r) => r.leaveDeduction },
      { label: 'Tax', get: (r) => r.taxAmount },
      { label: 'Other Deductions', get: (r) => r.otherDeductions },
      { label: 'Net Pay', get: (r) => r.netPay },
      { label: 'Notes', get: (r) => r.notes || '' },
    ], runs);
    toast.success(`Exported payroll-${period}.csv`);
  };

  // ── Engineer Portal ────────────────────────────────────────────
  if (!isManager) {
    return (
      <>
        <div className="stats-row">
          <div className="stat-card stat-available">
            <span className="stat-value">{fmtMoney(mySummary.ytdPaid, mySummary.currency)}</span>
            <span className="stat-label">Paid YTD</span>
          </div>
          <div className="stat-card stat-allocated">
            <span className="stat-value">{fmtMoney(mySummary.latestNet, mySummary.currency)}</span>
            <span className="stat-label">Latest Net Pay</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{mySummary.count}</span>
            <span className="stat-label">Payslips Issued</span>
          </div>
          {myComp && (
            <div className="stat-card">
              <span className="stat-value">{fmtMoney(myComp.baseSalary, myComp.currency)}</span>
              <span className="stat-label">Monthly Base</span>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head-inline">
            <div>
              <h2>My Payslips</h2>
              <p className="card-sub">View and print approved or paid monthly statements</p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={fetchMyPayslips}>
              ↻ Refresh
            </button>
          </div>

          {loading ? (
            <p className="state-message">Loading payslips…</p>
          ) : myPayslips.length === 0 ? (
            <p className="state-message">No approved or paid payslips yet.</p>
          ) : (
            <div className="table-wrapper" style={{ marginTop: '0.75rem' }}>
              <table>
                <thead>
                  <tr>
                    <th>Slip #</th>
                    <th>Period</th>
                    <th>Gross</th>
                    <th>Deductions + Tax</th>
                    <th>Net Pay</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {myPayslips.map((p) => {
                    const ded = (p.leaveDeduction || 0) + (p.taxAmount || 0) + (p.otherDeductions || 0);
                    return (
                      <tr key={p._id}>
                        <td>
                          {p.slipNumber ? <span className="ticket-badge">{p.slipNumber}</span> : <span style={{ color: 'var(--text-3)' }}>—</span>}
                        </td>
                        <td className="eng-name">{fmtPeriodLabel(p.period)}</td>
                        <td>{fmtMoney(p.grossPay, p.currency)}</td>
                        <td style={{ color: 'var(--danger)' }}>-{fmtMoney(ded, p.currency)}</td>
                        <td><strong>{fmtMoney(p.netPay, p.currency)}</strong></td>
                        <td>
                          <span className={`payroll-badge ${STATUS_BADGE[p.status] || ''}`}>
                            {p.status}
                          </span>
                        </td>
                        <td>
                          <div className="td-actions">
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPayslip(p._id)}>
                              View
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleDownloadPdf(p)}
                              disabled={downloadingPdfId === p._id}
                            >
                              {downloadingPdfId === p._id ? '…' : '⬇ PDF'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

              <PayslipModal
        payslip={activePayslip}
        onClose={() => setActivePayslip(null)}
        onDownloadPdf={handleDownloadPdf}
        downloadingPdf={downloadingPdfId === activePayslip?._id}
      />
      </>
    );
  }

  // ── Manager / Admin Console ────────────────────────────────────
  const defaultCurrency = runs[0]?.currency || compRows.find((r) => r.compensation)?.compensation?.currency || 'USD';

  return (
    <>
      <div className="toolbar-row" style={{ marginBottom: '0.75rem' }}>
        <div className="view-toggle">
          <button
            type="button"
            className={`view-toggle-btn ${subTab === 'runs' ? 'active' : ''}`}
            onClick={() => setSubTab('runs')}
          >
            💰 Payroll Runs
          </button>
          <button
            type="button"
            className={`view-toggle-btn ${subTab === 'compensation' ? 'active' : ''}`}
            onClick={() => setSubTab('compensation')}
          >
            ⚙ Compensation
          </button>
        </div>
      </div>

      {subTab === 'runs' ? (
        <>
          <div className="stats-row">
            <div className="stat-card stat-available">
              <span className="stat-value">{fmtMoney(summary.totalNet, defaultCurrency)}</span>
              <span className="stat-label">Total Net Payout</span>
            </div>
            <div className="stat-card stat-allocated">
              <span className="stat-value">{fmtMoney(summary.totalGross, defaultCurrency)}</span>
              <span className="stat-label">Total Gross</span>
            </div>
            <div className="stat-card stat-leave">
              <span className="stat-value">{fmtMoney(summary.totalTax, defaultCurrency)}</span>
              <span className="stat-label">Total Tax Withheld</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">
                {summary.paidCount || 0} / {summary.count || 0}
              </span>
              <span className="stat-label">Paid Records</span>
            </div>
          </div>

          <div className="card">
            <div className="card-head-inline board-header-bar">
              <div>
                <h2 style={{ border: 'none', padding: 0, margin: 0 }}>
                  Payroll — {fmtPeriodLabel(period)}
                </h2>
                <p className="card-sub">
                  Drafts pull attendance &amp; approved leaves automatically; Approved/Paid runs stay locked.
                </p>
              </div>
              <div className="toolbar-right">
                <input
                  type="month"
                  className="toolbar-select"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleGenerateAllSlips}
                  disabled={generatingSlips || runs.length === 0}
                >
                  {generatingSlips ? 'Generating…' : '📄 Generate All Slips'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportCsv}
                  disabled={runs.length === 0}
                >
                  ⬇ Export CSV
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleGenerate}
                  disabled={generating}
                >
                  {generating ? 'Generating…' : '⚡ Generate Drafts'}
                </button>
              </div>
            </div>

            <div className="filter-row" style={{ marginTop: '0.75rem' }}>
              {['All', 'Draft', 'Approved', 'Paid'].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`filter-btn ${statusFilter === s ? 'active' : ''}`}
                  onClick={() => setStatusFilter(s)}
                >
                  {s}
                </button>
              ))}
            </div>

            {loading ? (
              <p className="state-message">Loading payroll runs…</p>
            ) : runs.length === 0 ? (
              <p className="state-message">
                No payroll records for {fmtPeriodLabel(period)}. Configure salaries in Compensation, then click &ldquo;Generate Drafts&rdquo;.
              </p>
            ) : (
              <div className="table-wrapper" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Engineer</th>
                      <th>Attendance</th>
                      <th>Base + Allow.</th>
                      <th>Bonus / OT</th>
                      <th>Deductions + Tax</th>
                      <th>Net Pay</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => {
                      const ded = (r.leaveDeduction || 0) + (r.taxAmount || 0) + (r.otherDeductions || 0);
                      return (
                        <tr key={r._id}>
                          <td>
                            <div className="eng-name">{r.engineer?.name || 'Unknown'}</div>
                            <div className="eng-email">
                              {r.engineer?.role || ''}
                              {r.slipNumber ? ` · ${r.slipNumber}` : ''}
                            </div>
                          </td>
                          <td style={{ fontSize: '0.8rem', color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
                            P:{r.presentDays} · WFH:{r.wfhDays} · ½:{r.halfDays} · PL:{r.paidLeaveDays}
                            {r.unpaidLeaveDays > 0 && ` · UL:${r.unpaidLeaveDays}`}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {fmtMoney(r.baseSalary + r.allowances, r.currency)}
                          </td>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--success)' }}>
                            +{fmtMoney((r.bonus || 0) + (r.overtimePay || 0), r.currency)}
                          </td>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--danger)' }}>
                            -{fmtMoney(ded, r.currency)}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <strong>{fmtMoney(r.netPay, r.currency)}</strong>
                          </td>
                          <td>
                            <span className={`payroll-badge ${STATUS_BADGE[r.status] || ''}`}>
                              {r.status}
                            </span>
                          </td>
                          <td>
                            <div className="td-actions">
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPayslip(r._id)}>
                                Slip
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => (r.slipNumber ? handleDownloadPdf(r) : handleGenerateSlip(r, true))}
                                disabled={downloadingPdfId === r._id}
                                title={r.slipNumber ? `Download ${r.slipNumber} PDF` : 'Generate official slip number & download PDF'}
                              >
                                {downloadingPdfId === r._id ? '…' : r.slipNumber ? '⬇ PDF' : '📄 Gen Slip'}
                              </button>
                              {r.status === 'Draft' && (
                                <>
                                  <button type="button" className="btn btn-edit btn-sm" onClick={() => openRunModal(r)}>
                                    Adjust
                                  </button>
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleStatusChange(r, 'Approved')}>
                                    Approve
                                  </button>
                                  <button type="button" className="btn btn-delete btn-sm" onClick={() => handleDeleteRun(r)}>
                                    Del
                                  </button>
                                </>
                              )}
                              {r.status === 'Approved' && (
                                <>
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleStatusChange(r, 'Paid')}>
                                    Mark Paid
                                  </button>
                                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleStatusChange(r, 'Draft')}>
                                    Revert
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="card">
          <div className="card-head-inline">
            <div>
              <h2>Compensation Settings</h2>
              <p className="card-sub">Configure monthly base salary, allowances, tax rate, and currency per engineer</p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={fetchCompensation}>
              ↻ Refresh
            </button>
          </div>

          {loading ? (
            <p className="state-message">Loading compensation profiles…</p>
          ) : compRows.length === 0 ? (
            <p className="state-message">No engineers found. Add engineers first.</p>
          ) : (
            <div className="table-wrapper" style={{ marginTop: '0.75rem' }}>
              <table>
                <thead>
                  <tr>
                    <th>Engineer</th>
                    <th>Type</th>
                    <th>Base Salary</th>
                    <th>Allowances</th>
                    <th>Tax Rate</th>
                    <th>Account</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {compRows.map((row) => {
                    const c = row.compensation;
                    return (
                      <tr key={row.engineer._id}>
                        <td>
                          <div className="eng-name">{row.engineer.name}</div>
                          <div className="eng-email">{row.engineer.role} · {row.engineer.email}</div>
                        </td>
                        <td>{c ? c.employmentType : <span style={{ color: 'var(--text-3)' }}>Not set</span>}</td>
                        <td>{c ? <strong>{fmtMoney(c.baseSalary, c.currency)}</strong> : <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                        <td>{c ? fmtMoney(c.allowances, c.currency) : '—'}</td>
                        <td>{c ? `${c.taxRate}%` : '—'}</td>
                        <td>{c?.bankLast4 ? `•••• ${c.bankLast4}` : '—'}</td>
                        <td>
                          <button type="button" className="btn btn-edit btn-sm" onClick={() => openCompModal(row)}>
                            {c ? 'Edit' : 'Set Salary'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Compensation Edit Modal */}
      {editingComp && (
        <div className="modal-overlay" onClick={() => setEditingComp(null)}>
          <div
            className="modal-box"
            role="dialog"
            aria-modal="true"
            aria-label="Edit Compensation"
            style={{ maxWidth: 520 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="td-modal-header">
              <strong>Compensation — {editingComp.engineer.name}</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingComp(null)}>✕</button>
            </div>
            <form onSubmit={saveComp} style={{ padding: '1rem 1.25rem' }}>
              <div className="form-grid">
                <div className="form-group">
                  <label>Monthly Base Salary</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={editingComp.form.baseSalary}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, baseSalary: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Currency</label>
                  <select
                    value={editingComp.form.currency}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, currency: e.target.value } }))}
                  >
                    {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>Allowances (monthly)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingComp.form.allowances}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, allowances: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Tax Rate (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    step="0.1"
                    value={editingComp.form.taxRate}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, taxRate: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Employment Type</label>
                  <select
                    value={editingComp.form.employmentType}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, employmentType: e.target.value } }))}
                  >
                    {EMP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>Pay Frequency</label>
                  <select
                    value={editingComp.form.payFrequency}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, payFrequency: e.target.value } }))}
                  >
                    {FREQUENCIES.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>Paid Leave Quota (days/yr)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={editingComp.form.paidLeaveQuota}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, paidLeaveQuota: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Bank Last 4 (display only)</label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="1234"
                    value={editingComp.form.bankLast4}
                    onChange={(e) => setEditingComp((p) => ({ ...p, form: { ...p.form, bankLast4: e.target.value } }))}
                  />
                </div>
              </div>
              <div className="form-actions" style={{ marginTop: '1rem' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save Compensation'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingComp(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Draft Run Modal */}
      {editingRun && (
        <div className="modal-overlay" onClick={() => setEditingRun(null)}>
          <div
            className="modal-box"
            role="dialog"
            aria-modal="true"
            aria-label="Adjust Payroll Run"
            style={{ maxWidth: 500 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="td-modal-header">
              <strong>Adjust {editingRun.run.period} — {editingRun.run.engineer?.name}</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingRun(null)}>✕</button>
            </div>
            <form onSubmit={saveRun} style={{ padding: '1rem 1.25rem' }}>
              <div className="form-grid">
                <div className="form-group">
                  <label>Bonus ({editingRun.run.currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingRun.form.bonus}
                    onChange={(e) => setEditingRun((p) => ({ ...p, form: { ...p.form, bonus: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Overtime Hours</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={editingRun.form.overtimeHours}
                    onChange={(e) => setEditingRun((p) => ({ ...p, form: { ...p.form, overtimeHours: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Overtime Rate / hr (0 = 1.5× auto)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingRun.form.overtimeRate}
                    onChange={(e) => setEditingRun((p) => ({ ...p, form: { ...p.form, overtimeRate: e.target.value } }))}
                  />
                </div>
                <div className="form-group">
                  <label>Unpaid Leave Days</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={editingRun.form.unpaidLeaveDays}
                    onChange={(e) => setEditingRun((p) => ({ ...p, form: { ...p.form, unpaidLeaveDays: e.target.value } }))}
                  />
                </div>
                <div className="form-group full-width">
                  <label>Other Deductions ({editingRun.run.currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingRun.form.otherDeductions}
                    onChange={(e) => setEditingRun((p) => ({ ...p, form: { ...p.form, otherDeductions: e.target.value } }))}
                  />
                </div>
                <div className="form-group full-width">
                  <label>Notes</label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={editingRun.form.notes}
                    onChange={(e) => setEditingRun((p) => ({ ...p, form: { ...p.form, notes: e.target.value } }))}
                    placeholder="Optional memo shown on payslip…"
                  />
                </div>
              </div>
              <div className="form-actions" style={{ marginTop: '1rem' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Recalculating…' : 'Save & Recalculate'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingRun(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

            <PayslipModal
        payslip={activePayslip}
        onClose={() => setActivePayslip(null)}
        onDownloadPdf={handleDownloadPdf}
        downloadingPdf={downloadingPdfId === activePayslip?._id}
      />
    </>
  );
}
