import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import AuthAttachment from './AuthAttachment';

const sid = (v) => v?._id?.toString() ?? v?.toString() ?? null;
const fmt = (n) => (n > 99 ? '99+' : n);

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const QUICK_EMOJIS = ['👍', '❤️', '🎉', '😂', '🚀', '👀'];

const ENG_ROLES = ['Frontend', 'Backend', 'Full-stack', 'DevOps', 'QA', 'Mobile', 'Data'];

function fileIcon(mimeType) {
  if (!mimeType) return '📎';
  if (IMAGE_TYPES.has(mimeType)) return '🖼';
  if (mimeType === 'application/pdf') return '📄';
  if (mimeType.startsWith('video/')) return '🎬';
  if (mimeType.startsWith('audio/')) return '🎵';
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType === 'text/csv') return '📊';
  if (mimeType.includes('word') || mimeType.includes('document')) return '📝';
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return '📋';
  if (mimeType.includes('zip')) return '🗜';
  return '📎';
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Ticks({ status, isMe }) {
  if (!isMe) return null;
  if (status === 'read')      return <span className="msg-ticks ticks-read"      title="Seen">✓✓</span>;
  if (status === 'delivered') return <span className="msg-ticks ticks-delivered" title="Delivered">✓✓</span>;
  return <span className="msg-ticks ticks-sent" title="Sent">✓</span>;
}

function FileAttachment({ file }) {
  const isImage = IMAGE_TYPES.has(file.mimeType);
  const src = file.url.startsWith('http') ? file.url : file.url;
  if (isImage) {
    return (
      <div className="msg-img-wrap">
        <a href={src} target="_blank" rel="noreferrer">
          <img src={src} alt={file.name} className="msg-img" />
        </a>
        <div className="msg-img-name">{file.name}</div>
      </div>
    );
  }
  return (
    <a href={src} download={file.name} className="msg-file-card" target="_blank" rel="noreferrer">
      <span className="msg-file-icon">{fileIcon(file.mimeType)}</span>
      <div className="msg-file-info">
        <span className="msg-file-name">{file.name}</span>
        <span className="msg-file-size">{formatBytes(file.size)}</span>
      </div>
      <span className="msg-file-download" title="Download">↓</span>
    </a>
  );
}

function MemberAvatars({ memberIds, users, max = 5 }) {
  const shown = memberIds.slice(0, max);
  const extra = memberIds.length - shown.length;
  return (
    <div className="member-avatars">
      {shown.map((id) => {
        const u = users.find((u) => u._id?.toString() === id?.toString());
        return (
          <div key={id} className="member-avatar-sm" title={u?.name ?? 'Unknown'}>
            {(u?.name ?? '?').slice(0, 1).toUpperCase()}
          </div>
        );
      })}
      {extra > 0 && <div className="member-avatar-sm member-avatar-extra">+{extra}</div>}
    </div>
  );
}

const EMPTY_GROUP_FORM = { name: '', description: '', type: 'channel', projectName: '', members: [] };

export default function ChatTab({ socket, onUnreadChange }) {
  const { user } = useAuth();
  const myId = user?.id?.toString();
  const canManageGroups = user?.role === 'admin' || user?.role === 'manager';

  const [groups, setGroups]         = useState([]);
  const [users, setUsers]           = useState([]);
  const [engineers, setEngineers]   = useState([]); // for tech-role display
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages]     = useState([]);
  const [input, setInput]           = useState('');
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [convError, setConvError]   = useState('');
  const [unreadDms, setUnreadDms]   = useState({});
  const [onlineSet, setOnlineSet]   = useState(new Set());
  const [showMembers, setShowMembers] = useState(false);

  // File upload state
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef(null);

  // Advanced chat state
  const [typingUsers, setTypingUsers] = useState({}); // { userId: name }
  const [msgSearch, setMsgSearch]     = useState('');
  const [showSearch, setShowSearch]   = useState(false);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);

  // Group form state
  const [showGroupForm, setShowGroupForm]   = useState(false);
  const [editGroup, setEditGroup]           = useState(null);
  const [groupForm, setGroupForm]           = useState(EMPTY_GROUP_FORM);
  const [groupFormError, setGroupFormError] = useState('');
  const [roleFilter, setRoleFilter]         = useState('All'); // filter in member picker

  const bottomRef   = useRef(null);
  const prevConvRef = useRef(null);

  // ── Unread total → parent ──────────────────────────────────────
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

  const fetchEngineers = useCallback(async () => {
    try { const { data } = await axios.get('/api/engineers'); setEngineers(data); }
    catch (err) { console.error('fetchEngineers:', err.message); }
  }, []);

  const fetchUnread = useCallback(async () => {
    try { const { data } = await axios.get('/api/messages/unread'); setUnreadDms(data || {}); }
    catch { /* silent */ }
  }, []);

  useEffect(() => { fetchGroups(); fetchUsers(); fetchEngineers(); fetchUnread(); }, [fetchGroups, fetchUsers, fetchEngineers, fetchUnread]);

  // Build a map: userEmail → engineer tech-role
  const engRoleMap = engineers.reduce((acc, e) => {
    acc[e.email.toLowerCase()] = e.role;
    return acc;
  }, {});

  // Resolve tech role for a user
  const techRole = (u) => engRoleMap[u.email?.toLowerCase()] ?? u.role;

  // ── Socket events ──────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    const handleOnlineUsers  = (list) => setOnlineSet(new Set(list));
    const handlePresence     = ({ userId, online }) =>
      setOnlineSet((prev) => { const n = new Set(prev); online ? n.add(userId) : n.delete(userId); return n; });

    const handleConnect = () => {
      if (prevConvRef.current?.type === 'group') {
        socket.emit('join_group', prevConvRef.current.id);
      }
    };

    const handleDisconnect = () => {
      setTypingUsers({});
    };

    const handleNewMessage = (msg) => {
      if (activeConv?.type === 'group' && sid(msg.groupId) === activeConv.id) {
        setMessages((prev) => (prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]));
      }
    };

    const handleNewDm = (msg) => {
      const fromId = sid(msg.fromUser);
      const toId   = msg.toUser?.toString();
      const isFromMe = fromId === myId;
      const other  = isFromMe ? toId : fromId;
      if (activeConv?.type === 'dm' && activeConv.id === other) {
        setMessages((prev) => (prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]));
        if (!isFromMe) socket.emit('mark_read', { fromUserId: fromId });
      } else if (!isFromMe) {
        setUnreadDms((prev) => ({ ...prev, [fromId]: (prev[fromId] || 0) + 1 }));
      }
    };

    const handleStatusUpdate = ({ msgId, status }) =>
      setMessages((prev) => prev.map((m) => (m._id === msgId ? { ...m, status } : m)));

    const handleMsgsRead = ({ byUserId, readAt }) => {
      if (activeConv?.type === 'dm' && activeConv.id === byUserId)
        setMessages((prev) =>
          prev.map((m) =>
            sid(m.fromUser) === myId && m.status !== 'read' ? { ...m, status: 'read', readAt } : m
          )
        );
    };

    const handleTyping = ({ type, targetId, fromUserId, fromName }) => {
      if (fromUserId === myId) return;
      const matches = (type === 'group' && activeConv?.type === 'group' && targetId === activeConv.id)
        || (type === 'dm' && activeConv?.type === 'dm' && fromUserId === activeConv.id);
      if (matches) setTypingUsers((prev) => ({ ...prev, [fromUserId]: fromName }));
    };

    const handleStopTyping = ({ fromUserId }) => {
      setTypingUsers((prev) => {
        if (!prev[fromUserId]) return prev;
        const next = { ...prev };
        delete next[fromUserId];
        return next;
      });
    };

    const handleReactions = ({ msgId, reactions }) => {
      setMessages((prev) => prev.map((m) => (m._id === msgId ? { ...m, reactions } : m)));
    };

    const handleMsgDeleted = ({ msgId }) => {
      setMessages((prev) => prev.filter((m) => m._id !== msgId));
    };

    socket.on('connect',           handleConnect);
    socket.on('disconnect',        handleDisconnect);
    socket.on('online_users',      handleOnlineUsers);
    socket.on('presence_update',   handlePresence);
    socket.on('new_message',       handleNewMessage);
    socket.on('new_dm',            handleNewDm);
    socket.on('msg_status_update', handleStatusUpdate);
    socket.on('msgs_read',         handleMsgsRead);
    socket.on('user_typing',       handleTyping);
    socket.on('user_stop_typing',  handleStopTyping);
    socket.on('message_reactions', handleReactions);
    socket.on('message_deleted',   handleMsgDeleted);

    return () => {
      socket.off('connect',           handleConnect);
      socket.off('disconnect',        handleDisconnect);
      socket.off('online_users',      handleOnlineUsers);
      socket.off('presence_update',   handlePresence);
      socket.off('new_message',       handleNewMessage);
      socket.off('new_dm',            handleNewDm);
      socket.off('msg_status_update', handleStatusUpdate);
      socket.off('msgs_read',         handleMsgsRead);
      socket.off('user_typing',       handleTyping);
      socket.off('user_stop_typing',  handleStopTyping);
      socket.off('message_reactions', handleReactions);
      socket.off('message_deleted',   handleMsgDeleted);
    };
  }, [socket, activeConv, myId]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // ── Open conversation ──────────────────────────────────────────
  const openConv = async (conv) => {
    if (prevConvRef.current?.type === 'group' && socket)
      socket.emit('leave_group', prevConvRef.current.id);
    prevConvRef.current = conv;
    setActiveConv(conv);
    setMessages([]);
    setConvError('');
    setShowMembers(false);
    setTypingUsers({});
    setMsgSearch('');
    setShowSearch(false);
    clearPendingFile();
    if (conv.type === 'dm') setUnreadDms((prev) => ({ ...prev, [conv.id]: 0 }));
    setLoadingMsgs(true);
    try {
      if (conv.type === 'group') {
        socket?.emit('join_group', conv.id);
        const { data } = await axios.get(`/api/groups/${conv.id}/messages`);
        setMessages(data);
      } else {
        const { data } = await axios.get(`/api/messages/dm/${conv.id}`);
        setMessages(data);
        await axios.put(`/api/messages/dm/${conv.id}/read`).catch(() => {});
        socket?.emit('mark_read', { fromUserId: conv.id });
      }
    } catch (err) {
      setConvError(err.response?.data?.message || 'Failed to load messages.');
    } finally {
      setLoadingMsgs(false);
    }
  };

  // ── File handling ──────────────────────────────────────────────
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    if (file.size > 25 * 1024 * 1024) {
      setUploadError('File is too large. Maximum size is 25 MB.');
      e.target.value = '';
      return;
    }
    const previewUrl = IMAGE_TYPES.has(file.type) ? URL.createObjectURL(file) : null;
    setPendingFile({ file, previewUrl, uploading: false });
    e.target.value = '';
  };

  const clearPendingFile = () => {
    if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
    setPendingFile(null);
    setUploadError('');
  };

  // ── Send message ───────────────────────────────────────────────
  const sendMessage = async (e) => {
    e.preventDefault();
    if ((!input.trim() && !pendingFile) || !activeConv || !socket) return;
    let fileData = null;
    if (pendingFile) {
      setPendingFile((p) => ({ ...p, uploading: true }));
      try {
        const form = new FormData();
        form.append('file', pendingFile.file);
        const { data } = await axios.post('/api/upload', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        fileData = data;
      } catch (err) {
        setUploadError(err.response?.data?.message || 'Upload failed.');
        setPendingFile((p) => ({ ...p, uploading: false }));
        return;
      }
    }
    const text = input.trim();
    if (activeConv.type === 'group') {
      socket.emit('group_message', { groupId: activeConv.id, text, file: fileData });
    } else {
      socket.emit('dm_message', { toUserId: activeConv.id, text, file: fileData });
    }
    if (isTypingRef.current) {
      socket.emit('stop_typing', { type: activeConv.type, targetId: activeConv.id });
      isTypingRef.current = false;
    }
    clearTimeout(typingTimerRef.current);
    setInput('');
    clearPendingFile();
  };

  const handleInputChange = (e) => {
    setInput(e.target.value);
    if (!socket || !activeConv) return;
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit('typing', { type: activeConv.type, targetId: activeConv.id });
    }
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      if (isTypingRef.current) {
        socket.emit('stop_typing', { type: activeConv.type, targetId: activeConv.id });
        isTypingRef.current = false;
      }
    }, 1500);
  };

  const toggleReaction = (msgId, emoji) => {
    if (!socket) return;
    socket.emit('toggle_reaction', { msgId, emoji });
  };

  const deleteMessage = async (msgId) => {
    if (!window.confirm('Delete this message?')) return;
    try {
      await axios.delete(`/api/messages/${msgId}`);
      setMessages((prev) => prev.filter((m) => m._id !== msgId));
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete message.');
    }
  };

  // ── Group management ───────────────────────────────────────────
  const openCreateGroup = (defaultType = 'channel') => {
    setEditGroup(null);
    setGroupForm({ ...EMPTY_GROUP_FORM, type: defaultType });
    setGroupFormError('');
    setRoleFilter('All');
    setShowGroupForm(true);
  };

  const openEditGroup = (group) => {
    setEditGroup(group);
    setGroupForm({
      name: group.name,
      description: group.description || '',
      type: group.type || 'channel',
      projectName: group.projectName || '',
      members: group.members.map((m) => m._id?.toString()),
    });
    setGroupFormError('');
    setRoleFilter('All');
    setShowGroupForm(true);
  };

  const handleGroupFormSubmit = async (e) => {
    e.preventDefault();
    setGroupFormError('');
    if (groupForm.type === 'project' && !groupForm.projectName.trim()) {
      setGroupFormError('Project name is required for project groups.');
      return;
    }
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

  // Add all users whose engineer tech-role matches the given role
  const addAllByRole = (role) => {
    const toAdd = users
      .filter((u) => techRole(u) === role)
      .map((u) => u._id?.toString());
    setGroupForm((prev) => ({
      ...prev,
      members: [...new Set([...prev.members, ...toAdd])],
    }));
  };

  // Users visible in the member picker based on role filter
  const filteredUsers = roleFilter === 'All'
    ? users
    : users.filter((u) => techRole(u) === roleFilter);

  const formatTime = (ts) => {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const projectGroups = groups.filter((g) => g.type === 'project');
  const channels      = groups.filter((g) => g.type !== 'project');

  const activeGroupData = activeConv?.type === 'group'
    ? groups.find((g) => g._id?.toString() === activeConv.id)
    : null;

  const isSending = pendingFile?.uploading;
  const canSend   = (input.trim() || pendingFile) && !isSending && !!socket;

  // All users including me (for avatar display in header)
  const allUsers = user ? [{ _id: user.id, name: user.name, email: user.email, role: user.role }, ...users] : [...users];

  const visibleMessages = msgSearch.trim()
    ? messages.filter((m) => {
        const q = msgSearch.trim().toLowerCase();
        return (m.text || '').toLowerCase().includes(q)
          || (m.file?.name || '').toLowerCase().includes(q)
          || (m.fromUser?.name || '').toLowerCase().includes(q);
      })
    : messages;

  const typingNames = Object.values(typingUsers);

  return (
    <div className="chat-layout">
      {/* ── Sidebar ── */}
      <div className="chat-sidebar">

        {/* Project Groups section */}
        <div className="chat-section">
          <div className="chat-section-header">
            <span>Project Groups</span>
            {canManageGroups && (
              <button className="chat-add-btn" onClick={() => openCreateGroup('project')} title="New project group">+</button>
            )}
          </div>
          {projectGroups.length === 0 ? (
            <p className="chat-empty-hint">
              {canManageGroups ? 'Create a project group.' : 'No project groups yet.'}
            </p>
          ) : (
            projectGroups.map((g) => (
              <div
                key={g._id}
                className={`chat-item ${activeConv?.id === g._id?.toString() ? 'active' : ''}`}
                onClick={() => openConv({ type: 'group', id: g._id?.toString(), name: g.name })}
              >
                <span className="chat-item-icon">🗂</span>
                <div className="chat-item-body">
                  <div className="chat-item-name">{g.name}</div>
                  {g.projectName && <div className="chat-item-role">{g.projectName}</div>}
                </div>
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

        {/* Channels section */}
        <div className="chat-section">
          <div className="chat-section-header">
            <span>Channels</span>
            {canManageGroups && (
              <button className="chat-add-btn" onClick={() => openCreateGroup('channel')} title="New channel">+</button>
            )}
          </div>
          {channels.length === 0 ? (
            <p className="chat-empty-hint">
              {canManageGroups ? 'Create a channel.' : 'No channels yet.'}
            </p>
          ) : (
            channels.map((g) => (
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
                    <div className="chat-item-role">{techRole(u)}</div>
                  </div>
                  {unread > 0 && <span className="unread-badge">{fmt(unread)}</span>}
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
            <p>Select a project group, channel, or person to start chatting</p>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="chat-header">
              {activeConv.type === 'dm' ? (
                <>
                  <div className="chat-header-avatar-wrap">
                    <div className="chat-header-avatar">{activeConv.name.slice(0, 1).toUpperCase()}</div>
                    {onlineSet.has(activeConv.id) && <span className="online-dot" />}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="chat-header-name">{activeConv.name}</div>
                    <div className="chat-header-presence">
                      {onlineSet.has(activeConv.id) ? 'Online' : 'Offline'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn-members-toggle ${showSearch ? 'active' : ''}`}
                    onClick={() => { setShowSearch((s) => !s); if (showSearch) setMsgSearch(''); }}
                    title="Search messages"
                  >
                    ⌕ Search
                  </button>
                </>
              ) : (
                <>
                  <span className="chat-header-icon">
                    {activeGroupData?.type === 'project' ? '🗂' : '#'}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div className="chat-header-name">{activeConv.name}</div>
                      {activeGroupData?.type === 'project' && (
                        <span className="project-group-badge">project</span>
                      )}
                      {activeGroupData?.projectName && (
                        <span className="project-name-tag">{activeGroupData.projectName}</span>
                      )}
                    </div>
                    <div className="chat-header-presence" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span>{activeGroupData?.members?.length ?? 0} members</span>
                      {activeGroupData?.members?.length > 0 && (
                        <MemberAvatars
                          memberIds={activeGroupData.members.map((m) => m._id?.toString() ?? m?.toString())}
                          users={allUsers}
                        />
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn-members-toggle ${showSearch ? 'active' : ''}`}
                    onClick={() => { setShowSearch((s) => !s); if (showSearch) setMsgSearch(''); }}
                    title="Search messages"
                  >
                    ⌕ Search
                  </button>
                  {canManageGroups && activeGroupData && (
                    <button
                      className="btn-members-toggle"
                      onClick={() => setShowMembers((v) => !v)}
                      title="Show members"
                    >
                      👥 Members
                    </button>
                  )}
                </>
              )}
            </div>

            {showSearch && (
              <div className="chat-search-bar">
                <input
                  type="text"
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Search messages or filenames in this conversation…"
                  autoFocus
                />
                {msgSearch && (
                  <button type="button" className="link-btn" onClick={() => setMsgSearch('')}>Clear</button>
                )}
              </div>
            )}

            {/* Members panel (collapsible) */}
            {showMembers && activeGroupData && (
              <div className="members-panel">
                <div className="members-panel-title">
                  Members ({activeGroupData.members.length})
                </div>
                <div className="members-panel-list">
                  {activeGroupData.members.map((m) => {
                    const uid = m._id?.toString() ?? m?.toString();
                    const u   = users.find((u) => u._id?.toString() === uid);
                    if (!u) return null;
                    const isOnline = onlineSet.has(uid);
                    return (
                      <div key={uid} className="members-panel-item">
                        <div className="members-panel-avatar-wrap">
                          <div className="chat-dm-avatar">{u.name.slice(0, 1).toUpperCase()}</div>
                          {isOnline && <span className="online-dot" />}
                        </div>
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>{u.name}</div>
                          <div style={{ fontSize: '0.7rem', color: '#9e9e9e' }}>{techRole(u)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Messages */}
            <div className="chat-messages">
              {loadingMsgs ? (
                <p className="chat-loading">Loading messages...</p>
              ) : convError ? (
                <p className="chat-loading" style={{ color: '#c53030' }}>{convError}</p>
              ) : visibleMessages.length === 0 ? (
                <p className="chat-loading">{msgSearch ? 'No messages match your search.' : 'No messages yet. Say hello!'}</p>
              ) : (
                visibleMessages.map((msg) => {
                  const isMe       = sid(msg.fromUser) === myId;
                  const authorName = isMe ? 'You' : (msg.fromUser?.name ?? 'Unknown');
                  const canDelete  = isMe || (activeConv.type === 'group' && canManageGroups);
                  const groupedReactions = (msg.reactions || []).reduce((acc, r) => {
                    if (!acc[r.emoji]) acc[r.emoji] = { emoji: r.emoji, count: 0, mine: false };
                    acc[r.emoji].count++;
                    if (r.user?.toString() === myId) acc[r.emoji].mine = true;
                    return acc;
                  }, {});
                  const reactionList = Object.values(groupedReactions);

                  return (
                    <div key={msg._id} className="slack-msg">
                      <div className="slack-msg-avatar" style={isMe ? { background: '#007a5a' } : undefined}>
                        {authorName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="slack-msg-body">
                        <div className="slack-msg-header">
                          <span className="slack-msg-author">{authorName}</span>
                          <span className="slack-msg-time">{formatTime(msg.createdAt)}</span>
                          {activeConv.type === 'dm' && isMe && (
                            <Ticks status={msg.status || 'sent'} isMe />
                          )}
                        </div>
                        {msg.text && <div className="slack-msg-text">{msg.text}</div>}
                        {msg.file?.url && <AuthAttachment file={msg.file} />}
                        {reactionList.length > 0 && (
                          <div className="msg-reactions">
                            {reactionList.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                className={`reaction-pill ${r.mine ? 'mine' : ''}`}
                                onClick={() => toggleReaction(msg._id, r.emoji)}
                              >
                                {r.emoji} <span>{r.count}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {activeConv.type === 'dm' && isMe && msg.status === 'read' && msg.readAt && (
                          <div className="msg-read-time">Seen {formatTime(msg.readAt)}</div>
                        )}
                      </div>
                      <div className="msg-hover-bar">
                        {QUICK_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => toggleReaction(msg._id, em)}
                            title={`React ${em}`}
                          >
                            {em}
                          </button>
                        ))}
                        {canDelete && (
                          <button
                            type="button"
                            className="msg-del-btn"
                            onClick={() => deleteMessage(msg._id)}
                            title="Delete message"
                          >
                            🗑
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {typingNames.length > 0 && (
              <div className="chat-typing-bar">
                <span className="typing-dots"><i /><i /><i /></span>
                <span>
                  {typingNames.length === 1
                    ? `${typingNames[0]} is typing…`
                    : `${typingNames.slice(0, 2).join(', ')} are typing…`}
                </span>
              </div>
            )}

            {uploadError && <div className="chat-upload-error">{uploadError}</div>}

            {pendingFile && (
              <div className="chat-file-preview">
                {pendingFile.previewUrl
                  ? <img src={pendingFile.previewUrl} alt="preview" className="chat-preview-img" />
                  : <span className="chat-preview-icon">{fileIcon(pendingFile.file.type)}</span>}
                <div className="chat-preview-info">
                  <span className="chat-preview-name">{pendingFile.file.name}</span>
                  <span className="chat-preview-size">{formatBytes(pendingFile.file.size)}</span>
                </div>
                {isSending
                  ? <span className="chat-preview-uploading">Uploading...</span>
                  : <button className="chat-preview-remove" onClick={clearPendingFile} title="Remove">✕</button>}
              </div>
            )}

            <form className="chat-input-row" onSubmit={sendMessage}>
              <input ref={fileInputRef} type="file" style={{ display: 'none' }} onChange={handleFileChange}
                accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,video/mp4,video/webm,audio/mpeg,audio/wav" />
              <button type="button" className="chat-attach-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={!socket || isSending} title="Attach file">📎</button>
              <input
                className="chat-input"
                value={input}
                onChange={handleInputChange}
                placeholder={socket ? `Message ${activeConv.name}...` : 'Connecting...'}
                disabled={!socket || isSending}
                autoFocus
              />
              <button type="submit" className="chat-send-btn" disabled={!canSend}>
                {isSending ? '...' : 'Send'}
              </button>
            </form>
          </>
        )}
      </div>

      {/* ── Group / Project Group modal ── */}
      {showGroupForm && (
        <div className="modal-overlay" onClick={() => setShowGroupForm(false)}>
          <div className="modal-box modal-box-lg" onClick={(e) => e.stopPropagation()}>
            <h3>{editGroup ? 'Edit Group' : groupForm.type === 'project' ? 'Create Project Group' : 'Create Channel'}</h3>

            {/* Type toggle — only for new groups */}
            {!editGroup && (
              <div className="group-type-toggle">
                <button
                  type="button"
                  className={`group-type-btn ${groupForm.type === 'project' ? 'active' : ''}`}
                  onClick={() => setGroupForm((p) => ({ ...p, type: 'project' }))}
                >
                  🗂 Project Group
                </button>
                <button
                  type="button"
                  className={`group-type-btn ${groupForm.type === 'channel' ? 'active' : ''}`}
                  onClick={() => setGroupForm((p) => ({ ...p, type: 'channel' }))}
                >
                  # Channel
                </button>
              </div>
            )}

            {groupFormError && (
              <div className="alert alert-error" style={{ marginBottom: '0.875rem' }}>{groupFormError}</div>
            )}

            <form onSubmit={handleGroupFormSubmit}>
              <div className="form-grid" style={{ gridTemplateColumns: groupForm.type === 'project' ? '1fr 1fr' : '1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div className="form-group">
                  <label>{groupForm.type === 'project' ? 'Group Name' : 'Channel Name'}</label>
                  <input
                    value={groupForm.name}
                    onChange={(e) => setGroupForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder={groupForm.type === 'project' ? 'e.g. Alpha Squad' : 'e.g. general'}
                    required
                  />
                </div>
                {groupForm.type === 'project' && (
                  <div className="form-group">
                    <label>Project Name</label>
                    <input
                      value={groupForm.projectName}
                      onChange={(e) => setGroupForm((p) => ({ ...p, projectName: e.target.value }))}
                      placeholder="e.g. Mobile App v2.0"
                      required
                    />
                  </div>
                )}
              </div>

              <div className="form-group" style={{ marginBottom: '0.875rem' }}>
                <label>Description <span style={{ fontWeight: 400, textTransform: 'none' }}>(optional)</span></label>
                <input
                  value={groupForm.description}
                  onChange={(e) => setGroupForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder={groupForm.type === 'project' ? 'What is this project about?' : 'What is this channel for?'}
                />
              </div>

              {/* Members section */}
              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <label style={{ margin: 0 }}>
                    Members
                    <span style={{ fontWeight: 400, textTransform: 'none', marginLeft: '0.4rem' }}>
                      ({groupForm.members.length} selected)
                    </span>
                  </label>
                  {groupForm.members.length > 0 && (
                    <button type="button" className="clear-members-btn"
                      onClick={() => setGroupForm((p) => ({ ...p, members: [] }))}>
                      Clear all
                    </button>
                  )}
                </div>

                {/* Role filter pills */}
                <div className="role-filter-pills">
                  {['All', ...ENG_ROLES, 'manager', 'admin'].map((r) => {
                    const count = r === 'All' ? users.length : users.filter((u) => techRole(u) === r).length;
                    if (count === 0 && r !== 'All') return null;
                    return (
                      <button
                        key={r}
                        type="button"
                        className={`role-pill ${roleFilter === r ? 'active' : ''}`}
                        onClick={() => setRoleFilter(r)}
                      >
                        {r} <span className="role-pill-count">{count}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Quick-add by role (only for project groups) */}
                {groupForm.type === 'project' && roleFilter !== 'All' && roleFilter !== 'admin' && roleFilter !== 'manager' && (
                  <button
                    type="button"
                    className="quick-add-btn"
                    onClick={() => addAllByRole(roleFilter)}
                  >
                    + Add all {roleFilter} engineers
                  </button>
                )}

                <div className="member-list">
                  {filteredUsers.length === 0 ? (
                    <p style={{ color: '#a0aec0', fontSize: '0.82rem', padding: '0.5rem' }}>No users with this role.</p>
                  ) : (
                    filteredUsers.map((u) => {
                      const uid = u._id?.toString();
                      const tr  = techRole(u);
                      return (
                        <label key={uid} className="member-check">
                          <input
                            type="checkbox"
                            checked={groupForm.members.includes(uid)}
                            onChange={() => toggleMember(uid)}
                          />
                          <div className="member-check-info">
                            <span className="member-check-name">{u.name}</span>
                            <span className="member-check-email">{u.email}</span>
                          </div>
                          <span className={`member-role-tag role-tag-${tr.toLowerCase().replace(/[^a-z]/g, '')}`}>{tr}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn-primary">
                  {editGroup ? 'Save Changes' : groupForm.type === 'project' ? 'Create Project Group' : 'Create Channel'}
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
