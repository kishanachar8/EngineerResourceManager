import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import Navbar from '../components/Navbar';
import EngineerForm from '../components/EngineerForm';
import EngineerList from '../components/EngineerList';
import TaskForm, { EMPTY_FORM as EMPTY_TASK_FORM } from '../components/TaskForm';
import TaskList, { OccupancyBar } from '../components/TaskList';
import ChatTab from '../components/ChatTab';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

function fmtDuration(from, to) {
  if (!from) return '—';
  const ms = (to ? new Date(to) : new Date()) - new Date(from);
  if (ms < 0) return '—';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

const EMPTY_ENG_FORM = {
  name: '', email: '', role: '', skills: '',
  experience: '', status: 'Available', project: '',
};

const EMPTY_ACC_FORM = { name: '', email: '', password: '', role: 'engineer' };

const buildPayload = (form) => ({
  ...form,
  skills: form.skills.split(',').map((s) => s.trim()).filter(Boolean),
  experience: Number(form.experience),
});

export default function ManagerDashboard() {
  const { user, createAccount } = useAuth();
  const { socket } = useSocket();
  const isAdmin = user?.role === 'admin';
  const [chatUnread, setChatUnread] = useState(0);
  const [activeTab, setActiveTab] = useState('engineers');

  // ── Engineers tab state ────────────────────────────────────────
  const [engineers, setEngineers] = useState([]);
  const [formData, setFormData] = useState(EMPTY_ENG_FORM);
  const [editingId, setEditingId] = useState(null);
  const [engLoading, setEngLoading] = useState(false);
  const [filter, setFilter] = useState('All');

  // ── Accounts tab state ─────────────────────────────────────────
  const [users, setUsers] = useState([]);
  const [accForm, setAccForm] = useState(EMPTY_ACC_FORM);
  const [accLoading, setAccLoading] = useState(false);
  const [resettingId, setResettingId] = useState(null);
  const [resetPass, setResetPass] = useState('');

  // ── Tasks tab state ────────────────────────────────────────────
  const [tasks, setTasks] = useState([]);
  const [occupancy, setOccupancy] = useState([]);
  const [taskForm, setTaskForm] = useState(EMPTY_TASK_FORM);
  const [editingTaskId, setEditingTaskId] = useState(null);

  // ── Attendance tab state ───────────────────────────────────────
  const [attBoard, setAttBoard] = useState([]);       // today's board
  const [attHistory, setAttHistory] = useState([]);   // filtered history
  const [attLoading, setAttLoading] = useState(false);
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attEngFilter, setAttEngFilter] = useState('');
  const [, forceTickAtt] = useState(0);               // minute-tick for live timers
  const attTickRef = useRef(null);
  const [taskFilter, setTaskFilter] = useState('All');
  const [taskLoading, setTaskLoading] = useState(false);

  // ── Shared alerts ──────────────────────────────────────────────
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const notify = (msg) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 3000);
  };

  const showError = (msg) => {
    setError(msg);
    setTimeout(() => setError(''), 4000);
  };

  // ── Engineers ──────────────────────────────────────────────────
  const fetchEngineers = useCallback(async () => {
    setEngLoading(true);
    try {
      const { data } = await axios.get('/api/engineers');
      setEngineers(data);
    } catch {
      showError('Failed to fetch engineers.');
    } finally {
      setEngLoading(false);
    }
  }, []);

  useEffect(() => { fetchEngineers(); }, [fetchEngineers]);

  const handleEngSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (editingId) {
        await axios.put(`/api/engineers/${editingId}`, buildPayload(formData));
        notify('Engineer updated.');
      } else {
        await axios.post('/api/engineers', buildPayload(formData));
        notify('Engineer added.');
      }
      setFormData(EMPTY_ENG_FORM);
      setEditingId(null);
      fetchEngineers();
    } catch (err) {
      showError(err.response?.data?.message || 'An error occurred.');
    }
  };

  const handleEdit = (engineer) => {
    setEditingId(engineer._id);
    setFormData({
      name: engineer.name,
      email: engineer.email,
      role: engineer.role,
      skills: engineer.skills.join(', '),
      experience: engineer.experience,
      status: engineer.status,
      project: engineer.project || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Remove this engineer?')) return;
    try {
      await axios.delete(`/api/engineers/${id}`);
      notify('Engineer removed.');
      fetchEngineers();
    } catch {
      showError('Failed to remove engineer.');
    }
  };

  const handleEngCancel = () => {
    setEditingId(null);
    setFormData(EMPTY_ENG_FORM);
    setError('');
  };

  const stats = {
    total: engineers.length,
    available: engineers.filter((e) => e.status === 'Available').length,
    allocated: engineers.filter((e) => e.status === 'Allocated').length,
    onLeave: engineers.filter((e) => e.status === 'On Leave').length,
  };

  const roleBreakdown = engineers.reduce((acc, e) => {
    acc[e.role] = (acc[e.role] || 0) + 1;
    return acc;
  }, {});

  const filtered = filter === 'All' ? engineers : engineers.filter((e) => e.status === filter);

  // ── Tasks ─────────────────────────────────────────────────────
  const fetchTasks = useCallback(async () => {
    setTaskLoading(true);
    try {
      const [tasksRes, occRes] = await Promise.all([
        axios.get('/api/tasks'),
        axios.get('/api/tasks/occupancy'),
      ]);
      setTasks(tasksRes.data);
      setOccupancy(occRes.data);
    } catch {
      showError('Failed to fetch tasks.');
    } finally {
      setTaskLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'tasks') fetchTasks();
  }, [activeTab, fetchTasks]);

  const handleTaskSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...taskForm,
        estimatedLoad: Number(taskForm.estimatedLoad),
        dueDate: taskForm.dueDate || undefined,
      };
      if (editingTaskId) {
        await axios.put(`/api/tasks/${editingTaskId}`, payload);
        notify('Task updated.');
      } else {
        await axios.post('/api/tasks', payload);
        notify('Task assigned.');
      }
      setTaskForm(EMPTY_TASK_FORM);
      setEditingTaskId(null);
      fetchTasks();
    } catch (err) {
      showError(err.response?.data?.message || 'An error occurred.');
    }
  };

  const handleTaskEdit = (task) => {
    setEditingTaskId(task._id);
    setTaskForm({
      title: task.title,
      description: task.description || '',
      assignedTo: task.assignedTo?._id || '',
      priority: task.priority,
      estimatedLoad: task.estimatedLoad,
      dueDate: task.dueDate ? task.dueDate.slice(0, 10) : '',
      status: task.status,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTaskDelete = async (id) => {
    if (!window.confirm('Delete this task?')) return;
    try {
      await axios.delete(`/api/tasks/${id}`);
      notify('Task deleted.');
      fetchTasks();
    } catch {
      showError('Failed to delete task.');
    }
  };

  const handleTaskCancel = () => {
    setEditingTaskId(null);
    setTaskForm(EMPTY_TASK_FORM);
    setError('');
  };

  const filteredTasks = taskFilter === 'All'
    ? tasks
    : tasks.filter((t) => t.status === taskFilter);

  // ── User Accounts ──────────────────────────────────────────────
  const fetchUsers = useCallback(async () => {
    setAccLoading(true);
    try {
      const { data } = await axios.get('/api/auth/users');
      setUsers(data);
    } catch {
      showError('Failed to fetch user accounts.');
    } finally {
      setAccLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'accounts') fetchUsers();
  }, [activeTab, fetchUsers]);

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await createAccount(accForm);
      notify(`Account created for ${accForm.name}.`);
      setAccForm(EMPTY_ACC_FORM);
      fetchUsers();
    } catch (err) {
      showError(err.response?.data?.message || 'Failed to create account.');
    }
  };

  const handleResetPassword = async (userId) => {
    if (!resetPass || resetPass.length < 6) {
      showError('Password must be at least 6 characters.');
      return;
    }
    try {
      await axios.put(`/api/auth/reset-password/${userId}`, { newPassword: resetPass });
      notify('Password reset successfully.');
      setResettingId(null);
      setResetPass('');
    } catch (err) {
      showError(err.response?.data?.message || 'Reset failed.');
    }
  };

  const handleDeleteUser = async (userId, userName) => {
    if (!window.confirm(`Delete account for "${userName}"? This cannot be undone.`)) return;
    try {
      await axios.delete(`/api/auth/users/${userId}`);
      notify(`Account for ${userName} deleted.`);
      fetchUsers();
    } catch (err) {
      showError(err.response?.data?.message || 'Failed to delete account.');
    }
  };

  // ── Attendance ─────────────────────────────────────────────────
  const fetchAttendanceToday = useCallback(async () => {
    setAttLoading(true);
    try {
      const { data } = await axios.get('/api/attendance/today');
      setAttBoard(data);
    } catch {
      showError('Failed to fetch attendance.');
    } finally {
      setAttLoading(false);
    }
  }, []);

  const fetchAttendanceHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (attFrom) params.set('from', attFrom);
      if (attTo)   params.set('to',   attTo);
      if (attEngFilter) params.set('engineerId', attEngFilter);
      const { data } = await axios.get(`/api/attendance?${params}`);
      setAttHistory(data);
    } catch {
      showError('Failed to fetch attendance history.');
    }
  }, [attFrom, attTo, attEngFilter]);

  useEffect(() => {
    if (activeTab === 'attendance') {
      fetchAttendanceToday();
      fetchAttendanceHistory();
      // tick every 60s so live "elapsed" durations refresh
      attTickRef.current = setInterval(() => forceTickAtt((n) => n + 1), 60000);
    } else {
      clearInterval(attTickRef.current);
    }
    return () => clearInterval(attTickRef.current);
  }, [activeTab, fetchAttendanceToday, fetchAttendanceHistory]);

  const ATT_OPTIONS = [
    { value: 'Present',     icon: '🟢' },
    { value: 'WFH',         icon: '🏠' },
    { value: 'Half Day',    icon: '🕐' },
    { value: 'Sick Leave',  icon: '🤒' },
    { value: 'OOO',         icon: '✈️' },
    { value: 'On Vacation', icon: '🌴' },
  ];

  const ATT_BADGE_CLASS = {
    'Present':     'att-present',
    'WFH':         'att-wfh',
    'Half Day':    'att-halfday',
    'Sick Leave':  'att-sick',
    'OOO':         'att-ooo',
    'On Vacation': 'att-vacation',
  };

  const boardStats = {
    present:   attBoard.filter((r) => r.attendance?.status === 'Present').length,
    wfh:       attBoard.filter((r) => r.attendance?.status === 'WFH').length,
    leave:     attBoard.filter((r) => ['Sick Leave', 'OOO', 'On Vacation', 'Half Day'].includes(r.attendance?.status)).length,
    notIn:     attBoard.filter((r) => !r.attendance).length,
  };

  const tabs = [
    { id: 'engineers',  label: 'Engineers',    icon: '⚙' },
    { id: 'tasks',      label: 'Tasks',        icon: '✓' },
    { id: 'attendance', label: 'Attendance',   icon: '📅' },
    { id: 'accounts',  label: 'User Accounts', icon: '👤' },
    { id: 'chat',      label: 'Team Chat',    icon: '💬', badge: chatUnread },
  ];

  return (
    <div className="dashboard">
      <Navbar tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} />
      <div className="dashboard-body">
        {error && <div className="alert alert-error">{error}</div>}
        {success && <div className="alert alert-success">{success}</div>}

        {/* ── Engineers tab ── */}
        {activeTab === 'engineers' && (
          <>
            <div className="stats-row">
              <div className="stat-card">
                <span className="stat-value">{stats.total}</span>
                <span className="stat-label">Total Engineers</span>
              </div>
              <div className="stat-card stat-available">
                <span className="stat-value">{stats.available}</span>
                <span className="stat-label">Available</span>
              </div>
              <div className="stat-card stat-allocated">
                <span className="stat-value">{stats.allocated}</span>
                <span className="stat-label">Allocated</span>
              </div>
              <div className="stat-card stat-leave">
                <span className="stat-value">{stats.onLeave}</span>
                <span className="stat-label">On Leave</span>
              </div>
            </div>

            {Object.keys(roleBreakdown).length > 0 && (
              <div className="card">
                <h2>Team Breakdown by Role</h2>
                <div className="role-breakdown">
                  {Object.entries(roleBreakdown).map(([role, count]) => (
                    <div key={role} className="breakdown-item">
                      <span className="role-badge">{role}</span>
                      <div className="breakdown-bar-wrap">
                        <div className="breakdown-bar" style={{ width: `${(count / stats.total) * 100}%` }} />
                      </div>
                      <span className="breakdown-count">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <EngineerForm
              formData={formData}
              setFormData={setFormData}
              onSubmit={handleEngSubmit}
              onCancel={handleEngCancel}
              isEditing={!!editingId}
            />

            <div className="filter-row">
              {['All', 'Available', 'Allocated', 'On Leave'].map((f) => (
                <button
                  key={f}
                  className={`filter-btn ${filter === f ? 'active' : ''}`}
                  onClick={() => setFilter(f)}
                >
                  {f}
                  <span className="filter-count">
                    {f === 'All' ? engineers.length : engineers.filter((e) => e.status === f).length}
                  </span>
                </button>
              ))}
            </div>

            <EngineerList
              engineers={filtered}
              loading={engLoading}
              onEdit={handleEdit}
              onDelete={handleDelete}
            />
          </>
        )}

        {/* ── Tasks tab ── */}
        {activeTab === 'tasks' && (
          <>
            {/* Engineer occupancy overview */}
            <div className="card">
              <h2>Engineer Occupancy</h2>
              {occupancy.length === 0 ? (
                <p className="state-message">No engineers found.</p>
              ) : (
                <div className="occupancy-grid">
                  {occupancy.map((eng) => (
                    <div key={eng._id} className="occupancy-card">
                      <div className="occ-card-header">
                        <div className="profile-avatar-lg occ-avatar">{eng.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}</div>
                        <div>
                          <div className="eng-name">{eng.name}</div>
                          <div className="eng-email">{eng.role}</div>
                        </div>
                        <span className={`occ-pct-chip ${eng.occupancy >= 90 ? 'occ-chip-danger' : eng.occupancy >= 70 ? 'occ-chip-warning' : 'occ-chip-ok'}`}>
                          {eng.occupancy}%
                        </span>
                      </div>
                      <OccupancyBar value={eng.occupancy} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <TaskForm
              formData={taskForm}
              setFormData={setTaskForm}
              onSubmit={handleTaskSubmit}
              onCancel={handleTaskCancel}
              isEditing={!!editingTaskId}
              engineers={engineers}
              occupancy={occupancy}
            />

            <div className="card">
              <h2>All Tasks ({tasks.length})</h2>
              <div className="filter-row" style={{ padding: '0.75rem 1.25rem 0' }}>
                {['All', 'Todo', 'In Progress', 'In Review', 'Done', 'Blocked'].map((f) => (
                  <button
                    key={f}
                    className={`filter-btn ${taskFilter === f ? 'active' : ''}`}
                    onClick={() => setTaskFilter(f)}
                  >
                    {f}
                    <span className="filter-count">
                      {f === 'All' ? tasks.length : tasks.filter((t) => t.status === f).length}
                    </span>
                  </button>
                ))}
              </div>
              <div style={{ padding: '0.75rem 0 0' }}>
                <TaskList
                  tasks={filteredTasks}
                  loading={taskLoading}
                  onEdit={handleTaskEdit}
                  onDelete={handleTaskDelete}
                  showEngineer
                />
              </div>
            </div>
          </>
        )}

        {/* ── Attendance tab ── */}
        {activeTab === 'attendance' && (
          <>
            {/* Today's stats */}
            <div className="stats-row" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
              <div className="stat-card stat-available">
                <span className="stat-value">{boardStats.present}</span>
                <span className="stat-label">🟢 Present</span>
              </div>
              <div className="stat-card stat-allocated">
                <span className="stat-value">{boardStats.wfh}</span>
                <span className="stat-label">🏠 WFH</span>
              </div>
              <div className="stat-card stat-leave">
                <span className="stat-value">{boardStats.leave}</span>
                <span className="stat-label">🤒 On Leave / OOO</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{boardStats.notIn}</span>
                <span className="stat-label">⏳ Not Checked In</span>
              </div>
            </div>

            {/* Today's board */}
            <div className="card">
              <h2>Today's Attendance — {new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</h2>
              {attLoading ? (
                <p className="state-message">Loading...</p>
              ) : attBoard.length === 0 ? (
                <p className="state-message">No engineers found.</p>
              ) : (
                <div className="att-board-grid">
                  {attBoard.map(({ engineer: eng, attendance: att }) => (
                    <div key={eng._id} className={`att-board-card ${att ? ATT_BADGE_CLASS[att.status] + '-card' : 'att-not-in-card'}`}>
                      <div className="att-board-avatar">
                        {eng.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}
                      </div>
                      <div className="att-board-info">
                        <div className="att-board-name">{eng.name}</div>
                        <div className="att-board-role">{eng.role}</div>
                        {att ? (
                          <>
                            <span className={`att-badge ${ATT_BADGE_CLASS[att.status]}`}>
                              {ATT_OPTIONS.find((o) => o.value === att.status)?.icon} {att.status}
                            </span>
                            <div className="att-board-meta">
                              {att.checkInTime && (
                                <span>
                                  In: {new Date(att.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  {att.checkOutTime && ` · Out: ${new Date(att.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                                </span>
                              )}
                              {att.checkInTime && (
                                <span className={`att-hours-chip ${att.checkOutTime ? 'att-hours-done' : 'att-hours-live'}`}>
                                  {att.checkOutTime ? '✓' : '⏱'} {fmtDuration(att.checkInTime, att.checkOutTime || undefined)}
                                  {!att.checkOutTime ? ' (live)' : ' worked'}
                                </span>
                              )}
                              {att.note && <span className="att-board-note">"{att.note}"</span>}
                            </div>
                          </>
                        ) : (
                          <span className="att-badge att-not-in">⏳ Not checked in</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* History / filter */}
            <div className="card">
              <h2>Attendance History</h2>
              <div className="att-filter-row">
                <div className="form-group" style={{ flex: 1 }}>
                  <label>From</label>
                  <input type="date" value={attFrom} onChange={(e) => setAttFrom(e.target.value)} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>To</label>
                  <input type="date" value={attTo} onChange={(e) => setAttTo(e.target.value)} />
                </div>
                <div className="form-group" style={{ flex: 2 }}>
                  <label>Engineer</label>
                  <select value={attEngFilter} onChange={(e) => setAttEngFilter(e.target.value)}>
                    <option value="">All Engineers</option>
                    {engineers.map((e) => (
                      <option key={e._id} value={e._id}>{e.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group" style={{ justifyContent: 'flex-end' }}>
                  <label style={{ visibility: 'hidden' }}>Search</label>
                  <button className="btn btn-primary" onClick={fetchAttendanceHistory}>Search</button>
                </div>
              </div>

              {attHistory.length === 0 ? (
                <p className="state-message">No records found. Select a date range and click Search.</p>
              ) : (
                <div className="table-wrapper" style={{ marginTop: '0.5rem' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Engineer</th>
                        <th>Date</th>
                        <th>Status</th>
                        <th>Check-in</th>
                        <th>Check-out</th>
                        <th>Hours Worked</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attHistory.map((rec) => {
                        const isToday = rec.date?.slice(0,10) === new Date().toISOString().slice(0,10);
                        const hoursStr = rec.checkInTime
                          ? fmtDuration(rec.checkInTime, rec.checkOutTime || (isToday ? undefined : null))
                          : '—';
                        const isLive = rec.checkInTime && !rec.checkOutTime && isToday;
                        return (
                          <tr key={rec._id}>
                            <td>
                              <div className="eng-name">{rec.engineer?.name}</div>
                              <div className="eng-email">{rec.engineer?.role}</div>
                            </td>
                            <td style={{ whiteSpace: 'nowrap', fontSize: '0.85rem' }}>
                              {new Date(rec.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                            </td>
                            <td>
                              <span className={`att-badge ${ATT_BADGE_CLASS[rec.status]}`}>
                                {ATT_OPTIONS.find((o) => o.value === rec.status)?.icon} {rec.status}
                              </span>
                            </td>
                            <td style={{ fontSize: '0.82rem', color: '#718096', whiteSpace: 'nowrap' }}>
                              {rec.checkInTime
                                ? new Date(rec.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                : <span style={{ color: '#a0aec0' }}>—</span>}
                            </td>
                            <td style={{ fontSize: '0.82rem', color: '#718096', whiteSpace: 'nowrap' }}>
                              {rec.checkOutTime
                                ? new Date(rec.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                : isLive
                                  ? <span style={{ color: '#a0aec0', fontStyle: 'italic' }}>Still working</span>
                                  : <span style={{ color: '#a0aec0' }}>—</span>}
                            </td>
                            <td>
                              {rec.checkInTime ? (
                                <span className={`att-hours-chip ${isLive ? 'att-hours-live' : 'att-hours-done'}`}>
                                  {isLive ? '⏱' : '✓'} {hoursStr}{isLive ? '' : ''}
                                </span>
                              ) : <span style={{ color: '#a0aec0', fontSize: '0.82rem' }}>—</span>}
                            </td>
                            <td style={{ fontSize: '0.82rem', color: '#718096', maxWidth: '180px' }}>
                              {rec.note || <span style={{ color: '#a0aec0' }}>—</span>}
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
        )}

        {/* ── User Accounts tab ── */}
        {activeTab === 'accounts' && (
          <>
            {/* Create account form */}
            <div className="card">
              <h2>Create New Account</h2>
              <form onSubmit={handleCreateAccount}>
                <div className="form-grid">
                  <div className="form-group">
                    <label htmlFor="acc-name">Full Name</label>
                    <input
                      id="acc-name"
                      type="text"
                      value={accForm.name}
                      onChange={(e) => setAccForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Jane Smith"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="acc-email">Email</label>
                    <input
                      id="acc-email"
                      type="email"
                      value={accForm.email}
                      onChange={(e) => setAccForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="jane@company.com"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="acc-role">Role</label>
                    <select
                      id="acc-role"
                      value={accForm.role}
                      onChange={(e) => setAccForm((p) => ({ ...p, role: e.target.value }))}
                    >
                      <option value="engineer">Engineer</option>
                      {isAdmin && <option value="manager">Manager</option>}
                      {isAdmin && <option value="admin">Admin</option>}
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="acc-password">Initial Password</label>
                    <input
                      id="acc-password"
                      type="password"
                      value={accForm.password}
                      onChange={(e) => setAccForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder="Min. 6 characters"
                      minLength={6}
                      required
                    />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn btn-primary">Create Account</button>
                </div>
              </form>
            </div>

            {/* Users list */}
            <div className="card">
              <h2>All Accounts ({users.length})</h2>
              {accLoading ? (
                <p className="state-message">Loading accounts...</p>
              ) : users.length === 0 ? (
                <p className="state-message">No accounts yet.</p>
              ) : (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Joined</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => (
                        <tr key={u._id}>
                          <td className="eng-name">{u.name}</td>
                          <td style={{ color: '#718096', fontSize: '0.88rem' }}>{u.email}</td>
                          <td>
                            <span className={`acc-role-badge ${u.role}`}>{u.role}</span>
                          </td>
                          <td style={{ color: '#a0aec0', fontSize: '0.82rem' }}>
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>
                          <td>
                            <div className="td-actions">
                              {/* Reset password: admin → anyone; manager → engineers only */}
                              {(isAdmin || u.role === 'engineer') && (
                                resettingId === u._id ? (
                                  <div className="inline-reset">
                                    <input
                                      type="password"
                                      value={resetPass}
                                      onChange={(e) => setResetPass(e.target.value)}
                                      placeholder="New password (min 6)"
                                      className="reset-input"
                                      autoFocus
                                    />
                                    <button
                                      className="btn btn-primary btn-sm"
                                      onClick={() => handleResetPassword(u._id)}
                                    >
                                      Set
                                    </button>
                                    <button
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => { setResettingId(null); setResetPass(''); }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    className="btn btn-reset"
                                    onClick={() => { setResettingId(u._id); setResetPass(''); }}
                                  >
                                    Reset Password
                                  </button>
                                )
                              )}
                              {/* Delete: admin only, cannot delete own account */}
                              {isAdmin && u._id !== user?.id && (
                                <button
                                  className="btn btn-delete"
                                  onClick={() => handleDeleteUser(u._id, u.name)}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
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
        {/* ── Chat tab — always mounted so socket listeners stay alive ── */}
        <div className={`card chat-card${activeTab !== 'chat' ? ' chat-hidden' : ''}`}>
          <ChatTab socket={socket} onUnreadChange={setChatUnread} />
        </div>
      </div>
    </div>
  );
}
