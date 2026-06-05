const ROLES = ['Frontend', 'Backend', 'Full-stack', 'DevOps', 'QA', 'Mobile', 'Data'];
const STATUSES = ['Available', 'Allocated', 'On Leave'];

export default function EngineerForm({ formData, setFormData, onSubmit, onCancel, isEditing }) {
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  return (
    <div className="card">
      <h2>{isEditing ? 'Edit Engineer' : 'Add Engineer'}</h2>
      <form onSubmit={onSubmit}>
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="name">Full Name</label>
            <input
              id="name"
              name="name"
              type="text"
              value={formData.name}
              onChange={handleChange}
              placeholder="e.g. Jane Smith"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              name="email"
              type="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="e.g. jane@company.com"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="role">Role</label>
            <select
              id="role"
              name="role"
              value={formData.role}
              onChange={handleChange}
              required
            >
              <option value="">Select role...</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>{r} Engineer</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="experience">Experience (years)</label>
            <input
              id="experience"
              name="experience"
              type="number"
              value={formData.experience}
              onChange={handleChange}
              placeholder="e.g. 3"
              min="0"
              max="50"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="status">Status</label>
            <select
              id="status"
              name="status"
              value={formData.status}
              onChange={handleChange}
              required
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="project">Current Project</label>
            <input
              id="project"
              name="project"
              type="text"
              value={formData.project}
              onChange={handleChange}
              placeholder="e.g. Project Apollo (optional)"
            />
          </div>

          <div className="form-group full-width">
            <label htmlFor="skills">Skills</label>
            <input
              id="skills"
              name="skills"
              type="text"
              value={formData.skills}
              onChange={handleChange}
              placeholder="e.g. React, Node.js, TypeScript, MongoDB"
            />
            <span className="form-hint">Comma-separated list of technologies and skills</span>
          </div>
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary">
            {isEditing ? 'Update Engineer' : 'Add Engineer'}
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
