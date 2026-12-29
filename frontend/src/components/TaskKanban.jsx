import { useState, useEffect, useRef } from 'react';
import {
  STATUS_COLUMNS,
  ISSUE_TYPES,
  PRIORITIES,
  getIssueTypeMeta,
  getPriorityMeta,
  getStatusMeta,
  getInitials,
  getAvatarColor,
  getLabelStyle,
  isTaskOverdue,
  formatShortDate,
} from '../utils/ticketMeta';

export default function TaskKanban({
  tasks,
  engineers = [],
  occupancy = [],
  groupBy = 'status', // 'status' | 'assignee'
  canManage = false,
  onStatusChange,
  onQuickAssign,
  onQuickPriority,
  onQuickCreate,
  onOpenTask,
  showEngineer = true,
}) {
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverCol, setDragOverCol] = useState(null);

  // Inline "+ Add card" state per column
  const [addingColId, setAddingColId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftType, setDraftType] = useState('Task');
  const [draftPriority, setDraftPriority] = useState('Medium');
  const [draftAssignee, setDraftAssignee] = useState('');
  const [draftSaving, setDraftSaving] = useState(false);

  // Inline card popovers
  const [assigneePopoverId, setAssigneePopoverId] = useState(null);
  const [priorityPopoverId, setPriorityPopoverId] = useState(null);
  const [assigneeSearch, setAssigneeSearch] = useState('');
  const boardRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (!e.target.closest('.card-popover-wrap')) {
        setAssigneePopoverId(null);
        setPriorityPopoverId(null);
        setAssigneeSearch('');
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const getOcc = (engId) => occupancy.find((o) => o._id === engId)?.occupancy ?? 0;

  // Build columns based on groupBy mode
  const columns = groupBy === 'assignee'
    ? [
        {
          id: 'unassigned',
          label: 'Unassigned',
          subtitle: 'Backlog',
          color: '#64748b',
          isUnassigned: true,
        },
        ...engineers.map((eng) => {
          const load = getOcc(eng._id);
          return {
            id: eng._id,
            label: eng.name,
            subtitle: eng.role,
            color: getAvatarColor(eng.name),
            load,
            engineer: eng,
          };
        }),
      ]
    : STATUS_COLUMNS;

  const getColTasks = (col) => {
    if (groupBy === 'assignee') {
      if (col.id === 'unassigned') return tasks.filter((t) => !t.assignedTo?._id && !t.assignedTo);
      return tasks.filter((t) => (t.assignedTo?._id || t.assignedTo) === col.id);
    }
    return tasks.filter((t) => t.status === col.id);
  };

  const handleDragStart = (e, task) => {
    setDraggingId(task._id);
    e.dataTransfer.setData('text/plain', task._id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDrop = (e, col) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain') || draggingId;
    setDragOverCol(null);
    setDraggingId(null);
    if (!taskId) return;
    const task = tasks.find((t) => t._id === taskId);
    if (!task) return;

    if (groupBy === 'assignee') {
      const targetAssigneeId = col.id === 'unassigned' ? null : col.id;
      const curAssigneeId = task.assignedTo?._id || (typeof task.assignedTo === 'string' ? task.assignedTo : null);
      if (curAssigneeId !== targetAssigneeId) {
        onQuickAssign?.(task, targetAssigneeId);
      }
    } else if (task.status !== col.id) {
      onStatusChange?.(task, col.id);
    }
  };

  const openQuickAdd = (col) => {
    setAddingColId(col.id);
    setDraftTitle('');
    setDraftType('Task');
    setDraftPriority('Medium');
    setDraftAssignee(groupBy === 'assignee' && col.id !== 'unassigned' ? col.id : '');
  };

  const closeQuickAdd = () => {
    setAddingColId(null);
    setDraftTitle('');
  };

  const submitQuickAdd = async (e, col) => {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title || draftSaving) return;
    setDraftSaving(true);
    try {
      await onQuickCreate?.({
        title,
        issueType: draftType,
        priority: draftPriority,
        status: groupBy === 'status' ? col.id : 'Todo',
        assignedTo: groupBy === 'assignee'
          ? (col.id === 'unassigned' ? null : col.id)
          : (draftAssignee || null),
        estimatedLoad: 15,
      });
      setDraftTitle('');
      setAddingColId(null);
    } finally {
      setDraftSaving(false);
    }
  };

  const filteredEngOptions = engineers.filter((eng) => {
    if (!assigneeSearch.trim()) return true;
    const q = assigneeSearch.trim().toLowerCase();
    return eng.name.toLowerCase().includes(q) || eng.role.toLowerCase().includes(q);
  });

  const anyPopoverOpen = Boolean(assigneePopoverId || priorityPopoverId);

  return (
    <div
      ref={boardRef}
      className={`kanban-board ${groupBy === 'assignee' ? 'kanban-board-swimlanes' : ''}`}
    >
      {anyPopoverOpen && (
        <div
          className="card-popover-backdrop"
          onClick={(e) => {
            e.stopPropagation();
            setAssigneePopoverId(null);
            setPriorityPopoverId(null);
            setAssigneeSearch('');
          }}
        />
      )}
      {columns.map((col) => {
        const colTasks = getColTasks(col);
        const colLoadPct = col.load ?? 0;

        return (
          <div
            key={col.id}
            className={`kanban-col ${dragOverCol === col.id ? 'drag-over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragOverCol(col.id); }}
            onDragLeave={() => setDragOverCol((c) => (c === col.id ? null : c))}
            onDrop={(e) => handleDrop(e, col)}
          >
            <div className="kanban-col-header">
              {groupBy === 'assignee' ? (
                col.isUnassigned ? (
                  <span className="kanban-col-avatar unassigned">○</span>
                ) : (
                  <span
                    className="kanban-col-avatar"
                    style={{ background: col.color }}
                  >
                    {getInitials(col.label)}
                  </span>
                )
              ) : (
                <span className="kanban-col-dot" style={{ background: col.color }} />
              )}
              <div className="kanban-col-title-wrap">
                <span className="kanban-col-title">{col.label}</span>
                {groupBy === 'assignee' && col.subtitle && (
                  <span className="kanban-col-sub">{col.subtitle}</span>
                )}
              </div>
              <span className="kanban-col-count">{colTasks.length}</span>
            </div>

            {groupBy === 'assignee' && !col.isUnassigned && (
              <div className="kanban-col-load-bar">
                <div className="occ-bar-wrap" style={{ height: '5px', flex: 1 }}>
                  <div
                    className={`occ-bar ${colLoadPct >= 90 ? 'occ-danger' : colLoadPct >= 70 ? 'occ-warning' : 'occ-ok'}`}
                    style={{ width: `${Math.min(colLoadPct, 100)}%` }}
                  />
                </div>
                <span className={`kanban-col-load-txt ${colLoadPct >= 90 ? 'text-danger' : ''}`}>
                  {colLoadPct}%
                </span>
              </div>
            )}

            <div className="kanban-col-body">
              {colTasks.length === 0 && addingColId !== col.id ? (
                <div className="kanban-empty">
                  {groupBy === 'assignee' ? 'Drop card to assign' : 'Drop cards here'}
                </div>
              ) : (
                colTasks.map((task) => {
                  const typeMeta = getIssueTypeMeta(task.issueType);
                  const prioMeta = getPriorityMeta(task.priority);
                  const statusMeta = getStatusMeta(task.status);
                  const subTotal = task.subtasks?.length || 0;
                  const subDone = task.subtasks?.filter((s) => s.done).length || 0;
                  const commentsCount = task.comments?.length || 0;
                  const overdue = isTaskOverdue(task);
                  const assignee = task.assignedTo;
                  const isAssigned = Boolean(assignee?.name);
                  const curEngId = assignee?._id || (typeof assignee === 'string' ? assignee : '');

                  return (
                    <div
                      key={task._id}
                      className={`kanban-card ${draggingId === task._id ? 'dragging' : ''} ${assigneePopoverId === task._id || priorityPopoverId === task._id ? 'popover-open' : ''}`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, task)}
                      onDragEnd={() => { setDraggingId(null); setDragOverCol(null); }}
                      onClick={() => onOpenTask?.(task)}
                    >
                      <div className="kanban-card-top">
                        <div className="kanban-card-key-group">
                          <span
                            className="issue-type-icon"
                            style={{ background: typeMeta.bg, color: typeMeta.color }}
                            title={typeMeta.label}
                          >
                            {typeMeta.icon}
                          </span>
                          <span className="ticket-badge">{task.ticketNumber}</span>
                        </div>

                        <div
                          className="card-popover-wrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canManage && onQuickPriority ? (
                            <button
                              type="button"
                              className={`priority-badge priority-${task.priority.toLowerCase()} priority-btn`}
                              title="Click to change priority"
                              onClick={() => {
                                setAssigneePopoverId(null);
                                setPriorityPopoverId((prev) => (prev === task._id ? null : task._id));
                              }}
                            >
                              {prioMeta.icon} {task.priority}
                            </button>
                          ) : (
                            <span className={`priority-badge priority-${task.priority.toLowerCase()}`}>
                              {prioMeta.icon} {task.priority}
                            </span>
                          )}

                          {priorityPopoverId === task._id && (
                            <div className="card-popover card-popover-right">
                              <div className="popover-title">Set Priority</div>
                              {PRIORITIES.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  className={`popover-item ${task.priority === p.id ? 'active' : ''}`}
                                  onClick={() => {
                                    setPriorityPopoverId(null);
                                    if (p.id !== task.priority) onQuickPriority(task, p.id);
                                  }}
                                >
                                  <span style={{ color: p.color, width: '20px', textAlign: 'center' }}>{p.icon}</span>
                                  <span>{p.label}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="kanban-card-title">{task.title}</div>

                      {groupBy === 'assignee' && (
                        <div className="kanban-card-status-line">
                          <span className="kanban-col-dot" style={{ background: statusMeta.color, width: '7px', height: '7px' }} />
                          <span>{task.status}</span>
                        </div>
                      )}

                      {(task.labels?.length > 0 || task.requiredSkills?.length > 0) && (
                        <div className="kanban-tags">
                          {(task.labels || []).slice(0, 3).map((lb) => (
                            <span key={`lb-${lb}`} className="ticket-label-chip" style={getLabelStyle(lb)}>
                              {lb}
                            </span>
                          ))}
                          {(task.requiredSkills || []).slice(0, 2).map((sk) => (
                            <span key={`sk-${sk}`} className="skill-tag skill-tag-xs">{sk}</span>
                          ))}
                        </div>
                      )}

                      {subTotal > 0 && (
                        <div className="kanban-sub-progress">
                          <div className="kanban-sub-track">
                            <div style={{ width: `${(subDone / subTotal) * 100}%` }} />
                          </div>
                          <span>☑ {subDone}/{subTotal}</span>
                        </div>
                      )}

                      <div className="kanban-card-foot">
                        <span className="load-badge" title="Estimated load">{task.estimatedLoad}%</span>
                        {task.storyPoints !== null && task.storyPoints !== undefined && (
                          <span className="story-points-badge" title="Story points">{task.storyPoints} pts</span>
                        )}
                        {task.dueDate && (
                          <span className={`deadline-chip ${overdue ? 'deadline-overdue' : ''}`}>
                            {overdue ? '⚠ ' : ''}{formatShortDate(task.dueDate)}
                          </span>
                        )}
                        {commentsCount > 0 && (
                          <span className="kanban-meta-chip">💬 {commentsCount}</span>
                        )}

                        {showEngineer && (
                          <div
                            className="card-popover-wrap card-assignee-wrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canManage && onQuickAssign ? (
                              <button
                                type="button"
                                className={`kanban-assignee-btn ${isAssigned ? 'assigned' : 'unassigned'}`}
                                style={isAssigned ? { background: getAvatarColor(assignee.name) } : undefined}
                                title={isAssigned ? `Assigned to ${assignee.name} — click to reassign` : 'Click to assign engineer'}
                                onClick={() => {
                                  setPriorityPopoverId(null);
                                  setAssigneeSearch('');
                                  setAssigneePopoverId((prev) => (prev === task._id ? null : task._id));
                                }}
                              >
                                {isAssigned ? getInitials(assignee.name) : '+'}
                              </button>
                            ) : isAssigned ? (
                              <span
                                className="kanban-assignee"
                                style={{ background: getAvatarColor(assignee.name) }}
                                title={assignee.name}
                              >
                                {getInitials(assignee.name)}
                              </span>
                            ) : (
                              <span className="kanban-assignee unassigned" title="Unassigned">?</span>
                            )}

                            {assigneePopoverId === task._id && (
                              <div className="card-popover card-popover-assignee">
                                <div className="popover-title">Assign to</div>
                                <input
                                  type="text"
                                  className="popover-search"
                                  placeholder="Search engineer…"
                                  value={assigneeSearch}
                                  onChange={(e) => setAssigneeSearch(e.target.value)}
                                  autoFocus
                                />
                                <div className="popover-scroll">
                                  <button
                                    type="button"
                                    className={`popover-item ${!curEngId ? 'active' : ''}`}
                                    onClick={() => {
                                      setAssigneePopoverId(null);
                                      if (curEngId) onQuickAssign(task, null);
                                    }}
                                  >
                                    <span className="mini-avatar unassigned">○</span>
                                    <div className="popover-eng-info">
                                      <span className="popover-eng-name">Unassigned</span>
                                      <span className="popover-eng-role">Move to backlog</span>
                                    </div>
                                  </button>
                                  {filteredEngOptions.map((eng) => {
                                    const rawOcc = getOcc(eng._id);
                                    const baseOcc = curEngId === eng._id
                                      ? Math.max(0, rawOcc - (task.status !== 'Done' ? task.estimatedLoad : 0))
                                      : rawOcc;
                                    const over = task.status !== 'Done' && curEngId !== eng._id && baseOcc + task.estimatedLoad > 100;
                                    return (
                                      <button
                                        key={eng._id}
                                        type="button"
                                        disabled={over}
                                        className={`popover-item ${curEngId === eng._id ? 'active' : ''}`}
                                        onClick={() => {
                                          setAssigneePopoverId(null);
                                          if (curEngId !== eng._id) onQuickAssign(task, eng._id);
                                        }}
                                      >
                                        <span
                                          className="mini-avatar"
                                          style={{ background: getAvatarColor(eng.name) }}
                                        >
                                          {getInitials(eng.name)}
                                        </span>
                                        <div className="popover-eng-info">
                                          <span className="popover-eng-name">{eng.name}</span>
                                          <span className="popover-eng-role">{eng.role}</span>
                                        </div>
                                        <span className={`popover-occ ${over || rawOcc >= 90 ? 'text-danger' : rawOcc >= 70 ? 'text-warning' : 'text-success'}`}>
                                          {rawOcc}%
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Inline quick card composer (Jira/ClickUp style) */}
              {canManage && onQuickCreate && (
                addingColId === col.id ? (
                  <form className="quick-add-card" onSubmit={(e) => submitQuickAdd(e, col)}>
                    <textarea
                      className="quick-add-input"
                      rows={2}
                      placeholder="What needs to be done?"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          submitQuickAdd(e, col);
                        } else if (e.key === 'Escape') {
                          closeQuickAdd();
                        }
                      }}
                      autoFocus
                    />
                    <div className="quick-add-meta">
                      <select
                        value={draftType}
                        onChange={(e) => setDraftType(e.target.value)}
                        title="Issue type"
                      >
                        {ISSUE_TYPES.map((t) => (
                          <option key={t.id} value={t.id}>{t.icon} {t.label}</option>
                        ))}
                      </select>
                      <select
                        value={draftPriority}
                        onChange={(e) => setDraftPriority(e.target.value)}
                        title="Priority"
                      >
                        {PRIORITIES.map((p) => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                      {groupBy === 'status' && (
                        <select
                          value={draftAssignee}
                          onChange={(e) => setDraftAssignee(e.target.value)}
                          title="Assign to"
                        >
                          <option value="">Unassigned</option>
                          {engineers.map((eng) => (
                            <option key={eng._id} value={eng._id}>
                              {eng.name} ({getOcc(eng._id)}%)
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="quick-add-actions">
                      <button type="submit" className="btn btn-primary btn-sm" disabled={!draftTitle.trim() || draftSaving}>
                        {draftSaving ? 'Adding…' : 'Add Card'}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={closeQuickAdd}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="kanban-add-trigger"
                    onClick={() => openQuickAdd(col)}
                  >
                    + Add card
                  </button>
                )
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
