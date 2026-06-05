import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function Navbar({ tabs = [], activeTab, onTabChange }) {
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const initials = user?.name
    ?.split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const handleTabChange = (tabId) => {
    onTabChange?.(tabId);
    setSidebarOpen(false);
  };

  const chatBadge = tabs.find((t) => t.id === 'chat')?.badge ?? 0;

  return (
    <>
      {/* Mobile-only top bar */}
      <div className="mobile-topbar">
        <button
          className="hamburger-btn"
          onClick={() => setSidebarOpen((o) => !o)}
          aria-label="Toggle navigation"
        >
          <span />
          <span />
          <span />
        </button>
        <span className="mobile-topbar-brand">ERM</span>
        {chatBadge > 0 && (
          <span className="tab-unread-badge">{chatBadge > 99 ? '99+' : chatBadge}</span>
        )}
        <div className="mobile-topbar-user">
          <div className="sidebar-avatar" style={{ width: 30, height: 30, fontSize: '0.7rem' }}>
            {initials}
          </div>
        </div>
      </div>

      {/* Backdrop (mobile) */}
      <div
        className={`sidebar-backdrop${sidebarOpen ? ' open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar${sidebarOpen ? ' sidebar-open' : ''}`}>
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
              onClick={() => handleTabChange(tab.id)}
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
    </>
  );
}
