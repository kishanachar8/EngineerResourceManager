const EMPTY_FORM = {
  title: '',
  description: '',
  assignedTo: '',
  priority: 'Medium',
  estimatedLoad: '',
  dueDate: '',
  status: 'Todo',
};

export { EMPTY_FORM };

export default function TaskForm({ formData, setFormData, onSubmit, onCancel, isEditing, engineers, occupancy }) {
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((p) => ({ ...p, [name]: value }));
  };

  const selectedEng = engineers.find((e) => e._id === formData.assignedTo);
  const engOccupancy = occupancy.find((o) => o._id === formData.assignedTo);
  const currentLoad = engOccupancy?.occupancy ?? 0;
  const newLoad = Number(formData.estimatedLoad) || 0;
  const projectedLoad = Math.min(currentLoad + newLoad, 100);
  const wouldExceed = currentLoad + newLoad > 100;

  return (
    <div className="card">
      <h2>{isEditing ? 'Edit Task' : 'Assign New Task'}</h2>
      <form onSubmit={onSubmit}>
        <div className="form-grid">
          <div className="form-group full-width">
            <label htmlFor="task-title">Task Title</label>
            <input
              id="task-title"
              name="title"
              type="text"
              value={formData.title}
              onChange={handleChange}
              placeholder="e.g. Implement OAuth login flow"
              required
            />
          </div>

          <div className="form-group full-width">
            <label htmlFor="task-desc">Description</label>
            <textarea
              id="task-desc"
              name="description"
              value={formData.description}
              onChange={handleChange}
              placeholder="Describe what needs to be done..."
              rows={3}
            />
          </div>

          <div className="form-group">
            <label htmlFor="task-engineer">Assign To</label>
            <select
              id="task-engineer"
              name="assignedTo"
              value={formData.assignedTo}
              onChange={handleChange}
              required
            >
              <option value="">— Select engineer —</option>
              {engineers.map((eng) => {
                const occ = occupancy.find((o) => o._id === eng._id);
                const load = occ?.occupancy ?? 0;
                return (
                  <option key={eng._id} value={eng._id} disabled={load >= 100}>
                    {eng.name} ({eng.role}) — {load}% occupied{load >= 100 ? ' [FULL]' : ''}
                  </option>
                );
              })}
            </select>
            {selectedEng && (
              <div className="occupancy-preview">
                <div className="occ-bar-wrap">
                  <div
                    className={`occ-bar ${projectedLoad >= 90 ? 'occ-danger' : projectedLoad >= 70 ? 'occ-warning' : 'occ-ok'}`}
                    style={{ width: `${projectedLoad}%` }}
                  />
                </div>
                <span className={`occ-label ${wouldExceed ? 'occ-text-danger' : ''}`}>
                  {currentLoad}% current{newLoad > 0 ? ` → ${projectedLoad}% after task` : ''}
                  {wouldExceed && ' — exceeds 100%!'}
                </span>
              </div>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="task-priority">Priority</label>
            <select id="task-priority" name="priority" value={formData.priority} onChange={handleChange}>
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="task-load">
              Estimated Load (%)
              <span className="form-hint" style={{ marginLeft: '0.4rem' }}>1–100</span>
            </label>
            <input
              id="task-load"
              name="estimatedLoad"
              type="number"
              value={formData.estimatedLoad}
              onChange={handleChange}
              placeholder="e.g. 30"
              min="1"
              max="100"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="task-due">Due Date</label>
            <input
              id="task-due"
              name="dueDate"
              type="date"
              value={formData.dueDate}
              onChange={handleChange}
            />
          </div>

          {isEditing && (
            <div className="form-group">
              <label htmlFor="task-status">Status</label>
              <select id="task-status" name="status" value={formData.status} onChange={handleChange}>
                {['Todo', 'In Progress', 'In Review', 'Done', 'Blocked'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={wouldExceed && !isEditing}>
            {isEditing ? 'Update Task' : 'Assign Task'}
          </button>
          {isEditing && (
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
