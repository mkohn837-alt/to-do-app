import { useId, useState } from 'react';
import { COVERS, DEFAULT_COVER } from './covers.js';

/** Title + cover swatch form, shared by the create dialog and the inline editor on a card. */
export default function BoardForm({ board, submitLabel, onSubmit, onCancel }) {
  const swatchName = useId();
  const [title, setTitle] = useState(board?.title ?? '');
  const [cover, setCover] = useState(board?.cover_color ?? DEFAULT_COVER);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return setError('Board title is required.');
    setSaving(true);
    setError('');
    try {
      // On success the parent closes this form.
      await onSubmit({ title: title.trim(), cover_color: cover });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <form
      className="board-form"
      onSubmit={submit}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      noValidate
    >
      <div className="board-form-preview" style={{ background: COVERS[cover].color }} />
      <label>
        Board title
        <input
          value={title}
          maxLength={100}
          onChange={(e) => {
            setTitle(e.target.value);
            setError('');
          }}
          aria-invalid={!!error}
          autoFocus
        />
      </label>
      <fieldset className="swatches">
        <legend>Cover</legend>
        {Object.entries(COVERS).map(([id, { label, color }]) => (
          <label key={id} className="swatch" style={{ background: color }} title={label}>
            <input
              type="radio"
              name={swatchName}
              value={id}
              checked={cover === id}
              onChange={() => setCover(id)}
              aria-label={label}
            />
          </label>
        ))}
      </fieldset>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="form-actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
        <button type="button" className="btn-subtle" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
