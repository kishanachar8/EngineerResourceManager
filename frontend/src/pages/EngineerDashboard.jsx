import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import Navbar from '../components/Navbar';
import ChatTab from '../components/ChatTab';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

const STATUS_CLASS = {
  'Available': 'status-available',
  'Allocated': 'status-allocated',
  'On Leave': 'status-on-leave',
};

const STATUSES = ['Available', 'Allocated', 'On Leave'];

export default function EngineerDashboard() {
  const { user } = useAuth();
  const { socket } = useSocket();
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

  // ── Change password ────────────────────────────────────────────
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    if (pwForm.next !== pwForm.confirm) {
      setPwError('New passwords do not match.');
      return;
    }
    if (pwForm.next.length < 6) {
      setPwError('Password must be at least 6 characters.');
      return;
    }
    try {
      await axios.put('/api/auth/change-password', {
        currentPassword: pwForm.current,
        newPassword: pwForm.next,
      });
      setPwSuccess('Password changed successfully!');
      setPwForm({ current: '', next: '', confirm: '' });
      setTimeout(() => setPwSuccess(''), 3000);
    } catch (err) {
      setPwError(err.response?.data?.message || 'Failed to change password.');
    }
  };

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
    { id: 'chat',      label: 'Team Chat',    icon: '💬', badge: chatUnread },
  ];

  return (
    <div className="dashboard">
      <Navbar tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} />
      <div className="dashboard-body">
        {/* Always mounted so socket listeners stay alive */}
        <div className={`card chat-card${activeTab !== 'chat' ? ' chat-hidden' : ''}`}>
          <ChatTab socket={socket} onUnreadChange={setChatUnread} />
        </div>

        {activeTab === 'dashboard' && <>
        {error && <div className="alert alert-error">{error}</div>}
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
                    <span className={`status-badge ${STATUS_CLASS[profile.status]}`}>
                      {profile.status}
                    </span>
                  </div>
                </div>
              </div>
              <button className="btn btn-secondary" onClick={startEdit}>
                Edit Profile
              </button>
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

            {/* Edit form */}
            {editing && (
              <div className="card">
                <h2>Edit My Profile</h2>
                <form onSubmit={handleSave}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label htmlFor="edit-name">Name</label>
                      <input
                        id="edit-name"
                        value={editForm.name}
                        onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-status">Status</label>
                      <select
                        id="edit-status"
                        value={editForm.status}
                        onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                      >
                        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-project">Current Project</label>
                      <input
                        id="edit-project"
                        value={editForm.project}
                        onChange={(e) => setEditForm((p) => ({ ...p, project: e.target.value }))}
                        placeholder="Project name"
                      />
                    </div>
                    <div className="form-group full-width">
                      <label htmlFor="edit-skills">Skills</label>
                      <input
                        id="edit-skills"
                        value={editForm.skills}
                        onChange={(e) => setEditForm((p) => ({ ...p, skills: e.target.value }))}
                        placeholder="React, Node.js, TypeScript"
                      />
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
          {pwError && <div className="alert alert-error" style={{ marginBottom: '1rem' }}>{pwError}</div>}
          {pwSuccess && <div className="alert alert-success" style={{ marginBottom: '1rem' }}>{pwSuccess}</div>}
          <form onSubmit={handleChangePassword}>
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="pw-current">Current Password</label>
                <input
                  id="pw-current"
                  type="password"
                  value={pwForm.current}
                  onChange={(e) => setPwForm((p) => ({ ...p, current: e.target.value }))}
                  placeholder="••••••••"
                  required
                />
              </div>
              <div className="form-group" />
              <div className="form-group">
                <label htmlFor="pw-new">New Password</label>
                <input
                  id="pw-new"
                  type="password"
                  value={pwForm.next}
                  onChange={(e) => setPwForm((p) => ({ ...p, next: e.target.value }))}
                  placeholder="Min. 6 characters"
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="pw-confirm">Confirm New Password</label>
                <input
                  id="pw-confirm"
                  type="password"
                  value={pwForm.confirm}
                  onChange={(e) => setPwForm((p) => ({ ...p, confirm: e.target.value }))}
                  placeholder="Repeat new password"
                  required
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary">Update Password</button>
            </div>
          </form>
        </div>

        {/* Team section */}
        <div className="card">
          <h2>Team ({teammates.length})</h2>
          {teammates.length === 0 ? (
            <p className="state-message">No other engineers in the roster yet.</p>
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Engineer</th>
                    <th>Role</th>
                    <th>Skills</th>
                    <th>Status</th>
                    <th>Project</th>
                  </tr>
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
                      <td>
                        <span className={`status-badge ${STATUS_CLASS[eng.status]}`}>{eng.status}</span>
                      </td>
                      <td>{eng.project || <span style={{ color: '#a0aec0' }}>—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </>}
      </div>
    </div>
  );
}
