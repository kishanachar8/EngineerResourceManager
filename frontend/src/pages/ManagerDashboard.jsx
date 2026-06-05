import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import Navbar from '../components/Navbar';
import EngineerForm from '../components/EngineerForm';
import EngineerList from '../components/EngineerList';
import ChatTab from '../components/ChatTab';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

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

  const tabs = [
    { id: 'engineers', label: 'Engineers', icon: '⚙' },
    { id: 'accounts', label: 'User Accounts', icon: '👤' },
    { id: 'chat',     label: 'Team Chat',    icon: '💬', badge: chatUnread },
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
