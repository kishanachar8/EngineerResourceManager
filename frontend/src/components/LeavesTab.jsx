import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { exportToCsv } from '../utils/csv';

const LEAVE_TYPES = ['Vacation', 'Sick Leave', 'Personal', 'WFH', 'Half Day'];

const STATUS_CLASS = {
  Pending: 'leave-pending',
  Approved: 'leave-approved',
  Rejected: 'leave-rejected',
  Cancelled: 'leave-cancelled',
};

const EMPTY_FORM = {
  type: 'Vacation',
  startDate: '',
  endDate: '',
  reason: '',
};

export default function LeavesTab({ onPendingCountChange }) {
  const { user } = useAuth();
  const toast = useToast();
  const isManager = user?.role === 'admin' || user?.role === 'manager';

  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(isManager ? 'Pending' : 'All');
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  // Review inline note state
  const [reviewingId, setReviewingId] = useState(null);
  const [reviewNote, setReviewNote] = useState('');

  const fetchLeaves = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axios.get('/api/leaves');
      setLeaves(data);
      const pending = data.filter((l) => l.status === 'Pending').length;
      onPendingCountChange?.(pending);
    } catch {
      toast.error('Failed to load leave requests.');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    fetchLeaves();
  }, [fetchLeaves]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await axios.post('/api/leaves', form);
      toast.success('Leave request submitted!');
      setForm(EMPTY_FORM);
      fetchLeaves();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit leave request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (id, status) => {
    try {
      await axios.put(`/api/leaves/${id}/review`, { status, reviewNote });
      toast.success(`Leave request ${status.toLowerCase()}.`);
      setReviewingId(null);
      setReviewNote('');
      fetchLeaves();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to review request.');
    }
  };

  const handleCancel = async (id) => {
    if (!window.confirm('Cancel this leave request?')) return;
    try {
      await axios.put(`/api/leaves/${id}/cancel`);
      toast.info('Leave request cancelled.');
      fetchLeaves();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel request.');
    }
  };

  const handleExport = () => {
    exportToCsv('leave-requests.csv', [
      { label: 'Engineer', get: (r) => r.engineer?.name || '' },
      { label: 'Role', get: (r) => r.engineer?.role || '' },
      { label: 'Type', get: (r) => r.type },
      { label: 'Start Date', get: (r) => r.startDate?.slice(0, 10) },
      { label: 'End Date', get: (r) => r.endDate?.slice(0, 10) },
      { label: 'Days', get: (r) => r.days },
      { label: 'Status', get: (r) => r.status },
      { label: 'Reason', get: (r) => r.reason },
      { label: 'Reviewed By', get: (r) => r.reviewedBy?.name || '' },
      { label: 'Review Note', get: (r) => r.reviewNote || '' },
    ], filtered);
    toast.success('Exported leave requests CSV.');
  };

  const filtered = filter === 'All' ? leaves : leaves.filter((l) => l.status === filter);
  const stats = {
    pending: leaves.filter((l) => l.status === 'Pending').length,
    approved: leaves.filter((l) => l.status === 'Approved').length,
    approvedDays: leaves
      .filter((l) => l.status === 'Approved')
      .reduce((s, l) => s + (l.days || 0), 0),
    rejected: leaves.filter((l) => l.status === 'Rejected').length,
  };

  return (
    <>
      <div className="stats-row">
        <div className="stat-card stat-leave">
          <span className="stat-value">{stats.pending}</span>
          <span className="stat-label">Pending</span>
        </div>
        <div className="stat-card stat-available">
          <span className="stat-value">{stats.approved}</span>
          <span className="stat-label">Approved</span>
        </div>
        <div className="stat-card stat-allocated">
          <span className="stat-value">{stats.approvedDays}</span>
          <span className="stat-label">Approved Days</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{stats.rejected}</span>
          <span className="stat-label">Rejected</span>
        </div>
      </div>

      {/* Engineer request form */}
      {!isManager && (
        <div className="card">
          <h2>Request Time Off / WFH</h2>
          <form onSubmit={handleSubmit}>
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="lv-type">Type</label>
                <select
                  id="lv-type"
                  value={form.type}
                  onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                >
                  {LEAVE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="lv-start">Start Date</label>
                <input
                  id="lv-start"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm((p) => ({
                    ...p,
                    startDate: e.target.value,
                    endDate: p.endDate && p.endDate >= e.target.value ? p.endDate : e.target.value,
                  }))}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="lv-end">End Date</label>
                <input
                  id="lv-end"
                  type="date"
                  value={form.endDate}
                  min={form.startDate || undefined}
                  onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))}
                  required
                />
              </div>
              <div className="form-group full-width">
                <label htmlFor="lv-reason">Reason / Notes</label>
                <textarea
                  id="lv-reason"
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Optional details for your manager…"
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* List / Approval Queue */}
      <div className="card">
        <div className="card-head-inline">
          <h2>{isManager ? 'Leave Approval Queue' : 'My Leave Requests'} ({filtered.length})</h2>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleExport} disabled={filtered.length === 0}>
              ⬇ Export CSV
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={fetchLeaves}>↻ Refresh</button>
          </div>
        </div>

        <div className="filter-row" style={{ marginTop: '0.75rem' }}>
          {['Pending', 'Approved', 'Rejected', 'Cancelled', 'All'].map((f) => (
            <button
              key={f}
              type="button"
              className={`filter-btn ${filter === f ? 'active' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f}
              <span className="filter-count">
                {f === 'All' ? leaves.length : leaves.filter((l) => l.status === f).length}
              </span>
            </button>
          ))}
        </div>

        {loading ? (
          <p className="state-message">Loading leave requests…</p>
        ) : filtered.length === 0 ? (
          <p className="state-message">No leave requests found.</p>
        ) : (
          <div className="table-wrapper" style={{ marginTop: '0.75rem' }}>
            <table>
              <thead>
                <tr>
                  {isManager && <th>Engineer</th>}
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Days</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l._id}>
                    {isManager && (
                      <td>
                        <div className="eng-name">{l.engineer?.name || 'Unknown'}</div>
                        <div className="eng-email">{l.engineer?.role || ''}</div>
                      </td>
                    )}
                    <td><span className="role-badge">{l.type}</span></td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.84rem' }}>
                      {new Date(l.startDate).toLocaleDateString()}
                      {l.startDate?.slice(0, 10) !== l.endDate?.slice(0, 10) && (
                        <> → {new Date(l.endDate).toLocaleDateString()}</>
                      )}
                    </td>
                    <td><span className="load-badge">{l.days}d</span></td>
                    <td style={{ maxWidth: 220, fontSize: '0.84rem', color: 'var(--text-2)' }}>
                      {l.reason || '—'}
                      {l.reviewNote && (
                        <div style={{ fontSize: '0.76rem', marginTop: '0.2rem', fontStyle: 'italic' }}>
                          Note: {l.reviewNote}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`leave-badge ${STATUS_CLASS[l.status]}`}>{l.status}</span>
                      {l.reviewedBy?.name && (
                        <div className="eng-email">by {l.reviewedBy.name}</div>
                      )}
                    </td>
                    <td>
                      {l.status === 'Pending' ? (
                        isManager ? (
                          reviewingId === l._id ? (
                            <div className="inline-reset" style={{ flexWrap: 'wrap' }}>
                              <input
                                className="reset-input"
                                value={reviewNote}
                                onChange={(e) => setReviewNote(e.target.value)}
                                placeholder="Optional note…"
                                autoFocus
                              />
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => handleReview(l._id, 'Approved')}>
                                Approve
                              </button>
                              <button type="button" className="btn btn-delete btn-sm" onClick={() => handleReview(l._id, 'Rejected')}>
                                Reject
                              </button>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setReviewingId(null); setReviewNote(''); }}>
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="td-actions">
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => handleReview(l._id, 'Approved')}>
                                Approve
                              </button>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setReviewingId(l._id); setReviewNote(''); }}>
                                Review
                              </button>
                            </div>
                          )
                        ) : (
                          <button type="button" className="btn btn-delete btn-sm" onClick={() => handleCancel(l._id)}>
                            Cancel
                          </button>
                        )
                      ) : (
                        <span style={{ color: 'var(--text-3)', fontSize: '0.8rem' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
