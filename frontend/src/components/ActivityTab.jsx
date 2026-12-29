import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

const ENTITY_OPTIONS = [
  { value: 'all', label: 'All Events' },
  { value: 'task', label: 'Tasks' },
  { value: 'engineer', label: 'Engineers' },
  { value: 'attendance', label: 'Attendance' },
  { value: 'leave', label: 'Leaves' },
  { value: 'payroll', label: 'Payroll' },
  { value: 'user', label: 'Accounts' },
  { value: 'group', label: 'Chat Groups' },
];

export default function ActivityTab() {
  const [logs, setLogs] = useState([]);
  const [entityType, setEntityType] = useState('all');
  const [loading, setLoading] = useState(true);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axios.get(`/api/activity?entityType=${entityType}&limit=100`);
      setLogs(data);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [entityType]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="card">
      <div className="card-head-inline">
        <div>
          <h2>Audit Activity Log</h2>
          <p className="card-sub">Immutable timeline of workspace changes across tasks, team, attendance, and approvals</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={fetchLogs}>↻ Refresh</button>
      </div>

      <div className="filter-row" style={{ marginTop: '0.75rem' }}>
        {ENTITY_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`filter-btn ${entityType === opt.value ? 'active' : ''}`}
            onClick={() => setEntityType(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="state-message">Loading audit log…</p>
      ) : logs.length === 0 ? (
        <p className="state-message">No activity recorded for this filter yet.</p>
      ) : (
        <div className="table-wrapper" style={{ marginTop: '0.75rem' }}>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Category</th>
                <th>Event</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l._id}>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem', color: 'var(--text-2)' }}>
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                  <td>
                    <div className="eng-name">{l.actorName}</div>
                    <div className="eng-email" style={{ textTransform: 'capitalize' }}>{l.actorRole}</div>
                  </td>
                  <td>
                    <span className={`audit-cat audit-${l.entityType}`}>{l.entityType}</span>
                  </td>
                  <td><code className="audit-code">{l.action}</code></td>
                  <td style={{ fontSize: '0.86rem' }}>{l.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
