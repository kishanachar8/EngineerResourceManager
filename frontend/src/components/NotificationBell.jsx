import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';

function timeAgo(ts) {
  if (!ts) return '';
  const diff = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

const TYPE_ICON = {
  task_assigned: '📋',
  task_updated: '🔄',
  task_comment: '💬',
  leave_requested: '🏖',
  leave_reviewed: '✅',
  payroll_approved: '📄',
  payroll_paid: '💰',
  system: '🔔',
};

export default function NotificationBell({ socket, onNavigate }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef(null);

  const fetchNotifs = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/notifications');
      setItems(data.items || []);
      setUnread(data.unreadCount || 0);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    fetchNotifs();
  }, [fetchNotifs]);

  useEffect(() => {
    if (!socket) return;
    const onNew = (notif) => {
      setItems((prev) => [notif, ...prev].slice(0, 40));
      setUnread((n) => n + 1);
    };
    socket.on('new_notification', onNew);
    return () => socket.off('new_notification', onNew);
  }, [socket]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    if (open) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const markRead = async (n) => {
    if (!n.read) {
      try {
        await axios.put(`/api/notifications/${n._id}/read`);
        setItems((prev) => prev.map((x) => (x._id === n._id ? { ...x, read: true } : x)));
        setUnread((u) => Math.max(0, u - 1));
      } catch {
        // ignore
      }
    }
    if (n.linkTab) {
      onNavigate?.(n.linkTab);
      setOpen(false);
    }
  };

  const markAllRead = async () => {
    try {
      await axios.put('/api/notifications/read-all');
      setItems((prev) => prev.map((x) => ({ ...x, read: true })));
      setUnread(0);
    } catch {
      // ignore
    }
  };

  const clearAll = async () => {
    try {
      await axios.delete('/api/notifications/clear');
      setItems([]);
      setUnread(0);
    } catch {
      // ignore
    }
  };

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className="sb-icon-btn"
        onClick={() => setOpen((o) => !o)}
        title="Notifications"
        aria-label="Notifications"
      >
        <span>🔔</span>
        {unread > 0 && <span className="notif-dot">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <div className="notif-popover">
          <div className="notif-header">
            <span className="notif-title">Notifications {unread > 0 && `(${unread})`}</span>
            <div className="notif-actions">
              {unread > 0 && (
                <button type="button" onClick={markAllRead}>Mark all read</button>
              )}
              {items.length > 0 && (
                <button type="button" onClick={clearAll}>Clear</button>
              )}
            </div>
          </div>
          <div className="notif-list">
            {items.length === 0 ? (
              <div className="notif-empty">You&apos;re all caught up!</div>
            ) : (
              items.map((n) => (
                <button
                  type="button"
                  key={n._id}
                  className={`notif-item ${n.read ? '' : 'unread'}`}
                  onClick={() => markRead(n)}
                >
                  <span className="notif-item-icon">{TYPE_ICON[n.type] || '🔔'}</span>
                  <div className="notif-item-body">
                    <div className="notif-item-title">{n.title}</div>
                    <div className="notif-item-msg">{n.message}</div>
                    <div className="notif-item-time">{timeAgo(n.createdAt)}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
