import {
  STATUS_LIST,
  PRIORITIES,
  getIssueTypeMeta,
  getPriorityMeta,
  getLabelStyle,
  isTaskOverdue,
  formatShortDate,
} from '../utils/ticketMeta';

const STATUS_CLASS = {
  'Todo': 'task-status-todo',
  'In Progress': 'task-status-inprogress',
  'In Review': 'task-status-inreview',
  'Done': 'task-status-done',
  'Blocked': 'task-status-blocked',
};

function OccupancyBar({ value }) {
  const pct = Math.min(value, 100);
  const cls = value > 100 || pct >= 90 ? 'occ-danger' : pct >= 70 ? 'occ-warning' : 'occ-ok';
  return (
    <div className="occ-bar-wrap" title={`${value}% occupied`}>
      <div className={`occ-bar ${cls}`} style={{ width: `${pct}%` }} />
      <span className="occ-pct-label">{value}%</span>
    </div>
  );
}

export { OccupancyBar };

export default function TaskList({
  tasks,
  loading,
  engineers = [],
  occupancy = [],
  canManage = false,
  onStatusChange,
  onQuickAssign,
  onQuickPriority,
  onEdit,
  onDelete,
  onOpenTask,
  showEngineer = true,
}) {
  if (loading) {
    return <p className="state-message">Loading tasks...</p>;
  }

  if (tasks.length === 0) {
    return <p className="state-message">No tickets found.</p>;
  }

  const getOcc = (engId) => occupancy.find((o) => o._id === engId)?.occupancy ?? 0;

  return (
    <div className="table-wrapper">
      <table className="ticket-list-table">
        <thead>
          <tr>
            <th>Ticket</th>
            <th>Summary</th>
            {showEngineer && <th>Assignee</th>}
            <th>Status</th>
            <th>Priority</th>
            <th>Load / Pts</th>
            <th>Due</th>
            {onEdit && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const typeMeta = getIssueTypeMeta(task.issueType);
            const prioMeta = getPriorityMeta(task.priority);
            const subTotal = task.subtasks?.length || 0;
            const subDone = task.subtasks?.filter((s) => s.done).length || 0;
            const commentsCount = task.comments?.length || 0;
            const overdue = isTaskOverdue(task);
            const curEngId = task.assignedTo?._id || (typeof task.assignedTo === 'string' ? task.assignedTo : '');

            return (
              <tr
                key={task._id}
                className={onOpenTask ? 'row-clickable' : ''}
                onClick={() => onOpenTask?.(task)}
              >
                <td style={{ whiteSpace: 'nowrap' }}>
                  <div className="list-ticket-cell">
                    <span
                      className="issue-type-icon"
                      style={{ background: typeMeta.bg, color: typeMeta.color }}
                      title={typeMeta.label}
                    >
                      {typeMeta.icon}
                    </span>
                    <span className="ticket-badge">{task.ticketNumber}</span>
                  </div>
                </td>
                <td>
                  <div className="task-title">{task.title}</div>
                  {(task.labels?.length > 0 || subTotal > 0 || commentsCount > 0 || task.requiredSkills?.length > 0) && (
                    <div className="task-inline-meta">
                      {(task.labels || []).slice(0, 3).map((lb) => (
                        <span key={`lb-${lb}`} className="ticket-label-chip" style={getLabelStyle(lb)}>
                          {lb}
                        </span>
                      ))}
                      {subTotal > 0 && <span className="kanban-meta-chip">☑ {subDone}/{subTotal}</span>}
                      {commentsCount > 0 && <span className="kanban-meta-chip">💬 {commentsCount}</span>}
                      {(task.requiredSkills || []).slice(0, 2).map((sk) => (
                        <span key={sk} className="skill-tag skill-tag-xs">{sk}</span>
                      ))}
                    </div>
                  )}
                </td>
                {showEngineer && (
                  <td onClick={(e) => canManage && onQuickAssign && e.stopPropagation()}>
                    {canManage && onQuickAssign ? (
                      <select
                        className="inline-table-select"
                        value={curEngId}
                        onChange={(e) => onQuickAssign(task, e.target.value || null)}
                      >
                        <option value="">○ Unassigned</option>
                        {engineers.map((eng) => (
                          <option key={eng._id} value={eng._id}>
                            {eng.name} ({getOcc(eng._id)}%)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <>
                        <div className="eng-name">{task.assignedTo?.name || 'Unassigned'}</div>
                        <div className="eng-email">{task.assignedTo?.role || ''}</div>
                      </>
                    )}
                  </td>
                )}
                <td onClick={(e) => onStatusChange && e.stopPropagation()}>
                  {onStatusChange ? (
                    <select
                      className="inline-table-select"
                      value={task.status}
                      onChange={(e) => onStatusChange(task, e.target.value)}
                    >
                      {STATUS_LIST.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  ) : (
                    <span className={`task-status-badge ${STATUS_CLASS[task.status]}`}>
                      {task.status}
                    </span>
                  )}
                </td>
                <td onClick={(e) => canManage && onQuickPriority && e.stopPropagation()}>
                  {canManage && onQuickPriority ? (
                    <select
                      className="inline-table-select"
                      value={task.priority}
                      onChange={(e) => onQuickPriority(task, e.target.value)}
                    >
                      {PRIORITIES.map((p) => (
                        <option key={p.id} value={p.id}>{p.icon} {p.label}</option>
                      ))}
                    </select>
                  ) : (
                    <span className={`priority-badge priority-${task.priority.toLowerCase()}`}>
                      {prioMeta.icon} {task.priority}
                    </span>
                  )}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span className="load-badge">{task.estimatedLoad}%</span>
                    {task.storyPoints !== null && task.storyPoints !== undefined && (
                      <span className="story-points-badge">{task.storyPoints} pts</span>
                    )}
                  </div>
                </td>
                <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem' }}>
                  {task.dueDate ? (
                    <span className={overdue ? 'deadline-chip deadline-overdue' : ''} style={!overdue ? { color: 'var(--text-2)' } : undefined}>
                      {overdue ? '⚠ ' : ''}{formatShortDate(task.dueDate)}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-3)' }}>—</span>
                  )}
                </td>
                {onEdit && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="td-actions">
                      <button className="btn btn-edit" onClick={() => onEdit(task)}>Edit</button>
                      {onDelete && (
                        <button className="btn btn-delete" onClick={() => onDelete(task._id)}>Delete</button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
