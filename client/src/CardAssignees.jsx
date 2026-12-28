import { useState } from 'react';

/** Who is assigned to a card. Only board members can be, so the choices are the members. */
export default function CardAssignees({ card, members, canEdit, onAssign }) {
  const [error, setError] = useState('');
  const shown = canEdit ? members : members.filter((m) => card.assignees.includes(m.user_id));

  const toggle = async (userId, assigned) => {
    setError('');
    try {
      await onAssign(card.id, userId, assigned);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="card-dialog-section" role="group" aria-labelledby="card-assignees-heading">
      <h3 id="card-assignees-heading">Assignees</h3>
      {!shown.length && <p className="muted">Nobody is assigned.</p>}
      <ul className="checklist">
        {shown.map(({ user_id: id, email }) => (
          <li key={id}>
            {canEdit ? (
              <label>
                <input
                  type="checkbox"
                  checked={card.assignees.includes(id)}
                  onChange={(e) => toggle(id, e.target.checked)}
                />
                <span>{email}</span>
              </label>
            ) : (
              <span className="break-anywhere">{email}</span>
            )}
          </li>
        ))}
      </ul>
      {error && <span className="field-error" role="alert">{error}</span>}
    </section>
  );
}
