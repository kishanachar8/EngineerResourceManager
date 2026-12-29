import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocket } from '../context/SocketContext';
import NotificationBell from './NotificationBell';
import CommandPalette from './CommandPalette';

export default function Navbar({ tabs = [], activeTab, onTabChange, onSelectResult }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { socket } = useSocket();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
        <div className="mobile-topbar-actions">
          <button
            type="button"
            className="sb-icon-btn"
            onClick={() => setCmdOpen(true)}
            title="Search (Ctrl+K)"
          >
            ⌕
          </button>
          <NotificationBell socket={socket} onNavigate={handleTabChange} />
          {chatBadge > 0 && (
            <span className="tab-unread-badge">{chatBadge > 99 ? '99+' : chatBadge}</span>
          )}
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

        {/* Quick Search Trigger */}
        <div className="sidebar-quick-bar">
          <button
            type="button"
            className="sidebar-search-btn"
            onClick={() => setCmdOpen(true)}
          >
            <span>⌕ Search…</span>
            <kbd>Ctrl K</kbd>
          </button>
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

        {/* Utility controls */}
        <div className="sidebar-utils">
          <NotificationBell socket={socket} onNavigate={handleTabChange} />
          <button
            type="button"
            className="sb-icon-btn"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </div>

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

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        tabs={tabs}
        onTabChange={handleTabChange}
        onToggleTheme={toggleTheme}
        onSelectResult={onSelectResult}
      />
    </>
  );
}
