const STATUS_CLASS = {
  'Available': 'status-available',
  'Allocated': 'status-allocated',
  'On Leave':  'status-on-leave',
};

export default function EngineerList({ engineers, loading, onEdit, onDelete }) {
  if (loading) {
    return (
      <div className="card">
        <h2>Team Roster</h2>
        <p className="state-message">Loading engineers...</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Team Roster ({engineers.length})</h2>

      {engineers.length === 0 ? (
        <p className="state-message">No engineers added yet. Use the form above to get started.</p>
      ) : (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Engineer</th>
                <th>Role</th>
                <th>Skills</th>
                <th>Exp.</th>
                <th>Status</th>
                <th>Project</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {engineers.map((eng) => (
                <tr key={eng._id}>
                  <td>
                    <div className="eng-name">{eng.name}</div>
                    <div className="eng-email">{eng.email}</div>
                  </td>
                  <td>
                    <span className="role-badge">{eng.role}</span>
                  </td>
                  <td>
                    <div className="skills-list">
                      {eng.skills.length > 0
                        ? eng.skills.map((skill) => (
                            <span key={skill} className="skill-tag">{skill}</span>
                          ))
                        : <span style={{ color: '#a0aec0', fontSize: '0.82rem' }}>—</span>
                      }
                    </div>
                  </td>
                  <td>{eng.experience} yr{eng.experience !== 1 ? 's' : ''}</td>
                  <td>
                    <span className={`status-badge ${STATUS_CLASS[eng.status]}`}>
                      {eng.status}
                    </span>
                  </td>
                  <td>{eng.project || <span style={{ color: '#a0aec0' }}>—</span>}</td>
                  <td>
                    <div className="td-actions">
                      <button className="btn btn-edit" onClick={() => onEdit(eng)}>
                        Edit
                      </button>
                      <button className="btn btn-delete" onClick={() => onDelete(eng._id)}>
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
