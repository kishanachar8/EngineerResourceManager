import { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  STATUS_LIST,
  ISSUE_TYPES,
  PRIORITIES,
  getIssueTypeMeta,
  getStatusMeta,
  getInitials,
  getAvatarColor,
  getLabelStyle,
  isTaskOverdue,
} from '../utils/ticketMeta';

export default function TaskDetailModal({
  task,
  socket,
  engineers = [],
  occupancy = [],
  onClose,
  onTaskUpdated,
  onEdit,
  onDelete,
  canManage,
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState(task);
  const [commentText, setCommentText] = useState('');
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeFeedTab, setActiveFeedTab] = useState('comments'); // 'comments' | 'activity'

  // Inline editable fields for managers
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newSkill, setNewSkill] = useState('');

  // Smart Match inside detail modal
  const [recs, setRecs] = useState([]);
  const [recLoading, setRecLoading] = useState(false);
  const [showRecs, setShowRecs] = useState(false);

  useEffect(() => {
    setCurrent(task);
    setTitleDraft(task?.title || '');
    setDescDraft(task?.description || '');
    setEditingTitle(false);
    setEditingDesc(false);
    setShowRecs(false);
  }, [task?._id]);

  // Keep synced if parent updates the task externally (e.g., socket event)
  useEffect(() => {
    if (task && current && task._id === current._id) {
      setCurrent(task);
    }
  }, [task]);

  useEffect(() => {
    if (!socket || !task?._id) return;
    const onComment = ({ taskId, comment }) => {
      if (taskId === task._id) {
        setCurrent((prev) => {
          if (!prev) return prev;
          if (prev.comments?.some((c) => c._id === comment._id)) return prev;
          const next = { ...prev, comments: [...(prev.comments || []), comment] };
          onTaskUpdated?.(next);
          return next;
        });
      }
    };
    const onCommentDeleted = ({ taskId, commentId }) => {
      if (taskId === task._id) {
        setCurrent((prev) => {
          if (!prev) return prev;
          const next = { ...prev, comments: (prev.comments || []).filter((c) => c._id !== commentId) };
          onTaskUpdated?.(next);
          return next;
        });
      }
    };
    const onSubtasksUpdated = ({ taskId, subtasks }) => {
      if (taskId === task._id) {
        setCurrent((prev) => {
          if (!prev) return prev;
          const next = { ...prev, subtasks };
          onTaskUpdated?.(next);
          return next;
        });
      }
    };
    socket.on('task_comment_added', onComment);
    socket.on('task_comment_deleted', onCommentDeleted);
    socket.on('task_subtasks_updated', onSubtasksUpdated);
    return () => {
      socket.off('task_comment_added', onComment);
      socket.off('task_comment_deleted', onCommentDeleted);
      socket.off('task_subtasks_updated', onSubtasksUpdated);
    };
  }, [socket, task?._id, onTaskUpdated]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!current) return null;

  const typeMeta = getIssueTypeMeta(current.issueType);
  const statusMeta = getStatusMeta(current.status);
  const overdue = isTaskOverdue(current);
  const subTotal = current.subtasks?.length || 0;
  const subDone = current.subtasks?.filter((s) => s.done).length || 0;
  const curEngId = current.assignedTo?._id || (typeof current.assignedTo === 'string' ? current.assignedTo : '');
  const getOcc = (engId) => occupancy.find((o) => o._id === engId)?.occupancy ?? 0;

  const patchTask = async (payload, successMsg) => {
    try {
      const { data } = await axios.put(`/api/tasks/${current._id}`, payload);
      setCurrent(data);
      onTaskUpdated?.(data);
      if (successMsg) toast.success(successMsg);
      return data;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed.');
      return null;
    }
  };

  const handleSaveTitle = async () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === current.title) {
      setTitleDraft(current.title);
      return;
    }
    await patchTask({ title: trimmed }, 'Title updated');
  };

  const handleSaveDesc = async () => {
    setEditingDesc(false);
    if (descDraft === (current.description || '')) return;
    await patchTask({ description: descDraft }, 'Description updated');
  };

  const handleAddLabel = async (e) => {
    e.preventDefault();
    const val = newLabel.trim();
    if (!val) return;
    const existing = current.labels || [];
    if (existing.some((l) => l.toLowerCase() === val.toLowerCase())) {
      setNewLabel('');
      return;
    }
    const ok = await patchTask({ labels: [...existing, val] });
    if (ok) setNewLabel('');
  };

  const handleRemoveLabel = async (label) => {
    await patchTask({ labels: (current.labels || []).filter((l) => l !== label) });
  };

  const handleAddSkill = async (e) => {
    e.preventDefault();
    const val = newSkill.trim();
    if (!val) return;
    const existing = current.requiredSkills || [];
    if (existing.some((s) => s.toLowerCase() === val.toLowerCase())) {
      setNewSkill('');
      return;
    }
    const ok = await patchTask({ requiredSkills: [...existing, val] });
    if (ok) setNewSkill('');
  };

  const handleRemoveSkill = async (skill) => {
    await patchTask({ requiredSkills: (current.requiredSkills || []).filter((s) => s !== skill) });
  };

  const handleSmartMatch = async () => {
    setRecLoading(true);
    setShowRecs(true);
    try {
      const { data } = await axios.post('/api/tasks/recommend', {
        requiredSkills: current.requiredSkills || [],
        estimatedLoad: current.estimatedLoad || 15,
        excludeTaskId: current._id,
      });
      setRecs(data.slice(0, 4));
    } catch {
      setRecs([]);
    } finally {
      setRecLoading(false);
    }
  };

  const handleAddSubtask = async (e) => {
    e.preventDefault();
    if (!subtaskTitle.trim()) return;
    try {
      const { data } = await axios.post(`/api/tasks/${current._id}/subtasks`, { title: subtaskTitle.trim() });
      const next = { ...current, subtasks: data };
      setCurrent(next);
      onTaskUpdated?.(next);
      setSubtaskTitle('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add subtask.');
    }
  };

  const handleToggleSubtask = async (sub) => {
    try {
      const { data } = await axios.put(`/api/tasks/${current._id}/subtasks/${sub._id}`, { done: !sub.done });
      const next = { ...current, subtasks: data };
      setCurrent(next);
      onTaskUpdated?.(next);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update subtask.');
    }
  };

  const handleDeleteSubtask = async (subId) => {
    try {
      const { data } = await axios.delete(`/api/tasks/${current._id}/subtasks/${subId}`);
      const next = { ...current, subtasks: data };
      setCurrent(next);
      onTaskUpdated?.(next);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to remove subtask.');
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || busy) return;
    setBusy(true);
    try {
      const { data } = await axios.post(`/api/tasks/${current._id}/comments`, { text: commentText.trim() });
      setCurrent((prev) => {
        if (prev.comments?.some((c) => c._id === data._id)) return prev;
        const next = { ...prev, comments: [...(prev.comments || []), data] };
        onTaskUpdated?.(next);
        return next;
      });
      setCommentText('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to post comment.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteComment = async (commentId) => {
    try {
      await axios.delete(`/api/tasks/${current._id}/comments/${commentId}`);
      const next = { ...current, comments: current.comments.filter((c) => c._id !== commentId) };
      setCurrent(next);
      onTaskUpdated?.(next);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete comment.');
    }
  };

  const sortedHistory = [...(current.history || [])].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-box task-detail-modal task-detail-jira"
        role="dialog"
        aria-modal="true"
        aria-label={`Ticket ${current.ticketNumber}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header bar */}
        <div className="td-modal-header">
          <div className="td-modal-badges">
            <span
              className="issue-type-pill"
              style={{ background: typeMeta.bg, color: typeMeta.color }}
            >
              {typeMeta.icon} {typeMeta.label}
            </span>
            <span className="ticket-badge">{current.ticketNumber}</span>
            {overdue && <span className="deadline-chip deadline-overdue">⚠ Overdue</span>}
          </div>
          <div className="td-header-actions">
            {canManage && onDelete && (
              <button
                type="button"
                className="btn btn-delete btn-sm"
                onClick={() => { onClose(); onDelete(current._id); }}
              >
                Delete
              </button>
            )}
            <button type="button" className="td-close-btn" onClick={onClose} aria-label="Close">×</button>
          </div>
        </div>

        {/* Two-column Jira/ClickUp layout */}
        <div className="td-jira-grid">
          {/* ── Left main column ── */}
          <div className="td-main-col">
            {/* Inline editable title */}
            {canManage && editingTitle ? (
              <input
                className="td-title-input"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={handleSaveTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveTitle();
                  if (e.key === 'Escape') { setTitleDraft(current.title); setEditingTitle(false); }
                }}
                autoFocus
              />
            ) : (
              <h3
                className={`td-modal-title ${canManage ? 'td-editable' : ''}`}
                title={canManage ? 'Click to edit title' : undefined}
                onClick={() => { if (canManage) { setTitleDraft(current.title); setEditingTitle(true); } }}
              >
                {current.title}
              </h3>
            )}

            {/* Description */}
            <div className="td-section" style={{ marginTop: '0.6rem' }}>
              <div className="td-section-title">Description</div>
              {canManage && editingDesc ? (
                <div className="td-desc-editor">
                  <textarea
                    rows={4}
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    placeholder="Add detailed context, steps, or acceptance criteria…"
                    autoFocus
                  />
                  <div className="td-desc-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveDesc}>Save</button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => { setDescDraft(current.description || ''); setEditingDesc(false); }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`td-modal-desc ${canManage ? 'td-editable-box' : ''}`}
                  onClick={() => { if (canManage) { setDescDraft(current.description || ''); setEditingDesc(true); } }}
                >
                  {current.description || (
                    <span className="td-placeholder">
                      {canManage ? 'Click to add a description…' : 'No description provided.'}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Subtasks Checklist */}
            <div className="td-section">
              <div className="td-section-title">
                Subtasks / Checklist {subTotal > 0 && `(${subDone}/${subTotal})`}
              </div>
              {subTotal > 0 && (
                <div className="occ-bar-wrap" style={{ marginBottom: '0.6rem' }}>
                  <div className="occ-bar occ-ok" style={{ width: `${(subDone / subTotal) * 100}%` }} />
                </div>
              )}
              <div className="subtask-list">
                {(current.subtasks || []).map((sub) => (
                  <div key={sub._id} className={`subtask-item ${sub.done ? 'done' : ''}`}>
                    <label className="subtask-check">
                      <input
                        type="checkbox"
                        checked={sub.done}
                        onChange={() => handleToggleSubtask(sub)}
                      />
                      <span>{sub.title}</span>
                    </label>
                    <button
                      type="button"
                      className="subtask-del"
                      onClick={() => handleDeleteSubtask(sub._id)}
                      title="Remove"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <form onSubmit={handleAddSubtask} className="subtask-add-row">
                <input
                  type="text"
                  value={subtaskTitle}
                  onChange={(e) => setSubtaskTitle(e.target.value)}
                  placeholder="Add checklist item…"
                />
                <button type="submit" className="btn btn-secondary btn-sm">Add</button>
              </form>
            </div>

            {/* Comments & Activity Tabs */}
            <div className="td-section">
              <div className="td-feed-tabs">
                <button
                  type="button"
                  className={`td-feed-tab ${activeFeedTab === 'comments' ? 'active' : ''}`}
                  onClick={() => setActiveFeedTab('comments')}
                >
                  Comments ({current.comments?.length || 0})
                </button>
                <button
                  type="button"
                  className={`td-feed-tab ${activeFeedTab === 'activity' ? 'active' : ''}`}
                  onClick={() => setActiveFeedTab('activity')}
                >
                  Activity ({sortedHistory.length})
                </button>
              </div>

              {activeFeedTab === 'comments' ? (
                <>
                  <div className="comment-list">
                    {(current.comments || []).length === 0 ? (
                      <p className="td-empty">No comments yet. Start the discussion below.</p>
                    ) : (
                      current.comments.map((c) => {
                        const isMine = c.author?.toString() === user?.id?.toString();
                        return (
                          <div key={c._id} className="comment-item">
                            <div
                              className="comment-avatar"
                              style={{ background: getAvatarColor(c.authorName || '?') }}
                            >
                              {getInitials(c.authorName)}
                            </div>
                            <div className="comment-body">
                              <div className="comment-head">
                                <span className="comment-author">{c.authorName}</span>
                                <span className={`acc-role-badge ${c.authorRole}`}>{c.authorRole}</span>
                                <span className="comment-time">
                                  {new Date(c.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </span>
                                {(isMine || canManage) && (
                                  <button
                                    type="button"
                                    className="comment-del"
                                    onClick={() => handleDeleteComment(c._id)}
                                    title="Delete comment"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                              <div className="comment-text">{c.text}</div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <form onSubmit={handleAddComment} className="comment-form">
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Write a comment…"
                    />
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !commentText.trim()}>
                      {busy ? '…' : 'Post'}
                    </button>
                  </form>
                </>
              ) : (
                <div className="td-history-list">
                  {sortedHistory.length === 0 ? (
                    <p className="td-empty">No activity recorded yet.</p>
                  ) : (
                    sortedHistory.map((h) => (
                      <div key={h._id} className="td-history-item">
                        <span
                          className="mini-avatar"
                          style={{ background: getAvatarColor(h.actorName) }}
                        >
                          {getInitials(h.actorName)}
                        </span>
                        <div className="td-history-body">
                          <strong>{h.actorName}</strong> {h.summary || `updated ${h.field}`}
                          <div className="td-history-time">
                            {new Date(h.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── Right Details Sidebar (Jira/ClickUp style) ── */}
          <aside className="td-side-col">
            <div className="td-side-card">
              <div className="td-side-heading">Details</div>

              {/* Status */}
              <div className="td-field">
                <label>Status</label>
                <div className="td-status-wrap">
                  <span className="kanban-col-dot" style={{ background: statusMeta.color }} />
                  <select
                    className="status-select td-full-select"
                    value={current.status}
                    onChange={(e) => patchTask({ status: e.target.value }, `Moved to ${e.target.value}`)}
                  >
                    {STATUS_LIST.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>

              {/* Assignee */}
              <div className="td-field">
                <div className="td-field-head">
                  <label>Assignee</label>
                  {canManage && (
                    <button
                      type="button"
                      className="link-btn"
                      style={{ fontSize: '0.72rem' }}
                      onClick={handleSmartMatch}
                    >
                      ✨ Smart Match
                    </button>
                  )}
                </div>
                {canManage ? (
                  <select
                    className="status-select td-full-select"
                    value={curEngId}
                    onChange={(e) => patchTask(
                      { assignedTo: e.target.value || null },
                      e.target.value ? 'Assignee updated' : 'Moved to unassigned'
                    )}
                  >
                    <option value="">○ Unassigned (Backlog)</option>
                    {engineers.map((eng) => (
                      <option key={eng._id} value={eng._id}>
                        {eng.name} ({getOcc(eng._id)}%)
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="td-static-val">
                    {current.assignedTo?.name || 'Unassigned'}
                  </div>
                )}

                {showRecs && (
                  <div className="td-smart-recs">
                    {recLoading ? (
                      <span className="td-empty">Scoring…</span>
                    ) : recs.map((r) => (
                      <button
                        key={r._id}
                        type="button"
                        disabled={!r.canFit}
                        className={`td-rec-btn ${curEngId === r._id ? 'selected' : ''}`}
                        onClick={async () => {
                          await patchTask({ assignedTo: r._id }, `Assigned to ${r.name}`);
                          setShowRecs(false);
                        }}
                      >
                        <span>{r.name}</span>
                        <span className={`sm-score ${r.score >= 70 ? 'score-hi' : r.score >= 45 ? 'score-mid' : 'score-lo'}`}>
                          {r.score}%
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Priority */}
              <div className="td-field">
                <label>Priority</label>
                {canManage ? (
                  <select
                    className="status-select td-full-select"
                    value={current.priority}
                    onChange={(e) => patchTask({ priority: e.target.value }, `Priority → ${e.target.value}`)}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p.id} value={p.id}>{p.icon} {p.label}</option>
                    ))}
                  </select>
                ) : (
                  <span className={`priority-badge priority-${current.priority.toLowerCase()}`}>{current.priority}</span>
                )}
              </div>

              {/* Issue Type */}
              <div className="td-field">
                <label>Type</label>
                {canManage ? (
                  <select
                    className="status-select td-full-select"
                    value={current.issueType || 'Task'}
                    onChange={(e) => patchTask({ issueType: e.target.value }, `Type → ${e.target.value}`)}
                  >
                    {ISSUE_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.icon} {t.label}</option>
                    ))}
                  </select>
                ) : (
                  <div className="td-static-val">{typeMeta.icon} {typeMeta.label}</div>
                )}
              </div>

              {/* Due Date */}
              <div className="td-field">
                <label>Due Date</label>
                {canManage ? (
                  <input
                    type="date"
                    className="td-side-input"
                    value={current.dueDate ? current.dueDate.slice(0, 10) : ''}
                    onChange={(e) => patchTask({ dueDate: e.target.value || null }, 'Due date updated')}
                  />
                ) : (
                  <div className="td-static-val">
                    {current.dueDate ? new Date(current.dueDate).toLocaleDateString() : '—'}
                  </div>
                )}
              </div>

              {/* Load & Story Points */}
              <div className="td-field-row">
                <div className="td-field">
                  <label>Load (%)</label>
                  {canManage ? (
                    <input
                      type="number"
                      min="1"
                      max="100"
                      className="td-side-input"
                      defaultValue={current.estimatedLoad}
                      key={`load-${current._id}-${current.estimatedLoad}`}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 1 && v <= 100 && v !== current.estimatedLoad) {
                          patchTask({ estimatedLoad: v }, `Load → ${v}%`);
                        }
                      }}
                    />
                  ) : (
                    <span className="load-badge">{current.estimatedLoad}%</span>
                  )}
                </div>
                <div className="td-field">
                  <label>Points</label>
                  {canManage ? (
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="—"
                      className="td-side-input"
                      defaultValue={current.storyPoints ?? ''}
                      key={`pts-${current._id}-${current.storyPoints}`}
                      onBlur={(e) => {
                        const raw = e.target.value;
                        const v = raw === '' ? null : Number(raw);
                        if (v !== current.storyPoints) {
                          patchTask({ storyPoints: v }, 'Points updated');
                        }
                      }}
                    />
                  ) : (
                    <span className="story-points-badge">
                      {current.storyPoints ?? '—'}
                    </span>
                  )}
                </div>
              </div>

              {/* Labels */}
              <div className="td-field">
                <label>Labels</label>
                <div className="td-chip-wrap">
                  {(current.labels || []).map((lb) => (
                    <span key={lb} className="ticket-label-chip" style={getLabelStyle(lb)}>
                      {lb}
                      {canManage && (
                        <button type="button" className="chip-x" onClick={() => handleRemoveLabel(lb)}>×</button>
                      )}
                    </span>
                  ))}
                  {(!current.labels || current.labels.length === 0) && !canManage && (
                    <span className="td-static-muted">None</span>
                  )}
                </div>
                {canManage && (
                  <form onSubmit={handleAddLabel} className="td-mini-form">
                    <input
                      type="text"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="+ Add label"
                    />
                  </form>
                )}
              </div>

              {/* Required Skills */}
              <div className="td-field">
                <label>Required Skills</label>
                <div className="td-chip-wrap">
                  {(current.requiredSkills || []).map((sk) => (
                    <span key={sk} className="skill-tag skill-tag-xs">
                      {sk}
                      {canManage && (
                        <button type="button" className="chip-x" onClick={() => handleRemoveSkill(sk)}>×</button>
                      )}
                    </span>
                  ))}
                  {(!current.requiredSkills || current.requiredSkills.length === 0) && !canManage && (
                    <span className="td-static-muted">None</span>
                  )}
                </div>
                {canManage && (
                  <form onSubmit={handleAddSkill} className="td-mini-form">
                    <input
                      type="text"
                      value={newSkill}
                      onChange={(e) => setNewSkill(e.target.value)}
                      placeholder="+ Add skill"
                    />
                  </form>
                )}
              </div>

              {/* Reporter / Dates */}
              <div className="td-meta-foot">
                <div><span>Reporter:</span> <strong>{current.createdBy?.name || '—'}</strong></div>
                <div><span>Created:</span> {new Date(current.createdAt).toLocaleDateString()}</div>
                <div><span>Updated:</span> {new Date(current.updatedAt).toLocaleDateString()}</div>
              </div>
            </div>
          </aside>
        </div>

        {canManage && onEdit && (
          <div className="td-modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { onClose(); onEdit(current); }}>
              Open Full Editor
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
