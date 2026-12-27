import { useState } from 'react';

/** Inline editor for a card's title and description. */
export default function CardForm({ card, onSubmit, onCancel }) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!title.trim()) return setError('Card title is required.');
    setSaving(true);
    setError('');
    try {
      // On success the parent closes this form.
      await onSubmit({ title: title.trim(), description: description.trim() || null });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <form
      className="list-form"
      onSubmit={submit}
      onKeyDown={(e) => e.key === 'Escape' && !saving && onCancel()}
      noValidate
    >
      <label>
        Card title
        <input
          value={title}
          maxLength={200}
          readOnly={saving}
          onChange={(e) => {
            setTitle(e.target.value);
            setError('');
          }}
          aria-invalid={!!error}
          autoFocus
        />
      </label>
      <label>
        Description (optional)
        <textarea
          value={description}
          maxLength={2000}
          rows={4}
          readOnly={saving}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="form-actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn-subtle" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}
