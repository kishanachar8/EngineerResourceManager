import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

const STATUS_COLORS = {
  'Todo': '#718096',
  'In Progress': '#1264a3',
  'In Review': '#8b5cf6',
  'Blocked': '#e01e5a',
  'Done': '#007a5a',
};

const PRIORITY_COLORS = {
  Low: '#64748b',
  Medium: '#1264a3',
  High: '#d97706',
  Critical: '#e01e5a',
};

function DonutChart({ data }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) {
    return <div className="chart-empty">No task data yet</div>;
  }
  const radius = 56;
  const stroke = 18;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="donut-wrap">
      <svg width="150" height="150" viewBox="0 0 150 150" className="donut-svg">
        <circle cx="75" cy="75" r={radius} fill="none" stroke="var(--border)" strokeWidth={stroke} />
        {data.map((item) => {
          if (item.value === 0) return null;
          const pct = item.value / total;
          const dash = pct * circumference;
          const el = (
            <circle
              key={item.label}
              cx="75"
              cy="75"
              r={radius}
              fill="none"
              stroke={item.color}
              strokeWidth={stroke}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 75 75)"
            />
          );
          offset += dash;
          return el;
        })}
        <text x="75" y="71" textAnchor="middle" className="donut-total">{total}</text>
        <text x="75" y="88" textAnchor="middle" className="donut-sub">TASKS</text>
      </svg>
      <div className="donut-legend">
        {data.map((item) => (
          <div key={item.label} className="donut-legend-row">
            <span className="legend-dot" style={{ background: item.color }} />
            <span className="legend-label">{item.label}</span>
            <span className="legend-val">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function timeAgo(ts) {
  const diff = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export default function OverviewTab({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/analytics/overview');
      setData(res.data);
      setError('');
    } catch {
      setError('Failed to load analytics overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  if (loading) {
    return (
      <div className="card">
        <p className="state-message">Loading analytics dashboard…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="card">
        <p className="state-message">{error || 'No analytics data available.'}</p>
      </div>
    );
  }

  const { kpis, utilizationBuckets, utilizations, taskByStatus, taskByPriority, attendanceTrend, upcomingDeadlines, pendingLeaves, recentActivity, topSkills } = data;

  const statusSeries = Object.entries(taskByStatus).map(([label, value]) => ({
    label,
    value,
    color: STATUS_COLORS[label],
  }));

  const maxAtt = Math.max(1, kpis.totalEngineers, ...attendanceTrend.map((d) => d.total));
  const maxPriority = Math.max(1, ...Object.values(taskByPriority));

  return (
    <div className="overview-grid">
      {/* Header row */}
      <div className="overview-header">
        <div>
          <h1 className="page-heading">Executive Overview</h1>
          <p className="page-subheading">Real-time team capacity, task health, attendance, and approvals</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={fetchOverview}>↻ Refresh</button>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid">
        <button type="button" className="kpi-card" onClick={() => onNavigate?.('engineers')}>
          <span className="kpi-label">Team Size</span>
          <span className="kpi-value">{kpis.totalEngineers}</span>
          <span className="kpi-meta">{kpis.availableEngineers} available · {kpis.onLeaveEngineers} on leave</span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate?.('tasks')}>
          <span className="kpi-label">Avg Utilization</span>
          <span className={`kpi-value ${kpis.avgUtilization >= 85 ? 'text-danger' : kpis.avgUtilization >= 65 ? 'text-warning' : 'text-success'}`}>
            {kpis.avgUtilization}%
          </span>
          <div className="kpi-mini-bar">
            <div style={{ width: `${kpis.avgUtilization}%` }} className={kpis.avgUtilization >= 85 ? 'occ-danger' : kpis.avgUtilization >= 65 ? 'occ-warning' : 'occ-ok'} />
          </div>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate?.('tasks')}>
          <span className="kpi-label">Open Tasks</span>
          <span className="kpi-value">{kpis.openTasks}</span>
          <span className={`kpi-meta ${kpis.overdueTasks > 0 ? 'text-danger' : ''}`}>
            {kpis.overdueTasks > 0 ? `⚠ ${kpis.overdueTasks} overdue` : 'On schedule'} · {kpis.completionRate}% done
          </span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate?.('attendance')}>
          <span className="kpi-label">Attendance Today</span>
          <span className="kpi-value">{kpis.attendanceRateToday}%</span>
          <span className="kpi-meta">{kpis.checkedInToday} / {kpis.totalEngineers} checked in</span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate?.('leaves')}>
          <span className="kpi-label">Pending Leaves</span>
          <span className={`kpi-value ${kpis.pendingLeavesCount > 0 ? 'text-warning' : ''}`}>{kpis.pendingLeavesCount}</span>
          <span className="kpi-meta">{kpis.pendingLeavesCount > 0 ? 'Awaiting review' : 'All caught up'}</span>
        </button>
      </div>

      {/* Charts Row 1 */}
      <div className="overview-row-2">
        <div className="card">
          <h2>Task Status Distribution</h2>
          <DonutChart data={statusSeries} />
        </div>

        <div className="card">
          <h2>7-Day Attendance Trend</h2>
          <div className="att-trend-chart">
            {attendanceTrend.map((d) => {
              const pH = (d.present / maxAtt) * 100;
              const wH = (d.wfh / maxAtt) * 100;
              const lH = (d.leave / maxAtt) * 100;
              return (
                <div key={d.date} className="trend-col" title={`${d.date}: ${d.present} Present, ${d.wfh} WFH, ${d.leave} Leave`}>
                  <div className="trend-bar-stack">
                    {lH > 0 && <div className="trend-seg seg-leave" style={{ height: `${lH}%` }} />}
                    {wH > 0 && <div className="trend-seg seg-wfh" style={{ height: `${wH}%` }} />}
                    {pH > 0 && <div className="trend-seg seg-present" style={{ height: `${pH}%` }} />}
                  </div>
                  <span className="trend-count">{d.total}</span>
                  <span className="trend-label">{d.label}</span>
                </div>
              );
            })}
          </div>
          <div className="trend-legend">
            <span><i className="legend-dot seg-present" /> Present</span>
            <span><i className="legend-dot seg-wfh" /> WFH</span>
            <span><i className="legend-dot seg-leave" /> Leave / Half Day</span>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="overview-row-2">
        <div className="card">
          <h2>Team Capacity Buckets</h2>
          <div className="bucket-grid">
            <div className="bucket-box bucket-ok">
              <span className="bucket-val">{utilizationBuckets.available}</span>
              <span className="bucket-lbl">Free (&lt;40%)</span>
            </div>
            <div className="bucket-box bucket-opt">
              <span className="bucket-val">{utilizationBuckets.optimal}</span>
              <span className="bucket-lbl">Optimal (40–74%)</span>
            </div>
            <div className="bucket-box bucket-warn">
              <span className="bucket-val">{utilizationBuckets.high}</span>
              <span className="bucket-lbl">High (75–99%)</span>
            </div>
            <div className="bucket-box bucket-full">
              <span className="bucket-val">{utilizationBuckets.full}</span>
              <span className="bucket-lbl">Full (100%+)</span>
            </div>
          </div>

          <div className="cap-top-list">
            {utilizations.slice(0, 5).map((u) => (
              <div key={u._id} className="cap-row">
                <span className="cap-name">{u.name}</span>
                <div className="cap-bar-wrap">
                  <div
                    className={`cap-bar ${u.load >= 90 ? 'occ-danger' : u.load >= 70 ? 'occ-warning' : 'occ-ok'}`}
                    style={{ width: `${Math.min(u.load, 100)}%` }}
                  />
                </div>
                <span className="cap-pct">{u.load}%</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2>Tasks by Priority & Top Skills</h2>
          <div className="priority-bars">
            {Object.entries(taskByPriority).map(([p, count]) => (
              <div key={p} className="prio-bar-row">
                <span className="prio-bar-label">{p}</span>
                <div className="prio-bar-track">
                  <div className="prio-bar-fill" style={{ width: `${(count / maxPriority) * 100}%`, background: PRIORITY_COLORS[p] }} />
                </div>
                <span className="prio-bar-count">{count}</span>
              </div>
            ))}
          </div>
          {topSkills.length > 0 && (
            <>
              <div className="mini-section-title">Top Team Skills</div>
              <div className="skills-list">
                {topSkills.map((s) => (
                  <span key={s.name} className="skill-tag">
                    {s.name} <strong>{s.count}</strong>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Row: Deadlines, Pending Leaves, Recent Activity */}
      <div className="overview-row-3">
        <div className="card">
          <div className="card-head-inline">
            <h2>Upcoming & Overdue Deadlines</h2>
            <button type="button" className="link-btn" onClick={() => onNavigate?.('tasks')}>View all →</button>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <p className="state-message" style={{ padding: '1rem 0' }}>No urgent deadlines in the next 7 days.</p>
          ) : (
            <div className="ov-list">
              {upcomingDeadlines.map((t) => (
                <div key={t._id} className="ov-item">
                  <div className="ov-item-top">
                    <span className="ticket-badge">{t.ticketNumber}</span>
                    <span className={`deadline-chip ${t.overdue ? 'deadline-overdue' : 'deadline-soon'}`}>
                      {t.overdue ? 'Overdue' : new Date(t.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                  <div className="ov-item-title">{t.title}</div>
                  <div className="ov-item-sub">{t.assignee} · {t.status} · {t.priority}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head-inline">
            <h2>Pending Leave Requests</h2>
            <button type="button" className="link-btn" onClick={() => onNavigate?.('leaves')}>Review →</button>
          </div>
          {pendingLeaves.length === 0 ? (
            <p className="state-message" style={{ padding: '1rem 0' }}>No pending leave requests.</p>
          ) : (
            <div className="ov-list">
              {pendingLeaves.map((l) => (
                <div key={l._id} className="ov-item">
                  <div className="ov-item-top">
                    <strong>{l.engineer?.name || 'Engineer'}</strong>
                    <span className="att-badge att-vacation">{l.type}</span>
                  </div>
                  <div className="ov-item-sub">
                    {new Date(l.startDate).toLocaleDateString()} → {new Date(l.endDate).toLocaleDateString()} ({l.days}d)
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head-inline">
            <h2>Recent Activity</h2>
            <button type="button" className="link-btn" onClick={() => onNavigate?.('activity')}>Audit log →</button>
          </div>
          {recentActivity.length === 0 ? (
            <p className="state-message" style={{ padding: '1rem 0' }}>No activity logged yet.</p>
          ) : (
            <div className="ov-list">
              {recentActivity.slice(0, 7).map((a) => (
                <div key={a._id} className="ov-activity-item">
                  <span className={`act-dot act-${a.entityType}`} />
                  <div className="ov-activity-body">
                    <div className="ov-activity-text">{a.summary}</div>
                    <div className="ov-item-sub">{timeAgo(a.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
