import { useState, useEffect } from 'react';
import axios from 'axios';
import { ISSUE_TYPES, PRIORITIES, STATUS_LIST } from '../utils/ticketMeta';

export const EMPTY_FORM = {
  title: '',
  description: '',
  issueType: 'Task',
  assignedTo: '',
  priority: 'Medium',
  estimatedLoad: '20',
  storyPoints: '',
  dueDate: '',
  status: 'Todo',
  labels: '',
  requiredSkills: '',
};

export default function TaskForm({
  isOpen = true,
  formData,
  setFormData,
  onSubmit,
  onCancel,
  isEditing,
  editingTaskId,
  editingTaskLoad = 0,
  editingTaskAssignee = '',
  engineers = [],
  occupancy = [],
}) {
  const [recs, setRecs] = useState([]);
  const [recLoading, setRecLoading] = useState(false);
  const [showRecs, setShowRecs] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setShowRecs(false);
      setRecs([]);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((p) => ({ ...p, [name]: value }));
  };

  const selectedEng = engineers.find((e) => e._id === formData.assignedTo);
  const engOccupancy = occupancy.find((o) => o._id === formData.assignedTo);
  const rawLoad = engOccupancy?.occupancy ?? 0;
  const currentLoad = isEditing && formData.assignedTo && formData.assignedTo === editingTaskAssignee
    ? Math.max(0, rawLoad - (Number(editingTaskLoad) || 0))
    : rawLoad;
  const newLoad = Number(formData.estimatedLoad) || 0;
  const projectedLoad = Math.min(currentLoad + newLoad, 100);
  const wouldExceed = Boolean(
    formData.assignedTo && formData.status !== 'Done' && currentLoad + newLoad > 100
  );

  const findBestMatch = async () => {
    setRecLoading(true);
    setShowRecs(true);
    try {
      const { data } = await axios.post('/api/tasks/recommend', {
        requiredSkills: formData.requiredSkills,
        estimatedLoad: Number(formData.estimatedLoad) || 20,
        excludeTaskId: editingTaskId || null,
      });
      setRecs(data.slice(0, 5));
    } catch {
      setRecs([]);
    } finally {
      setRecLoading(false);
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (wouldExceed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-box task-create-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tc-modal-header">
          <div>
            <h3 className="tc-modal-title">{isEditing ? 'Edit Ticket' : 'Create Ticket'}</h3>
            <p className="tc-modal-sub">
              {isEditing
                ? 'Update ticket details, assignee, or capacity estimate.'
                : 'Assign immediately to an engineer or leave unassigned in the backlog.'}
            </p>
          </div>
          <div className="tc-head-actions">
            <button
              type="button"
              className="btn btn-smart btn-sm"
              onClick={findBestMatch}
              disabled={recLoading}
            >
              {recLoading ? 'Analyzing…' : '✨ Smart Match'}
            </button>
            <button type="button" className="td-close-btn" onClick={onCancel} aria-label="Close">×</button>
          </div>
        </div>

        {showRecs && (
          <div className="smart-match-panel" style={{ marginTop: 0, marginBottom: '0.85rem' }}>
            <div className="smart-match-head">
              <span>Recommended Engineers (skills, free capacity, attendance &amp; experience)</span>
              <button type="button" className="link-btn" onClick={() => setShowRecs(false)}>Hide</button>
            </div>
            {recLoading ? (
              <div className="smart-match-empty">Scoring engineers…</div>
            ) : recs.length === 0 ? (
              <div className="smart-match-empty">No engineers available to rank.</div>
            ) : (
              <div className="smart-match-list">
                {recs.map((r, i) => (
                  <button
                    key={r._id}
                    type="button"
                    disabled={!r.canFit}
                    className={`smart-match-card ${formData.assignedTo === r._id ? 'selected' : ''} ${i === 0 && r.canFit ? 'best' : ''}`}
                    onClick={() => setFormData((p) => ({ ...p, assignedTo: r._id }))}
                  >
                    <div className="sm-top">
                      <span className="sm-name">
                        {i === 0 && r.canFit && '★ '}{r.name}
                      </span>
                      <span className={`sm-score ${r.score >= 70 ? 'score-hi' : r.score >= 45 ? 'score-mid' : 'score-lo'}`}>
                        {r.score}% match
                      </span>
                    </div>
                    <div className="sm-role">{r.role}</div>
                    <div className="sm-reasons">{r.reasons.join(' · ')}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="tc-form">
          <div className="form-grid tc-grid-top">
            <div className="form-group">
              <label htmlFor="task-type">Type</label>
              <select id="task-type" name="issueType" value={formData.issueType || 'Task'} onChange={handleChange}>
                {ISSUE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>{t.icon} {t.label}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="task-status">Status</label>
              <select id="task-status" name="status" value={formData.status || 'Todo'} onChange={handleChange}>
                {STATUS_LIST.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="task-priority">Priority</label>
              <select id="task-priority" name="priority" value={formData.priority || 'Medium'} onChange={handleChange}>
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>{p.icon} {p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-group full-width">
              <label htmlFor="task-title">Summary / Title *</label>
              <input
                id="task-title"
                name="title"
                type="text"
                value={formData.title}
                onChange={handleChange}
                placeholder="e.g. Fix SSO callback redirect loop"
                autoFocus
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
                placeholder="Acceptance criteria, context, or links..."
                rows={3}
              />
            </div>

            <div className="form-group full-width">
              <label htmlFor="task-engineer">Assignee</label>
              <select
                id="task-engineer"
                name="assignedTo"
                value={formData.assignedTo || ''}
                onChange={handleChange}
              >
                <option value="">○ Unassigned (Backlog)</option>
                {engineers.map((eng) => {
                  const occ = occupancy.find((o) => o._id === eng._id);
                  const load = isEditing && eng._id === editingTaskAssignee
                    ? Math.max(0, (occ?.occupancy ?? 0) - (Number(editingTaskLoad) || 0))
                    : (occ?.occupancy ?? 0);
                  return (
                    <option key={eng._id} value={eng._id} disabled={load >= 100 && formData.status !== 'Done'}>
                      {eng.name} ({eng.role}) — {load}% occupied{load >= 100 ? ' [FULL]' : ''}
                    </option>
                  );
                })}
              </select>
              {selectedEng && (
                <div className="occupancy-preview">
                  <div className="occ-bar-wrap">
                    <div
                      className={`occ-bar ${wouldExceed || projectedLoad >= 90 ? 'occ-danger' : projectedLoad >= 70 ? 'occ-warning' : 'occ-ok'}`}
                      style={{ width: `${Math.min(projectedLoad, 100)}%` }}
                    />
                  </div>
                  <span className={`occ-label ${wouldExceed ? 'occ-text-danger' : ''}`}>
                    {currentLoad}% current{newLoad > 0 ? ` → ${currentLoad + newLoad}% after ticket` : ''}
                    {wouldExceed && ' — exceeds 100%!'}
                  </span>
                </div>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="task-load">
                Estimated Load (%) <span className="form-hint">1–100</span>
              </label>
              <input
                id="task-load"
                name="estimatedLoad"
                type="number"
                value={formData.estimatedLoad}
                onChange={handleChange}
                placeholder="20"
                min="1"
                max="100"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-points">Story Points <span className="form-hint">(optional)</span></label>
              <input
                id="task-points"
                name="storyPoints"
                type="number"
                value={formData.storyPoints ?? ''}
                onChange={handleChange}
                placeholder="e.g. 3, 5, 8"
                min="0"
                max="100"
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-due">Due Date</label>
              <input
                id="task-due"
                name="dueDate"
                type="date"
                value={formData.dueDate || ''}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-labels">Labels <span className="form-hint">(comma-separated)</span></label>
              <input
                id="task-labels"
                name="labels"
                type="text"
                value={formData.labels || ''}
                onChange={handleChange}
                placeholder="e.g. frontend, auth, sprint-12"
              />
            </div>

            <div className="form-group full-width">
              <label htmlFor="task-skills">Required Skills <span className="form-hint">(comma-separated — powers Smart Match)</span></label>
              <input
                id="task-skills"
                name="requiredSkills"
                type="text"
                value={formData.requiredSkills || ''}
                onChange={handleChange}
                placeholder="e.g. React, Node.js, MongoDB"
              />
            </div>
          </div>

          <div className="tc-modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={wouldExceed || submitting}>
              {submitting ? 'Saving…' : isEditing ? 'Save Changes' : 'Create Ticket'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
