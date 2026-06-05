const STATUS_CLASS = {
  'Todo': 'task-status-todo',
  'In Progress': 'task-status-inprogress',
  'In Review': 'task-status-inreview',
  'Done': 'task-status-done',
  'Blocked': 'task-status-blocked',
};

const PRIORITY_CLASS = {
  'Low': 'priority-low',
  'Medium': 'priority-medium',
  'High': 'priority-high',
  'Critical': 'priority-critical',
};

function OccupancyBar({ value }) {
  const pct = Math.min(value, 100);
  const cls = pct >= 90 ? 'occ-danger' : pct >= 70 ? 'occ-warning' : 'occ-ok';
  return (
    <div className="occ-bar-wrap" title={`${pct}% occupied`}>
      <div className={`occ-bar ${cls}`} style={{ width: `${pct}%` }} />
      <span className="occ-pct-label">{pct}%</span>
    </div>
  );
}

export { OccupancyBar };

export default function TaskList({ tasks, loading, onEdit, onDelete, showEngineer = true }) {
  if (loading) {
    return <p className="state-message">Loading tasks...</p>;
  }

  if (tasks.length === 0) {
    return <p className="state-message">No tasks found.</p>;
  }

  return (
    <div className="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>Ticket</th>
            <th>Title</th>
            {showEngineer && <th>Assigned To</th>}
            <th>Status</th>
            <th>Priority</th>
            <th>Load</th>
            <th>Due</th>
            {onEdit && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task._id}>
              <td>
                <span className="ticket-badge">{task.ticketNumber}</span>
              </td>
              <td>
                <div className="task-title">{task.title}</div>
                {task.description && (
                  <div className="task-desc">{task.description}</div>
                )}
              </td>
              {showEngineer && (
                <td>
                  <div className="eng-name">{task.assignedTo?.name}</div>
                  <div className="eng-email">{task.assignedTo?.role}</div>
                </td>
              )}
              <td>
                <span className={`task-status-badge ${STATUS_CLASS[task.status]}`}>
                  {task.status}
                </span>
              </td>
              <td>
                <span className={`priority-badge ${PRIORITY_CLASS[task.priority]}`}>
                  {task.priority}
                </span>
              </td>
              <td>
                <span className="load-badge">{task.estimatedLoad}%</span>
              </td>
              <td style={{ whiteSpace: 'nowrap', color: '#718096', fontSize: '0.82rem' }}>
                {task.dueDate
                  ? new Date(task.dueDate).toLocaleDateString()
                  : <span style={{ color: '#a0aec0' }}>—</span>}
              </td>
              {onEdit && (
                <td>
                  <div className="td-actions">
                    <button className="btn btn-edit" onClick={() => onEdit(task)}>Edit</button>
                    {onDelete && (
                      <button className="btn btn-delete" onClick={() => onDelete(task._id)}>Delete</button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
