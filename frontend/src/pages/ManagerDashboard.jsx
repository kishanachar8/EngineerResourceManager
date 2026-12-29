import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import Navbar from '../components/Navbar';
import OverviewTab from '../components/OverviewTab';
import EngineerForm from '../components/EngineerForm';
import EngineerList from '../components/EngineerList';
import TaskForm, { EMPTY_FORM as EMPTY_TASK_FORM } from '../components/TaskForm';
import TaskList, { OccupancyBar } from '../components/TaskList';
import TaskKanban from '../components/TaskKanban';
import TaskDetailModal from '../components/TaskDetailModal';
import LeavesTab from '../components/LeavesTab';
import PayrollTab from '../components/PayrollTab';
import ActivityTab from '../components/ActivityTab';
import ChatTab from '../components/ChatTab';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../context/ToastContext';
import { exportToCsv } from '../utils/csv';
import { ISSUE_TYPES, getInitials, getAvatarColor } from '../utils/ticketMeta';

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
  const toast = useToast();
  const isAdmin = user?.role === 'admin';
  const [chatUnread, setChatUnread] = useState(0);
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [activeTab, setActiveTab] = useState('overview');

  // ── Engineers tab state ────────────────────────────────────────
  const [engineers, setEngineers] = useState([]);
  const [formData, setFormData] = useState(EMPTY_ENG_FORM);
  const [editingId, setEditingId] = useState(null);
  const [engLoading, setEngLoading] = useState(false);
  const [filter, setFilter] = useState('All');
  const [engSearch, setEngSearch] = useState('');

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
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editingTaskMeta, setEditingTaskMeta] = useState({ load: 0, assignee: '' });
  const [taskFilter, setTaskFilter] = useState('All');
  const [taskPriorityFilter, setTaskPriorityFilter] = useState('All');
  const [taskTypeFilter, setTaskTypeFilter] = useState('All');
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState('All'); // 'All' | 'unassigned' | engId
  const [taskSearch, setTaskSearch] = useState('');
  const [taskView, setTaskView] = useState('kanban'); // 'table' | 'kanban'
  const [taskGroupBy, setTaskGroupBy] = useState('status'); // 'status' | 'assignee'
  const [taskLoading, setTaskLoading] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);

  // ── Attendance tab state ───────────────────────────────────────
  const [attBoard, setAttBoard] = useState([]);
  const [attHistory, setAttHistory] = useState([]);
  const [attLoading, setAttLoading] = useState(false);
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attEngFilter, setAttEngFilter] = useState('');
  const [, forceTickAtt] = useState(0);
  const attTickRef = useRef(null);

  const notify = (msg) => toast.success(msg);
  const showError = (msg) => toast.error(msg);

  // ── Fetch pending leave badge on mount ─────────────────────────
  const fetchPendingLeavesCount = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/leaves/pending-count');
      setPendingLeaves(data.count || 0);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    fetchPendingLeavesCount();
  }, [fetchPendingLeavesCount]);

  useEffect(() => {
    if (!socket) return;
    const onNotif = (n) => {
      if (n.type === 'leave_requested') fetchPendingLeavesCount();
    };
    socket.on('new_notification', onNotif);
    return () => socket.off('new_notification', onNotif);
  }, [socket, fetchPendingLeavesCount]);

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
    } catch (err) {
      if (err.response?.status === 409) {
        showError(err.response.data.message);
      } else {
        showError('Failed to remove engineer.');
      }
    }
  };

  const handleEngCancel = () => {
    setEditingId(null);
    setFormData(EMPTY_ENG_FORM);
  };

  const exportEngineers = () => {
    exportToCsv('engineers-roster.csv', [
      { label: 'Name', get: (e) => e.name },
      { label: 'Email', get: (e) => e.email },
      { label: 'Role', get: (e) => e.role },
      { label: 'Experience (yrs)', get: (e) => e.experience },
      { label: 'Status', get: (e) => e.status },
      { label: 'Project', get: (e) => e.project || '' },
      { label: 'Skills', get: (e) => (e.skills || []).join('; ') },
    ], filteredEngineers);
    notify('Exported engineers roster CSV.');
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

  const filteredEngineers = engineers.filter((e) => {
    if (filter !== 'All' && e.status !== filter) return false;
    if (engSearch.trim()) {
      const q = engSearch.trim().toLowerCase();
      return (
        e.name.toLowerCase().includes(q)
        || e.email.toLowerCase().includes(q)
        || e.role.toLowerCase().includes(q)
        || (e.project || '').toLowerCase().includes(q)
        || (e.skills || []).some((s) => s.toLowerCase().includes(q))
      );
    }
    return true;
  });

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

  const refreshOccupancy = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/tasks/occupancy');
      setOccupancy(data);
    } catch {
      // silent
    }
  }, []);

  // Real-time task sync via Socket.IO
  useEffect(() => {
    if (!socket) return;
    const onCreated = (task) => {
      setTasks((prev) => (prev.some((t) => t._id === task._id) ? prev : [task, ...prev]));
      refreshOccupancy();
    };
    const onUpdated = (task) => {
      setTasks((prev) => prev.map((t) => (t._id === task._id ? task : t)));
      setSelectedTask((cur) => (cur && cur._id === task._id ? task : cur));
      refreshOccupancy();
    };
    const onDeleted = ({ taskId }) => {
      setTasks((prev) => prev.filter((t) => t._id !== taskId));
      setSelectedTask((cur) => (cur && cur._id === taskId ? null : cur));
      refreshOccupancy();
    };
    socket.on('task_created', onCreated);
    socket.on('task_updated', onUpdated);
    socket.on('task_deleted', onDeleted);
    return () => {
      socket.off('task_created', onCreated);
      socket.off('task_updated', onUpdated);
      socket.off('task_deleted', onDeleted);
    };
  }, [socket, refreshOccupancy]);

  const openCreateTicket = () => {
    setEditingTaskId(null);
    setEditingTaskMeta({ load: 0, assignee: '' });
    setTaskForm({
      ...EMPTY_TASK_FORM,
      assignedTo: taskAssigneeFilter !== 'All' && taskAssigneeFilter !== 'unassigned' ? taskAssigneeFilter : '',
    });
    setTaskModalOpen(true);
  };

  const handleTaskSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...taskForm,
        assignedTo: taskForm.assignedTo || null,
        estimatedLoad: Number(taskForm.estimatedLoad) || 15,
        storyPoints: taskForm.storyPoints === '' || taskForm.storyPoints === null ? null : Number(taskForm.storyPoints),
        dueDate: taskForm.dueDate || null,
        labels: (taskForm.labels || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        requiredSkills: (taskForm.requiredSkills || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (editingTaskId) {
        const { data } = await axios.put(`/api/tasks/${editingTaskId}`, payload);
        setTasks((prev) => prev.map((t) => (t._id === data._id ? data : t)));
        notify(`Updated ${data.ticketNumber}.`);
      } else {
        const { data } = await axios.post('/api/tasks', payload);
        setTasks((prev) => (prev.some((t) => t._id === data._id) ? prev : [data, ...prev]));
        notify(
          data.assignedTo?.name
            ? `${data.ticketNumber} assigned to ${data.assignedTo.name}.`
            : `${data.ticketNumber} created in backlog.`
        );
      }
      setTaskForm(EMPTY_TASK_FORM);
      setEditingTaskId(null);
      setEditingTaskMeta({ load: 0, assignee: '' });
      setTaskModalOpen(false);
      refreshOccupancy();
    } catch (err) {
      showError(err.response?.data?.message || 'An error occurred.');
    }
  };

  const handleQuickCreate = async (draft) => {
    try {
      const { data } = await axios.post('/api/tasks', draft);
      setTasks((prev) => (prev.some((t) => t._id === data._id) ? prev : [data, ...prev]));
      refreshOccupancy();
      notify(
        data.assignedTo?.name
          ? `${data.ticketNumber} assigned to ${data.assignedTo.name}.`
          : `${data.ticketNumber} added to ${data.status}.`
      );
    } catch (err) {
      showError(err.response?.data?.message || 'Could not create card.');
      throw err;
    }
  };

  const handleTaskEdit = (task) => {
    setEditingTaskId(task._id);
    setEditingTaskMeta({ load: task.estimatedLoad, assignee: task.assignedTo?._id || '' });
    setTaskForm({
      title: task.title,
      description: task.description || '',
      issueType: task.issueType || 'Task',
      assignedTo: task.assignedTo?._id || '',
      priority: task.priority,
      estimatedLoad: task.estimatedLoad,
      storyPoints: task.storyPoints ?? '',
      dueDate: task.dueDate ? task.dueDate.slice(0, 10) : '',
      status: task.status,
      labels: (task.labels || []).join(', '),
      requiredSkills: (task.requiredSkills || []).join(', '),
    });
    setTaskModalOpen(true);
  };

  const handleTaskDelete = async (id) => {
    if (!window.confirm('Delete this ticket?')) return;
    try {
      await axios.delete(`/api/tasks/${id}`);
      setTasks((prev) => prev.filter((t) => t._id !== id));
      refreshOccupancy();
      notify('Ticket deleted.');
    } catch {
      showError('Failed to delete ticket.');
    }
  };

  const handleTaskStatusMove = async (task, newStatus) => {
    setTasks((prev) => prev.map((t) => (t._id === task._id ? { ...t, status: newStatus } : t)));
    try {
      const { data } = await axios.put(`/api/tasks/${task._id}`, { status: newStatus });
      setTasks((prev) => prev.map((t) => (t._id === task._id ? data : t)));
      refreshOccupancy();
      notify(`${task.ticketNumber} → ${newStatus}`);
    } catch (err) {
      setTasks((prev) => prev.map((t) => (t._id === task._id ? task : t)));
      showError(err.response?.data?.message || 'Could not move ticket.');
    }
  };

  const handleTaskQuickAssign = async (task, newEngineerId) => {
    const targetEng = newEngineerId ? engineers.find((e) => e._id === newEngineerId) : null;
    const prevTasks = tasks;
    setTasks((prev) =>
      prev.map((t) =>
        t._id === task._id ? { ...t, assignedTo: targetEng || null } : t
      )
    );
    try {
      const { data } = await axios.put(`/api/tasks/${task._id}`, {
        assignedTo: newEngineerId || null,
      });
      setTasks((prev) => prev.map((t) => (t._id === task._id ? data : t)));
      refreshOccupancy();
      notify(
        targetEng
          ? `${task.ticketNumber} assigned to ${targetEng.name}`
          : `${task.ticketNumber} moved to Unassigned`
      );
    } catch (err) {
      setTasks(prevTasks);
      showError(err.response?.data?.message || 'Could not reassign ticket.');
    }
  };

  const handleTaskQuickPriority = async (task, newPriority) => {
    setTasks((prev) => prev.map((t) => (t._id === task._id ? { ...t, priority: newPriority } : t)));
    try {
      const { data } = await axios.put(`/api/tasks/${task._id}`, { priority: newPriority });
      setTasks((prev) => prev.map((t) => (t._id === task._id ? data : t)));
      notify(`${task.ticketNumber} priority → ${newPriority}`);
    } catch (err) {
      setTasks((prev) => prev.map((t) => (t._id === task._id ? task : t)));
      showError(err.response?.data?.message || 'Could not update priority.');
    }
  };

  const handleTaskCancel = () => {
    setTaskModalOpen(false);
    setEditingTaskId(null);
    setEditingTaskMeta({ load: 0, assignee: '' });
    setTaskForm(EMPTY_TASK_FORM);
  };

  const handleTaskUpdatedFromModal = useCallback((updated) => {
    setTasks((prev) => prev.map((t) => (t._id === updated._id ? updated : t)));
    refreshOccupancy();
  }, [refreshOccupancy]);

  const exportTasks = () => {
    exportToCsv('tasks-report.csv', [
      { label: 'Ticket', get: (t) => t.ticketNumber },
      { label: 'Type', get: (t) => t.issueType || 'Task' },
      { label: 'Title', get: (t) => t.title },
      { label: 'Assignee', get: (t) => t.assignedTo?.name || 'Unassigned' },
      { label: 'Role', get: (t) => t.assignedTo?.role || '' },
      { label: 'Status', get: (t) => t.status },
      { label: 'Priority', get: (t) => t.priority },
      { label: 'Load (%)', get: (t) => t.estimatedLoad },
      { label: 'Points', get: (t) => t.storyPoints ?? '' },
      { label: 'Labels', get: (t) => (t.labels || []).join('; ') },
      { label: 'Due Date', get: (t) => (t.dueDate ? t.dueDate.slice(0, 10) : '') },
      { label: 'Skills', get: (t) => (t.requiredSkills || []).join('; ') },
    ], filteredTasks);
    notify('Exported tasks CSV.');
  };

  const unassignedCount = tasks.filter((t) => !t.assignedTo?._id && !t.assignedTo).length;

  const filteredTasks = tasks.filter((t) => {
    if (taskFilter !== 'All' && t.status !== taskFilter) return false;
    if (taskPriorityFilter !== 'All' && t.priority !== taskPriorityFilter) return false;
    if (taskTypeFilter !== 'All' && (t.issueType || 'Task') !== taskTypeFilter) return false;
    if (taskAssigneeFilter === 'unassigned') {
      if (t.assignedTo?._id || t.assignedTo) return false;
    } else if (taskAssigneeFilter !== 'All') {
      const aid = t.assignedTo?._id || t.assignedTo;
      if (aid !== taskAssigneeFilter) return false;
    }
    if (taskSearch.trim()) {
      const q = taskSearch.trim().toLowerCase();
      return (
        t.title.toLowerCase().includes(q)
        || (t.ticketNumber || '').toLowerCase().includes(q)
        || (t.assignedTo?.name || '').toLowerCase().includes(q)
        || (t.labels || []).some((l) => l.toLowerCase().includes(q))
        || (t.requiredSkills || []).some((s) => s.toLowerCase().includes(q))
      );
    }
    return true;
  });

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
      if (attTo) params.set('to', attTo);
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
      attTickRef.current = setInterval(() => forceTickAtt((n) => n + 1), 60000);
    } else {
      clearInterval(attTickRef.current);
    }
    return () => clearInterval(attTickRef.current);
  }, [activeTab, fetchAttendanceToday, fetchAttendanceHistory]);

  const exportAttendance = () => {
    exportToCsv('attendance-history.csv', [
      { label: 'Engineer', get: (r) => r.engineer?.name || '' },
      { label: 'Role', get: (r) => r.engineer?.role || '' },
      { label: 'Date', get: (r) => r.date?.slice(0, 10) },
      { label: 'Status', get: (r) => r.status },
      { label: 'Check-In', get: (r) => (r.checkInTime ? new Date(r.checkInTime).toISOString() : '') },
      { label: 'Check-Out', get: (r) => (r.checkOutTime ? new Date(r.checkOutTime).toISOString() : '') },
      { label: 'Minutes Worked', get: (r) => r.minutesWorked ?? '' },
      { label: 'Note', get: (r) => r.note || '' },
    ], attHistory);
    notify('Exported attendance CSV.');
  };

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
    present: attBoard.filter((r) => r.attendance?.status === 'Present').length,
    wfh:     attBoard.filter((r) => r.attendance?.status === 'WFH').length,
    leave:   attBoard.filter((r) => ['Sick Leave', 'OOO', 'On Vacation', 'Half Day'].includes(r.attendance?.status)).length,
    notIn:   attBoard.filter((r) => !r.attendance).length,
  };

  const tabs = [
    { id: 'overview',   label: 'Overview',      icon: '📈' },
    { id: 'engineers',  label: 'Engineers',     icon: '⚙' },
    { id: 'tasks',      label: 'Tasks',         icon: '✓' },
    { id: 'attendance', label: 'Attendance',    icon: '📅' },
    { id: 'leaves',     label: 'Leaves',        icon: '🏖', badge: pendingLeaves },
    { id: 'payroll',    label: 'Payroll',       icon: '💰' },
    { id: 'accounts',   label: 'User Accounts', icon: '👤' },
    { id: 'activity',   label: 'Audit Log',     icon: '🧾' },
    { id: 'chat',       label: 'Team Chat',     icon: '💬', badge: chatUnread },
  ];

  const handleCommandSelect = useCallback(async ({ type, item }) => {
    if (type === 'task') {
      setActiveTab('tasks');
      try {
        const { data } = await axios.get(`/api/tasks/${item._id}`);
        setSelectedTask(data);
      } catch {
        // fallback: stay on tasks tab
      }
    } else if (type === 'engineer') {
      setActiveTab('engineers');
      setEngSearch(item.name || '');
    } else if (type === 'group') {
      setActiveTab('chat');
    }
  }, []);

  return (
    <div className="dashboard">
      <Navbar tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} onSelectResult={handleCommandSelect} />
      <div className="dashboard-body">
        {/* ── Overview tab ── */}
        {activeTab === 'overview' && (
          <OverviewTab onNavigate={setActiveTab} />
        )}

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

            <div className="toolbar-row">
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
              <div className="toolbar-right">
                <input
                  type="text"
                  className="toolbar-search"
                  placeholder="Filter by name, skill, project…"
                  value={engSearch}
                  onChange={(e) => setEngSearch(e.target.value)}
                />
                <button type="button" className="btn btn-secondary btn-sm" onClick={exportEngineers} disabled={filteredEngineers.length === 0}>
                  ⬇ Export CSV
                </button>
              </div>
            </div>

            <EngineerList
              engineers={filteredEngineers}
              loading={engLoading}
              onEdit={handleEdit}
              onDelete={handleDelete}
            />
          </>
        )}

        {/* ── Tasks tab (Jira / ClickUp Board & List) ── */}
        {activeTab === 'tasks' && (
          <>
            <div className="card">
              <div className="card-head-inline board-header-bar">
                <div>
                  <h2 style={{ border: 'none', padding: 0, margin: 0 }}>Tickets Board ({filteredTasks.length})</h2>
                  <p className="card-sub">
                    {taskView === 'kanban' && taskGroupBy === 'assignee'
                      ? 'Drag cards across engineer columns to assign or reassign workload in real time.'
                      : 'Click any card avatar to assign instantly, or use "+ Add card" inside any column.'}
                  </p>
                </div>
                <div className="toolbar-right">
                  {taskView === 'kanban' && (
                    <div className="view-toggle" title="Group board columns by">
                      <button
                        type="button"
                        className={`view-toggle-btn ${taskGroupBy === 'status' ? 'active' : ''}`}
                        onClick={() => setTaskGroupBy('status')}
                      >
                        By Status
                      </button>
                      <button
                        type="button"
                        className={`view-toggle-btn ${taskGroupBy === 'assignee' ? 'active' : ''}`}
                        onClick={() => setTaskGroupBy('assignee')}
                      >
                        By Assignee
                      </button>
                    </div>
                  )}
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
                      ≡ List
                    </button>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={exportTasks} disabled={filteredTasks.length === 0}>
                    ⬇ CSV
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={openCreateTicket}>
                    + New Ticket
                  </button>
                </div>
              </div>

              {/* Jira-style quick filter & avatar bar */}
              <div className="board-filters-bar">
                <input
                  type="text"
                  className="toolbar-search"
                  placeholder="Search ticket, title, label, skill…"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                />
                <select
                  className="toolbar-select"
                  value={taskTypeFilter}
                  onChange={(e) => setTaskTypeFilter(e.target.value)}
                >
                  <option value="All">All Types</option>
                  {ISSUE_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>{t.icon} {t.label}</option>
                  ))}
                </select>
                <select
                  className="toolbar-select"
                  value={taskPriorityFilter}
                  onChange={(e) => setTaskPriorityFilter(e.target.value)}
                >
                  <option value="All">All Priorities</option>
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>

                {/* Avatar quick filters */}
                <div className="avatar-filter-strip">
                  <button
                    type="button"
                    className={`avatar-filter-pill ${taskAssigneeFilter === 'All' ? 'active' : ''}`}
                    onClick={() => setTaskAssigneeFilter('All')}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`avatar-filter-pill ${taskAssigneeFilter === 'unassigned' ? 'active' : ''}`}
                    onClick={() => setTaskAssigneeFilter((v) => (v === 'unassigned' ? 'All' : 'unassigned'))}
                    title="Unassigned backlog tickets"
                  >
                    ○ Unassigned ({unassignedCount})
                  </button>
                  {engineers.map((eng) => {
                    const occ = occupancy.find((o) => o._id === eng._id)?.occupancy ?? 0;
                    const active = taskAssigneeFilter === eng._id;
                    return (
                      <button
                        key={eng._id}
                        type="button"
                        className={`avatar-filter-chip ${active ? 'active' : ''}`}
                        style={{ background: getAvatarColor(eng.name) }}
                        title={`${eng.name} (${eng.role}) — ${occ}% occupied`}
                        onClick={() => setTaskAssigneeFilter((v) => (v === eng._id ? 'All' : eng._id))}
                      >
                        {getInitials(eng.name)}
                      </button>
                    );
                  })}
                </div>

                {(taskFilter !== 'All' || taskPriorityFilter !== 'All' || taskTypeFilter !== 'All' || taskAssigneeFilter !== 'All' || taskSearch.trim()) && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setTaskFilter('All');
                      setTaskPriorityFilter('All');
                      setTaskTypeFilter('All');
                      setTaskAssigneeFilter('All');
                      setTaskSearch('');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>

              {taskView === 'table' && (
                <div className="filter-row" style={{ marginTop: '0.65rem' }}>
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
              )}

              <div style={{ paddingTop: '0.85rem' }}>
                {taskView === 'kanban' ? (
                  taskLoading ? (
                    <p className="state-message">Loading tickets…</p>
                  ) : (
                    <TaskKanban
                      tasks={filteredTasks}
                      engineers={engineers}
                      occupancy={occupancy}
                      groupBy={taskGroupBy}
                      canManage
                      onStatusChange={handleTaskStatusMove}
                      onQuickAssign={handleTaskQuickAssign}
                      onQuickPriority={handleTaskQuickPriority}
                      onQuickCreate={handleQuickCreate}
                      onOpenTask={(t) => setSelectedTask(t)}
                      showEngineer
                    />
                  )
                ) : (
                  <TaskList
                    tasks={filteredTasks}
                    loading={taskLoading}
                    engineers={engineers}
                    occupancy={occupancy}
                    canManage
                    onStatusChange={handleTaskStatusMove}
                    onQuickAssign={handleTaskQuickAssign}
                    onQuickPriority={handleTaskQuickPriority}
                    onEdit={handleTaskEdit}
                    onDelete={handleTaskDelete}
                    onOpenTask={(t) => setSelectedTask(t)}
                    showEngineer
                  />
                )}
              </div>
            </div>

            <div className="card">
              <h2>Team Workload / Occupancy</h2>
              {occupancy.length === 0 ? (
                <p className="state-message">No engineers found.</p>
              ) : (
                <div className="occupancy-grid">
                  {occupancy.map((eng) => (
                    <button
                      type="button"
                      key={eng._id}
                      className={`occupancy-card occupancy-card-btn ${taskAssigneeFilter === eng._id ? 'selected' : ''}`}
                      onClick={() => setTaskAssigneeFilter((v) => (v === eng._id ? 'All' : eng._id))}
                      title="Click to filter board by this engineer"
                    >
                      <div className="occ-card-header">
                        <div
                          className="profile-avatar-lg occ-avatar"
                          style={{ background: getAvatarColor(eng.name) }}
                        >
                          {getInitials(eng.name)}
                        </div>
                        <div style={{ textAlign: 'left' }}>
                          <div className="eng-name">{eng.name}</div>
                          <div className="eng-email">{eng.role}</div>
                        </div>
                        <span className={`occ-pct-chip ${eng.occupancy >= 90 ? 'occ-chip-danger' : eng.occupancy >= 70 ? 'occ-chip-warning' : 'occ-chip-ok'}`}>
                          {eng.occupancy}%
                        </span>
                      </div>
                      <OccupancyBar value={eng.occupancy} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Attendance tab ── */}
        {activeTab === 'attendance' && (
          <>
            <div className="stats-row">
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

            <div className="card">
              <div className="card-head-inline">
                <h2>Attendance History</h2>
                <button type="button" className="btn btn-secondary btn-sm" onClick={exportAttendance} disabled={attHistory.length === 0}>
                  ⬇ Export CSV
                </button>
              </div>
              <div className="att-filter-row" style={{ marginTop: '0.75rem' }}>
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
                        const isToday = rec.date?.slice(0, 10) === new Date().toISOString().slice(0, 10);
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
                            <td style={{ fontSize: '0.82rem', color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
                              {rec.checkInTime
                                ? new Date(rec.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                : <span style={{ color: 'var(--text-3)' }}>—</span>}
                            </td>
                            <td style={{ fontSize: '0.82rem', color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
                              {rec.checkOutTime
                                ? new Date(rec.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                : isLive
                                  ? <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>Still working</span>
                                  : <span style={{ color: 'var(--text-3)' }}>—</span>}
                            </td>
                            <td>
                              {rec.checkInTime ? (
                                <span className={`att-hours-chip ${isLive ? 'att-hours-live' : 'att-hours-done'}`}>
                                  {isLive ? '⏱' : '✓'} {hoursStr}
                                </span>
                              ) : <span style={{ color: 'var(--text-3)', fontSize: '0.82rem' }}>—</span>}
                            </td>
                            <td style={{ fontSize: '0.82rem', color: 'var(--text-2)', maxWidth: '180px' }}>
                              {rec.note || <span style={{ color: 'var(--text-3)' }}>—</span>}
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

        {/* ── Leaves tab ── */}
        {activeTab === 'leaves' && (
          <LeavesTab onPendingCountChange={setPendingLeaves} />
        )}

        {/* ── Payroll tab ── */}
        {activeTab === 'payroll' && <PayrollTab />}

        {/* ── User Accounts tab ── */}
        {activeTab === 'accounts' && (
          <>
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
                          <td style={{ color: 'var(--text-2)', fontSize: '0.88rem' }}>{u.email}</td>
                          <td>
                            <span className={`acc-role-badge ${u.role}`}>{u.role}</span>
                          </td>
                          <td style={{ color: 'var(--text-3)', fontSize: '0.82rem' }}>
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>
                          <td>
                            <div className="td-actions">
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

        {/* ── Audit Activity Log tab ── */}
        {activeTab === 'activity' && <ActivityTab />}

        {/* ── Chat tab — always mounted so socket listeners stay alive ── */}
        <div className={`card chat-card${activeTab !== 'chat' ? ' chat-hidden' : ''}`}>
          <ChatTab socket={socket} onUnreadChange={setChatUnread} />
        </div>
      </div>

      <TaskForm
        isOpen={taskModalOpen}
        formData={taskForm}
        setFormData={setTaskForm}
        onSubmit={handleTaskSubmit}
        onCancel={handleTaskCancel}
        isEditing={!!editingTaskId}
        editingTaskId={editingTaskId}
        editingTaskLoad={editingTaskMeta.load}
        editingTaskAssignee={editingTaskMeta.assignee}
        engineers={engineers}
        occupancy={occupancy}
      />

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          socket={socket}
          engineers={engineers}
          occupancy={occupancy}
          canManage
          onClose={() => setSelectedTask(null)}
          onTaskUpdated={handleTaskUpdatedFromModal}
          onEdit={handleTaskEdit}
          onDelete={handleTaskDelete}
        />
      )}
    </div>
  );
}
