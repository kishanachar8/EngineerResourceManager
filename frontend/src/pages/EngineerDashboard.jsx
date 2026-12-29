import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import Navbar from '../components/Navbar';
import ChatTab from '../components/ChatTab';
import LeavesTab from '../components/LeavesTab';
import PayrollTab from '../components/PayrollTab';
import TaskKanban from '../components/TaskKanban';
import TaskDetailModal from '../components/TaskDetailModal';
import { OccupancyBar } from '../components/TaskList';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../context/ToastContext';

function fmtDuration(from, to) {
  if (!from) return '—';
  const ms = (to ? new Date(to) : new Date()) - new Date(from);
  if (ms < 0) return '—';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

const STATUS_CLASS = {
  'Available': 'status-available',
  'Allocated': 'status-allocated',
  'On Leave':  'status-on-leave',
};

const STATUSES = ['Available', 'Allocated', 'On Leave'];

const ATTENDANCE_OPTIONS = [
  { value: 'Present',     label: 'Present',      icon: '🟢', desc: 'Working from office' },
  { value: 'WFH',         label: 'WFH',           icon: '🏠', desc: 'Working from home' },
  { value: 'Half Day',    label: 'Half Day',      icon: '🕐', desc: 'Working half the day' },
  { value: 'Sick Leave',  label: 'Sick Leave',    icon: '🤒', desc: 'Out sick' },
  { value: 'OOO',         label: 'OOO',           icon: '✈️', desc: 'Out of office' },
  { value: 'On Vacation', label: 'On Vacation',   icon: '🌴', desc: 'On vacation' },
];

const ATT_BADGE_CLASS = {
  'Present':     'att-present',
  'WFH':         'att-wfh',
  'Half Day':    'att-halfday',
  'Sick Leave':  'att-sick',
  'OOO':         'att-ooo',
  'On Vacation': 'att-vacation',
};

export default function EngineerDashboard() {
  const { user } = useAuth();
  const { socket } = useSocket();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [chatUnread, setChatUnread] = useState(0);
  const [profile, setProfile] = useState(null);
  const [team, setTeam] = useState([]);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [loading, setLoading] = useState(true);
  const [profileMissing, setProfileMissing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // ── Attendance state ───────────────────────────────────────────
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [attHistory, setAttHistory] = useState([]);
  const [attStatus, setAttStatus] = useState('Present');
  const [attNote, setAttNote] = useState('');
  const [attLoading, setAttLoading] = useState(false);
  const [attError, setAttError] = useState('');
  const [attSuccess, setAttSuccess] = useState('');
  const [elapsed, setElapsed] = useState('');      // live timer string
  const timerRef = useRef(null);

  // ── My Tasks state ─────────────────────────────────────────────
  const [myTasks, setMyTasks] = useState([]);
  const [taskFilter, setTaskFilter] = useState('All');
  const [taskView, setTaskView] = useState('kanban');
  const [taskLoading, setTaskLoading] = useState(false);
  const [taskError, setTaskError] = useState('');
  const [updatingTaskId, setUpdatingTaskId] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [profileRes, teamRes] = await Promise.all([
        axios.get('/api/engineers/me').catch((err) => {
          if (err.response?.status === 404) setProfileMissing(true);
          return null;
        }),
        axios.get('/api/engineers'),
      ]);
      if (profileRes) setProfile(profileRes.data);
      setTeam(teamRes.data);
    } catch {
      setError('Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ── Fetch today's attendance + history on dashboard tab ────────
  const fetchAttendance = useCallback(async () => {
    setAttLoading(true);
    try {
      const { data } = await axios.get('/api/attendance/me?days=14');
      setAttHistory(data);
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayRec = data.find((r) => r.date?.slice(0, 10) === todayStr);
      if (todayRec) {
        setTodayAttendance(todayRec);
        setAttStatus(todayRec.status);
        setAttNote(todayRec.note || '');
      }
    } catch {
      // no profile linked yet — silence
    } finally {
      setAttLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'dashboard') fetchAttendance();
  }, [activeTab, fetchAttendance]);

  // Live elapsed timer — ticks every minute while checked in and not checked out
  useEffect(() => {
    const tick = () => {
      if (!todayAttendance?.checkInTime || todayAttendance?.checkOutTime) {
        setElapsed('');
        return;
      }
      const ms = Date.now() - new Date(todayAttendance.checkInTime).getTime();
      const h  = Math.floor(ms / 3600000);
      const m  = Math.floor((ms % 3600000) / 60000);
      setElapsed(`${h}h ${String(m).padStart(2, '0')}m`);
    };
    tick();
    timerRef.current = setInterval(tick, 60000);
    return () => clearInterval(timerRef.current);
  }, [todayAttendance]);

  const handleCheckIn = async () => {
    setAttError('');
    try {
      const { data } = await axios.post('/api/attendance/checkin', { status: attStatus, note: attNote });
      setTodayAttendance(data);
      setAttSuccess(todayAttendance ? 'Status updated!' : 'Checked in!');
      fetchAttendance();
      setTimeout(() => setAttSuccess(''), 3000);
    } catch (err) {
      setAttError(err.response?.data?.message || 'Failed to update status.');
    }
  };

  const handleCheckOut = async () => {
    setAttError('');
    try {
      const { data } = await axios.post('/api/attendance/checkout');
      setTodayAttendance(data);
      setElapsed('');
      setAttSuccess('Checked out! Have a great day.');
      fetchAttendance();
      setTimeout(() => setAttSuccess(''), 4000);
    } catch (err) {
      setAttError(err.response?.data?.message || 'Failed to check out.');
    }
  };

  const startEdit = () => {
    setEditForm({
      name: profile.name,
      skills: profile.skills.join(', '),
      status: profile.status,
      project: profile.project || '',
    });
    setEditing(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...editForm,
        skills: editForm.skills.split(',').map((s) => s.trim()).filter(Boolean),
      };
      const { data } = await axios.put(`/api/engineers/${profile._id}`, payload);
      setProfile(data);
      setEditing(false);
      setSuccess('Profile updated!');
      setTimeout(() => setSuccess(''), 3000);
      fetchData();
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed.');
    }
  };

  const teammates = team.filter((e) => e._id !== profile?._id);

  // ── My Tasks ───────────────────────────────────────────────────
  const fetchMyTasks = useCallback(async () => {
    if (!profile) return;
    setTaskLoading(true);
    try {
      const { data } = await axios.get(`/api/tasks?engineerId=${profile._id}`);
      setMyTasks(data);
    } catch {
      setTaskError('Failed to load tasks.');
    } finally {
      setTaskLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    if (activeTab === 'tasks') fetchMyTasks();
  }, [activeTab, fetchMyTasks]);

  // Real-time task sync so cards assigned/updated by managers appear live
  useEffect(() => {
    if (!socket || !profile?._id) return;
    const isMine = (t) => (t.assignedTo?._id || t.assignedTo) === profile._id;
    const onCreated = (task) => {
      if (!isMine(task)) return;
      setMyTasks((prev) => (prev.some((t) => t._id === task._id) ? prev : [task, ...prev]));
      toast.info(`New ticket assigned: ${task.ticketNumber}`);
    };
    const onUpdated = (task) => {
      setMyTasks((prev) => {
        const exists = prev.some((t) => t._id === task._id);
        if (isMine(task)) {
          return exists ? prev.map((t) => (t._id === task._id ? task : t)) : [task, ...prev];
        }
        return exists ? prev.filter((t) => t._id !== task._id) : prev;
      });
      setSelectedTask((cur) => (cur && cur._id === task._id ? (isMine(task) ? task : null) : cur));
    };
    const onDeleted = ({ taskId }) => {
      setMyTasks((prev) => prev.filter((t) => t._id !== taskId));
      setSelectedTask((cur) => (cur && cur._id === taskId ? null : cur));
    };
    socket.on('task_created', onCreated);
    socket.on('task_updated', onUpdated);
    socket.on('task_deleted', onDeleted);
    return () => {
      socket.off('task_created', onCreated);
      socket.off('task_updated', onUpdated);
      socket.off('task_deleted', onDeleted);
    };
  }, [socket, profile?._id, toast]);

  const handleStatusChange = async (task, newStatus) => {
    setUpdatingTaskId(task._id);
    setMyTasks((prev) => prev.map((t) => (t._id === task._id ? { ...t, status: newStatus } : t)));
    try {
      const { data } = await axios.put(`/api/tasks/${task._id}`, { status: newStatus });
      setMyTasks((prev) => prev.map((t) => (t._id === task._id ? data : t)));
      toast.success(`${task.ticketNumber} → ${newStatus}`);
    } catch (err) {
      setMyTasks((prev) => prev.map((t) => (t._id === task._id ? task : t)));
      toast.error(err.response?.data?.message || 'Failed to update status.');
      setTaskError(err.response?.data?.message || 'Failed to update status.');
      setTimeout(() => setTaskError(''), 3000);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleTaskUpdatedFromModal = useCallback((updated) => {
    setMyTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
  }, []);

  const myOccupancy = myTasks
    .filter((t) => t.status !== 'Done')
    .reduce((sum, t) => sum + t.estimatedLoad, 0);

  const filteredMyTasks = taskFilter === 'All'
    ? myTasks
    : myTasks.filter((t) => t.status === taskFilter);

  // ── Change password ────────────────────────────────────────────
  const [pwForm, setPwForm]     = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError]   = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    if (pwForm.next !== pwForm.confirm) { setPwError('New passwords do not match.'); return; }
    if (pwForm.next.length < 6)         { setPwError('Password must be at least 6 characters.'); return; }
    try {
      await axios.put('/api/auth/change-password', { currentPassword: pwForm.current, newPassword: pwForm.next });
      setPwSuccess('Password changed successfully!');
      setPwForm({ current: '', next: '', confirm: '' });
      setTimeout(() => setPwSuccess(''), 3000);
    } catch (err) {
      setPwError(err.response?.data?.message || 'Failed to change password.');
    }
  };

  const handleCommandSelect = useCallback(async ({ type, item }) => {
    if (type === 'task') {
      setActiveTab('tasks');
      try {
        const { data } = await axios.get(`/api/tasks/${item._id}`);
        setSelectedTask(data);
      } catch {
        // fallback
      }
    } else if (type === 'engineer') {
      setActiveTab('dashboard');
    } else if (type === 'group') {
      setActiveTab('chat');
    }
  }, []);

  if (loading) {
    return (
      <div className="dashboard">
        <Navbar />
        <div className="loading-screen">Loading your dashboard...</div>
      </div>
    );
  }

  const tabs = [
    { id: 'dashboard', label: 'My Dashboard', icon: '📊' },
    { id: 'tasks',     label: 'My Tasks',     icon: '✓' },
    { id: 'leaves',    label: 'Leave Requests', icon: '🏖' },
    { id: 'payroll',   label: 'Payslips',       icon: '💰' },
    { id: 'chat',      label: 'Team Chat',    icon: '💬', badge: chatUnread },
  ];

  return (
    <div className="dashboard">
      <Navbar tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} onSelectResult={handleCommandSelect} />
      <div className="dashboard-body">
        {/* Always mounted so socket listeners stay alive */}
        <div className={`card chat-card${activeTab !== 'chat' ? ' chat-hidden' : ''}`}>
          <ChatTab socket={socket} onUnreadChange={setChatUnread} />
        </div>

        {/* ── My Tasks tab ── */}
        {activeTab === 'tasks' && (
          <>
            {taskError && <div className="alert alert-error">{taskError}</div>}
            {profile && (
              <div className="card">
                <h2>My Current Occupancy</h2>
                <div style={{ padding: '0.5rem 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ flex: 1 }}><OccupancyBar value={myOccupancy} /></div>
                    <span className={`occ-pct-chip ${myOccupancy >= 90 ? 'occ-chip-danger' : myOccupancy >= 70 ? 'occ-chip-warning' : 'occ-chip-ok'}`}>
                      {myOccupancy}% occupied
                    </span>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: '#718096', marginTop: '0.5rem' }}>
                    Based on active (non-Done) tasks. Free capacity: {Math.max(0, 100 - myOccupancy)}%
                  </p>
                </div>
              </div>
            )}
            <div className="card">
              <div className="card-head-inline">
                <h2>My Tasks ({myTasks.length})</h2>
                <div className="view-toggle">
                  <button
                    type="button"
                    className={`view-toggle-btn ${taskView === 'kanban' ? 'active' : ''}`}
                    onClick={() => setTaskView('kanban')}
                  >
                    ▦ Board
                  </button>
                  <button
                    type="button"
                    className={`view-toggle-btn ${taskView === 'table' ? 'active' : ''}`}
                    onClick={() => setTaskView('table')}
                  >
                    ≡ Table
                  </button>
                </div>
              </div>
              {taskView === 'table' && (
                <div className="filter-row" style={{ padding: '0.75rem 0 0' }}>
                  {['All', 'Todo', 'In Progress', 'In Review', 'Done', 'Blocked'].map((f) => (
                    <button key={f} className={`filter-btn ${taskFilter === f ? 'active' : ''}`} onClick={() => setTaskFilter(f)}>
                      {f}<span className="filter-count">{f === 'All' ? myTasks.length : myTasks.filter((t) => t.status === f).length}</span>
                    </button>
                  ))}
                </div>
              )}
              {taskLoading ? (
                <p className="state-message">Loading tasks...</p>
              ) : taskView === 'kanban' ? (
                <div style={{ marginTop: '0.75rem' }}>
                  <TaskKanban
                    tasks={myTasks}
                    onStatusChange={handleStatusChange}
                    onOpenTask={(t) => setSelectedTask(t)}
                    showEngineer={false}
                  />
                </div>
              ) : filteredMyTasks.length === 0 ? (
                <p className="state-message">No tasks found.</p>
              ) : (
                <div className="table-wrapper" style={{ marginTop: '0.5rem' }}>
                  <table>
                    <thead><tr><th>Ticket</th><th>Title</th><th>Priority</th><th>Load</th><th>Due</th><th>Status</th></tr></thead>
                    <tbody>
                      {filteredMyTasks.map((task) => (
                        <tr key={task._id} className="row-clickable" onClick={() => setSelectedTask(task)}>
                          <td><span className="ticket-badge">{task.ticketNumber}</span></td>
                          <td>
                            <div className="task-title">{task.title}</div>
                            {task.description && <div className="task-desc">{task.description}</div>}
                          </td>
                          <td><span className={`priority-badge priority-${task.priority.toLowerCase()}`}>{task.priority}</span></td>
                          <td><span className="load-badge">{task.estimatedLoad}%</span></td>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--text-2)', fontSize: '0.82rem' }}>
                            {task.dueDate ? new Date(task.dueDate).toLocaleDateString() : <span style={{ color: 'var(--text-3)' }}>—</span>}
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <select className="status-select" value={task.status} disabled={updatingTaskId === task._id}
                              onChange={(e) => handleStatusChange(task, e.target.value)}>
                              {['Todo', 'In Progress', 'In Review', 'Done', 'Blocked'].map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Leave Requests tab ── */}
        {activeTab === 'leaves' && <LeavesTab />}

        {/* ── Payslips tab ── */}
        {activeTab === 'payroll' && <PayrollTab />}

        {activeTab === 'dashboard' && (
          <>
            {error   && <div className="alert alert-error">{error}</div>}
            {success && <div className="alert alert-success">{success}</div>}

            {profileMissing ? (
              <div className="card profile-missing">
                <div className="profile-missing-icon">&#128100;</div>
                <h3>No engineer profile linked</h3>
                <p>Your account (<strong>{user?.email}</strong>) is not linked to an engineer record.<br />Ask your manager to add you with this email address.</p>
              </div>
            ) : profile ? (
              <>
                {/* Profile hero */}
                <div className="card profile-hero">
                  <div className="profile-hero-left">
                    <div className="profile-avatar-lg">
                      {profile.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}
                    </div>
                    <div>
                      <h2 className="profile-name">{profile.name}</h2>
                      <p className="profile-email">{profile.email}</p>
                      <div className="profile-badges">
                        <span className="role-badge">{profile.role} Engineer</span>
                        <span className={`status-badge ${STATUS_CLASS[profile.status]}`}>{profile.status}</span>
                        {todayAttendance && (
                          <span className={`att-badge ${ATT_BADGE_CLASS[todayAttendance.status]}`}>
                            {ATTENDANCE_OPTIONS.find((o) => o.value === todayAttendance.status)?.icon} {todayAttendance.status}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button className="btn btn-secondary" onClick={startEdit}>Edit Profile</button>
                </div>

                {/* Info cards row */}
                <div className="info-cards-row">
                  <div className="info-card">
                    <span className="info-card-label">Experience</span>
                    <span className="info-card-value">{profile.experience} yr{profile.experience !== 1 ? 's' : ''}</span>
                  </div>
                  <div className="info-card">
                    <span className="info-card-label">Current Project</span>
                    <span className="info-card-value">{profile.project || '—'}</span>
                  </div>
                  <div className="info-card">
                    <span className="info-card-label">Skills</span>
                    <div className="skills-list" style={{ marginTop: '0.25rem' }}>
                      {profile.skills.length > 0
                        ? profile.skills.map((s) => <span key={s} className="skill-tag">{s}</span>)
                        : <span style={{ color: '#a0aec0', fontSize: '0.82rem' }}>None added</span>}
                    </div>
                  </div>
                </div>

                {/* ── Today's Status / Check-in ── */}
                <div className="card">
                  <h2>Today's Status</h2>
                  {attError   && <div className="alert alert-error"   style={{ marginBottom: '1rem' }}>{attError}</div>}
                  {attSuccess && <div className="alert alert-success" style={{ marginBottom: '1rem' }}>{attSuccess}</div>}

                  {attLoading ? <p className="state-message" style={{ padding: '1rem' }}>Loading...</p> : (
                    <>
                      {todayAttendance && (
                        <div className="att-checkin-info">
                          <span>
                            Checked in at <strong>{new Date(todayAttendance.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                          </span>
                          <span className={`att-badge ${ATT_BADGE_CLASS[todayAttendance.status]}`}>
                            {ATTENDANCE_OPTIONS.find((o) => o.value === todayAttendance.status)?.icon} {todayAttendance.status}
                          </span>
                          {todayAttendance.checkOutTime ? (
                            <span className="att-hours-chip att-hours-done">
                              ✓ {fmtDuration(todayAttendance.checkInTime, todayAttendance.checkOutTime)} worked
                            </span>
                          ) : elapsed ? (
                            <span className="att-hours-chip att-hours-live">
                              ⏱ {elapsed} elapsed
                            </span>
                          ) : null}
                          {todayAttendance.checkOutTime && (
                            <span style={{ fontSize: '0.78rem', color: '#718096' }}>
                              Checked out at <strong>{new Date(todayAttendance.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                            </span>
                          )}
                        </div>
                      )}

                      <div className="att-options-grid">
                        {ATTENDANCE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`att-option-btn ${attStatus === opt.value ? 'selected' : ''}`}
                            onClick={() => setAttStatus(opt.value)}
                            disabled={!!todayAttendance?.checkOutTime}
                          >
                            <span className="att-option-icon">{opt.icon}</span>
                            <span className="att-option-label">{opt.label}</span>
                            <span className="att-option-desc">{opt.desc}</span>
                          </button>
                        ))}
                      </div>

                      <div className="att-note-row">
                        <input
                          type="text"
                          className="att-note-input"
                          value={attNote}
                          onChange={(e) => setAttNote(e.target.value)}
                          placeholder="Add a note (optional) — e.g. Doctor's appointment"
                          disabled={!!todayAttendance?.checkOutTime}
                        />
                        {!todayAttendance?.checkOutTime && (
                          <button className="btn btn-primary" onClick={handleCheckIn}>
                            {todayAttendance ? 'Update Status' : 'Check In'}
                          </button>
                        )}
                        {todayAttendance?.checkInTime && !todayAttendance?.checkOutTime && (
                          <button className="btn btn-checkout" onClick={handleCheckOut}>
                            Check Out
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* ── Last 14 days mini history ── */}
                {attHistory.length > 0 && (
                  <div className="card">
                    <h2>Attendance History (last 14 days)</h2>
                    <div className="att-history-list">
                      {attHistory.map((rec) => (
                        <div key={rec._id} className="att-history-row">
                          <span className="att-history-date">
                            {new Date(rec.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                          </span>
                          <span className={`att-badge ${ATT_BADGE_CLASS[rec.status]}`}>
                            {ATTENDANCE_OPTIONS.find((o) => o.value === rec.status)?.icon} {rec.status}
                          </span>
                          {rec.checkInTime && (
                            <span className="att-history-time">
                              {new Date(rec.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              {rec.checkOutTime && ` → ${new Date(rec.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                            </span>
                          )}
                          {rec.checkInTime && (
                            <span className="att-hours-chip att-hours-done" style={{ fontSize: '0.7rem' }}>
                              {fmtDuration(rec.checkInTime, rec.checkOutTime || (rec.date?.slice(0,10) === new Date().toISOString().slice(0,10) ? undefined : null))}
                              {!rec.checkOutTime && rec.date?.slice(0,10) === new Date().toISOString().slice(0,10) ? ' (ongoing)' : rec.checkOutTime ? ' worked' : ''}
                            </span>
                          )}
                          {rec.note && <span className="att-history-note">{rec.note}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Edit form */}
                {editing && (
                  <div className="card">
                    <h2>Edit My Profile</h2>
                    <form onSubmit={handleSave}>
                      <div className="form-grid">
                        <div className="form-group">
                          <label htmlFor="edit-name">Name</label>
                          <input id="edit-name" value={editForm.name}
                            onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} required />
                        </div>
                        <div className="form-group">
                          <label htmlFor="edit-status">Work Status</label>
                          <select id="edit-status" value={editForm.status}
                            onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}>
                            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                        <div className="form-group">
                          <label htmlFor="edit-project">Current Project</label>
                          <input id="edit-project" value={editForm.project}
                            onChange={(e) => setEditForm((p) => ({ ...p, project: e.target.value }))}
                            placeholder="Project name" />
                        </div>
                        <div className="form-group full-width">
                          <label htmlFor="edit-skills">Skills</label>
                          <input id="edit-skills" value={editForm.skills}
                            onChange={(e) => setEditForm((p) => ({ ...p, skills: e.target.value }))}
                            placeholder="React, Node.js, TypeScript" />
                          <span className="form-hint">Comma-separated</span>
                        </div>
                      </div>
                      <div className="form-actions">
                        <button type="submit" className="btn btn-primary">Save Changes</button>
                        <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
                      </div>
                    </form>
                  </div>
                )}
              </>
            ) : null}

            {/* Change Password */}
            <div className="card">
              <h2>Change Password</h2>
              {pwError   && <div className="alert alert-error"   style={{ marginBottom: '1rem' }}>{pwError}</div>}
              {pwSuccess && <div className="alert alert-success" style={{ marginBottom: '1rem' }}>{pwSuccess}</div>}
              <form onSubmit={handleChangePassword}>
                <div className="form-grid">
                  <div className="form-group">
                    <label htmlFor="pw-current">Current Password</label>
                    <input id="pw-current" type="password" value={pwForm.current}
                      onChange={(e) => setPwForm((p) => ({ ...p, current: e.target.value }))}
                      placeholder="••••••••" required />
                  </div>
                  <div className="form-group" />
                  <div className="form-group">
                    <label htmlFor="pw-new">New Password</label>
                    <input id="pw-new" type="password" value={pwForm.next}
                      onChange={(e) => setPwForm((p) => ({ ...p, next: e.target.value }))}
                      placeholder="Min. 6 characters" required />
                  </div>
                  <div className="form-group">
                    <label htmlFor="pw-confirm">Confirm New Password</label>
                    <input id="pw-confirm" type="password" value={pwForm.confirm}
                      onChange={(e) => setPwForm((p) => ({ ...p, confirm: e.target.value }))}
                      placeholder="Repeat new password" required />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn btn-primary">Update Password</button>
                </div>
              </form>
            </div>

            {/* Team */}
            <div className="card">
              <h2>Team ({teammates.length})</h2>
              {teammates.length === 0 ? (
                <p className="state-message">No other engineers in the roster yet.</p>
              ) : (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr><th>Engineer</th><th>Role</th><th>Skills</th><th>Work Status</th><th>Project</th></tr>
                    </thead>
                    <tbody>
                      {teammates.map((eng) => (
                        <tr key={eng._id}>
                          <td>
                            <div className="eng-name">{eng.name}</div>
                            <div className="eng-email">{eng.email}</div>
                          </td>
                          <td><span className="role-badge">{eng.role}</span></td>
                          <td>
                            <div className="skills-list">
                              {eng.skills.length > 0
                                ? eng.skills.map((s) => <span key={s} className="skill-tag">{s}</span>)
                                : <span style={{ color: '#a0aec0', fontSize: '0.82rem' }}>—</span>}
                            </div>
                          </td>
                          <td><span className={`status-badge ${STATUS_CLASS[eng.status]}`}>{eng.status}</span></td>
                          <td>{eng.project || <span style={{ color: '#a0aec0' }}>—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          socket={socket}
          canManage={false}
          onClose={() => setSelectedTask(null)}
          onTaskUpdated={handleTaskUpdatedFromModal}
        />
      )}
    </div>
  );
}
