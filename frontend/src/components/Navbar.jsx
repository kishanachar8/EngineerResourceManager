import { useAuth } from '../context/AuthContext';

export default function Navbar({ tabs = [], activeTab, onTabChange }) {
  const { user, logout } = useAuth();

  const initials = user?.name
    ?.split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <aside className="sidebar">
      {/* Brand */}
      <div className="sidebar-brand">
        <div className="sidebar-brand-top">
          <span className="sidebar-brand-icon">&#9965;</span>
          <span className="sidebar-brand-text">Engineer Resource Manager</span>
        </div>
        <div className="sidebar-brand-sub">Workspace</div>
      </div>

      {/* Navigation */}
      <nav className="sidebar-nav">
        <div className="sidebar-section-label">Navigation</div>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`sidebar-nav-item ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => onTabChange?.(tab.id)}
          >
            <span className="sidebar-nav-icon">{tab.icon}</span>
            <span className="sidebar-nav-label">{tab.label}</span>
            {tab.badge > 0 && (
              <span className="sidebar-nav-badge">
                {tab.badge > 99 ? '99+' : tab.badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* User footer */}
      <div className="sidebar-footer">
        <div className="sidebar-user">
          <div className="sidebar-avatar">{initials}</div>
          <div className="sidebar-user-info">
            <div className="sidebar-user-name">{user?.name}</div>
            <span className={`sidebar-user-role ${user?.role}`}>{user?.role}</span>
          </div>
        </div>
        <button className="sidebar-logout-btn" onClick={logout}>
          Sign out
        </button>
      </div>
    </aside>
  );
}
