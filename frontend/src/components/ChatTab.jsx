import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';

const sid = (v) => v?._id?.toString() ?? v?.toString() ?? null;
const fmt = (n) => (n > 99 ? '99+' : n);

// WhatsApp-style ticks
function Ticks({ status, isMe }) {
  if (!isMe) return null;
  if (status === 'read') {
    return <span className="msg-ticks ticks-read" title="Seen">✓✓</span>;
  }
  if (status === 'delivered') {
    return <span className="msg-ticks ticks-delivered" title="Delivered">✓✓</span>;
  }
  return <span className="msg-ticks ticks-sent" title="Sent">✓</span>;
}

export default function ChatTab({ socket, onUnreadChange }) {
  const { user } = useAuth();
  const myId = user?.id?.toString();
  const canManageGroups = user?.role === 'admin' || user?.role === 'manager';

  const [groups, setGroups] = useState([]);
  const [users, setUsers] = useState([]);
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [convError, setConvError] = useState('');
  const [unreadDms, setUnreadDms] = useState({});
  const [onlineSet, setOnlineSet] = useState(new Set()); // set of userId strings

  const [showGroupForm, setShowGroupForm] = useState(false);
  const [editGroup, setEditGroup] = useState(null);
  const [groupForm, setGroupForm] = useState({ name: '', description: '', members: [] });
  const [groupFormError, setGroupFormError] = useState('');

  const bottomRef = useRef(null);
  const prevConvRef = useRef(null);

  // ── Total unread → parent ──────────────────────────────────────
  useEffect(() => {
    const total = Object.values(unreadDms).reduce((s, n) => s + n, 0);
    onUnreadChange?.(total);
  }, [unreadDms, onUnreadChange]);

  // ── Data fetching ──────────────────────────────────────────────
  const fetchGroups = useCallback(async () => {
    try { const { data } = await axios.get('/api/groups'); setGroups(data); }
    catch (err) { console.error('fetchGroups:', err.message); }
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/auth/users');
      setUsers(data.filter((u) => u._id?.toString() !== myId));
    } catch (err) { console.error('fetchUsers:', err.message); }
  }, [myId]);

  useEffect(() => { fetchGroups(); fetchUsers(); }, [fetchGroups, fetchUsers]);

  // ── Socket events ──────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    // Online presence
    const handleOnlineUsers = (list) => setOnlineSet(new Set(list));
    const handlePresence = ({ userId, online }) => {
      setOnlineSet((prev) => {
        const next = new Set(prev);
        if (online) next.add(userId); else next.delete(userId);
        return next;
      });
    };

    // Group message
    const handleNewMessage = (msg) => {
      if (activeConv?.type === 'group' && sid(msg.groupId) === activeConv.id) {
        setMessages((prev) => [...prev, msg]);
      }
    };

    // DM received
    const handleNewDm = (msg) => {
      const fromId = sid(msg.fromUser);
      const toId = msg.toUser?.toString();
      const isFromMe = fromId === myId;
      const otherUserId = isFromMe ? toId : fromId;

      if (activeConv?.type === 'dm' && activeConv.id === otherUserId) {
        setMessages((prev) => [...prev, msg]);
        // If it's from the other person, emit mark_read immediately
        if (!isFromMe) {
          socket.emit('mark_read', { fromUserId: fromId });
        }
      } else if (!isFromMe) {
        setUnreadDms((prev) => ({ ...prev, [fromId]: (prev[fromId] || 0) + 1 }));
      }
    };

    // Sender gets updated status for their message
    const handleStatusUpdate = ({ msgId, status }) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === msgId ? { ...m, status } : m))
      );
    };

    // All messages in a thread marked read by the recipient
    const handleMsgsRead = ({ byUserId, readAt }) => {
      if (activeConv?.type === 'dm' && activeConv.id === byUserId) {
        setMessages((prev) =>
          prev.map((m) =>
            sid(m.fromUser) === myId && m.status !== 'read'
              ? { ...m, status: 'read', readAt }
              : m
          )
        );
      }
    };

    socket.on('online_users', handleOnlineUsers);
    socket.on('presence_update', handlePresence);
    socket.on('new_message', handleNewMessage);
    socket.on('new_dm', handleNewDm);
    socket.on('msg_status_update', handleStatusUpdate);
    socket.on('msgs_read', handleMsgsRead);

    return () => {
      socket.off('online_users', handleOnlineUsers);
      socket.off('presence_update', handlePresence);
      socket.off('new_message', handleNewMessage);
      socket.off('new_dm', handleNewDm);
      socket.off('msg_status_update', handleStatusUpdate);
      socket.off('msgs_read', handleMsgsRead);
    };
  }, [socket, activeConv, myId]);

  // ── Scroll to bottom ───────────────────────────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ── Open conversation ──────────────────────────────────────────
  const openConv = async (conv) => {
    if (prevConvRef.current?.type === 'group' && socket) {
      socket.emit('leave_group', prevConvRef.current.id);
    }
    prevConvRef.current = conv;
    setActiveConv(conv);
    setMessages([]);
    setConvError('');

    if (conv.type === 'dm') {
      // Clear unread badge
      setUnreadDms((prev) => ({ ...prev, [conv.id]: 0 }));
    }

    setLoadingMsgs(true);
    try {
      if (conv.type === 'group') {
        socket?.emit('join_group', conv.id);
        const { data } = await axios.get(`/api/groups/${conv.id}/messages`);
        setMessages(data);
      } else {
        const { data } = await axios.get(`/api/messages/dm/${conv.id}`);
        setMessages(data);
        // Mark their messages as read (REST + socket)
        await axios.put(`/api/messages/dm/${conv.id}/read`).catch(() => {});
        socket?.emit('mark_read', { fromUserId: conv.id });
      }
    } catch (err) {
      setConvError(err.response?.data?.message || 'Failed to load messages.');
    } finally {
      setLoadingMsgs(false);
    }
  };

  // ── Send message ───────────────────────────────────────────────
  const sendMessage = (e) => {
    e.preventDefault();
    if (!input.trim() || !activeConv || !socket) return;
    if (activeConv.type === 'group') {
      socket.emit('group_message', { groupId: activeConv.id, text: input.trim() });
    } else {
      socket.emit('dm_message', { toUserId: activeConv.id, text: input.trim() });
    }
    setInput('');
  };

  // ── Group management ───────────────────────────────────────────
  const openCreateGroup = () => {
    setEditGroup(null);
    setGroupForm({ name: '', description: '', members: [] });
    setGroupFormError('');
    setShowGroupForm(true);
  };

  const openEditGroup = (group) => {
    setEditGroup(group);
    setGroupForm({
      name: group.name,
      description: group.description || '',
      members: group.members.map((m) => m._id?.toString()),
    });
    setGroupFormError('');
    setShowGroupForm(true);
  };

  const handleGroupFormSubmit = async (e) => {
    e.preventDefault();
    setGroupFormError('');
    try {
      if (editGroup) {
        await axios.put(`/api/groups/${editGroup._id}`, groupForm);
      } else {
        await axios.post('/api/groups', groupForm);
      }
      setShowGroupForm(false);
      fetchGroups();
    } catch (err) {
      setGroupFormError(err.response?.data?.message || 'Failed to save group.');
    }
  };

  const deleteGroup = async (id) => {
    if (!window.confirm('Delete this group and all its messages?')) return;
    try {
      await axios.delete(`/api/groups/${id}`);
      fetchGroups();
      if (activeConv?.id === id) setActiveConv(null);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete group.');
    }
  };

  const toggleMember = (userId) => {
    const id = userId.toString();
    setGroupForm((prev) => ({
      ...prev,
      members: prev.members.includes(id)
        ? prev.members.filter((mid) => mid !== id)
        : [...prev.members, id],
    }));
  };

  const formatTime = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="chat-layout">
      {/* ── Sidebar ── */}
      <div className="chat-sidebar">
        {/* Groups */}
        <div className="chat-section">
          <div className="chat-section-header">
            <span>Groups</span>
            {canManageGroups && (
              <button className="chat-add-btn" onClick={openCreateGroup} title="New group">+</button>
            )}
          </div>
          {groups.length === 0 ? (
            <p className="chat-empty-hint">
              {canManageGroups ? 'Create a group to get started.' : 'No groups yet.'}
            </p>
          ) : (
            groups.map((g) => (
              <div
                key={g._id}
                className={`chat-item ${activeConv?.id === g._id?.toString() ? 'active' : ''}`}
                onClick={() => openConv({ type: 'group', id: g._id?.toString(), name: g.name })}
              >
                <span className="chat-item-icon">#</span>
                <span className="chat-item-name">{g.name}</span>
                {canManageGroups && (
                  <div className="chat-item-actions">
                    <button onClick={(e) => { e.stopPropagation(); openEditGroup(g); }} title="Edit">&#9998;</button>
                    <button onClick={(e) => { e.stopPropagation(); deleteGroup(g._id?.toString()); }} title="Delete">&#10005;</button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Direct Messages */}
        <div className="chat-section">
          <div className="chat-section-header"><span>Direct Messages</span></div>
          {users.length === 0 ? (
            <p className="chat-empty-hint">No other users.</p>
          ) : (
            users.map((u) => {
              const uid = u._id?.toString();
              const unread = unreadDms[uid] || 0;
              const isOnline = onlineSet.has(uid);
              return (
                <div
                  key={uid}
                  className={`chat-item ${activeConv?.id === uid ? 'active' : ''}`}
                  onClick={() => openConv({ type: 'dm', id: uid, name: u.name })}
                >
                  <div className="chat-dm-avatar-wrap">
                    <div className="chat-dm-avatar">{u.name.slice(0, 1).toUpperCase()}</div>
                    {isOnline && <span className="online-dot" />}
                  </div>
                  <div className="chat-item-body">
                    <div className="chat-item-name">{u.name}</div>
                    <div className="chat-item-role">{u.role}</div>
                  </div>
                  {unread > 0 && (
                    <span className="unread-badge">{fmt(unread)}</span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── Chat area ── */}
      <div className="chat-main">
        {!activeConv ? (
          <div className="chat-placeholder">
            <div className="chat-placeholder-icon">&#128172;</div>
            <p>Select a group or a person to start chatting</p>
          </div>
        ) : (
          <>
            <div className="chat-header">
              {activeConv.type === 'dm' ? (
                <>
                  <div className="chat-header-avatar-wrap">
                    <div className="chat-header-avatar">
                      {activeConv.name.slice(0, 1).toUpperCase()}
                    </div>
                    {onlineSet.has(activeConv.id) && <span className="online-dot" />}
                  </div>
                  <div>
                    <div className="chat-header-name">{activeConv.name}</div>
                    <div className="chat-header-presence">
                      {onlineSet.has(activeConv.id) ? 'Online' : 'Offline'}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <span className="chat-header-icon">#</span>
                  <div>
                    <div className="chat-header-name">{activeConv.name}</div>
                    <div className="chat-header-presence">
                      {groups.find((g) => g._id?.toString() === activeConv.id)?.members?.length ?? 0} members
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="chat-messages">
              {loadingMsgs ? (
                <p className="chat-loading">Loading messages...</p>
              ) : convError ? (
                <p className="chat-loading" style={{ color: '#c53030' }}>{convError}</p>
              ) : messages.length === 0 ? (
                <p className="chat-loading">No messages yet. Say hello!</p>
              ) : (
                messages.map((msg) => {
                  const isMe = sid(msg.fromUser) === myId;
                  const authorName = isMe ? 'You' : (msg.fromUser?.name ?? 'Unknown');
                  const avatarLetter = authorName.slice(0, 1).toUpperCase();
                  return (
                    <div key={msg._id} className="slack-msg">
                      <div
                        className="slack-msg-avatar"
                        style={isMe ? { background: '#007a5a' } : undefined}
                      >
                        {avatarLetter}
                      </div>
                      <div className="slack-msg-body">
                        <div className="slack-msg-header">
                          <span className="slack-msg-author">{authorName}</span>
                          <span className="slack-msg-time">{formatTime(msg.createdAt)}</span>
                          {activeConv.type === 'dm' && isMe && (
                            <Ticks status={msg.status || 'sent'} isMe />
                          )}
                        </div>
                        <div className="slack-msg-text">{msg.text}</div>
                        {activeConv.type === 'dm' && isMe && msg.status === 'read' && msg.readAt && (
                          <div className="msg-read-time">Seen {formatTime(msg.readAt)}</div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            <form className="chat-input-row" onSubmit={sendMessage}>
              <input
                className="chat-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={socket ? `Message ${activeConv.name}...` : 'Connecting...'}
                disabled={!socket}
                autoFocus
              />
              <button type="submit" className="chat-send-btn" disabled={!input.trim() || !socket}>
                Send
              </button>
            </form>
          </>
        )}
      </div>

      {/* ── Group modal ── */}
      {showGroupForm && (
        <div className="modal-overlay" onClick={() => setShowGroupForm(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>{editGroup ? 'Edit Group' : 'Create Group'}</h3>
            {groupFormError && (
              <div className="alert alert-error" style={{ marginBottom: '1rem' }}>{groupFormError}</div>
            )}
            <form onSubmit={handleGroupFormSubmit}>
              <div className="form-group" style={{ marginBottom: '0.875rem' }}>
                <label>Group Name</label>
                <input
                  value={groupForm.name}
                  onChange={(e) => setGroupForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Backend Team"
                  required
                />
              </div>
              <div className="form-group" style={{ marginBottom: '0.875rem' }}>
                <label>Description</label>
                <input
                  value={groupForm.description}
                  onChange={(e) => setGroupForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Optional"
                />
              </div>
              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label>Members</label>
                <div className="member-list">
                  {users.length === 0 ? (
                    <p style={{ color: '#a0aec0', fontSize: '0.82rem' }}>No users found.</p>
                  ) : (
                    users.map((u) => {
                      const uid = u._id?.toString();
                      return (
                        <label key={uid} className="member-check">
                          <input
                            type="checkbox"
                            checked={groupForm.members.includes(uid)}
                            onChange={() => toggleMember(uid)}
                          />
                          <span>{u.name}</span>
                          <span className="member-role">{u.role}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary">
                  {editGroup ? 'Save Changes' : 'Create Group'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setShowGroupForm(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
