import { useRef, useState } from 'react';

/** Single-field title form, shared by "Add list" and the inline rename on a column. */
export default function ListForm({ initialTitle = '', submitLabel, onSubmit, onCancel }) {
  const inputRef = useRef(null);
  const [title, setTitle] = useState(initialTitle);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    inputRef.current.focus();
    if (!title.trim()) return setError('List title is required.');
    setSaving(true);
    setError('');
    try {
      // The parent may close this form; if it stays open, it is ready for another title.
      await onSubmit(title.trim());
      setTitle('');
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  return (
    <form
      className="list-form"
      onSubmit={submit}
      onKeyDown={(e) => e.key === 'Escape' && !saving && onCancel()}
      noValidate
    >
      <label>
        List title
        <input
          ref={inputRef}
          value={title}
          maxLength={100}
          readOnly={saving}
          onChange={(e) => {
            setTitle(e.target.value);
            setError('');
          }}
          aria-invalid={!!error}
          autoFocus
        />
      </label>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="form-actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
        <button type="button" className="btn-subtle" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}
