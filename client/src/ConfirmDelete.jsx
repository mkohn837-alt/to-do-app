import { useState } from 'react';

/** Inline "are you sure?" step. On success the parent removes the item, and this with it. */
export default function ConfirmDelete({
  label,
  action = 'Delete',
  busyAction = 'Deleting…',
  onConfirm,
  onCancel,
  children,
}) {
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const confirm = async () => {
    setDeleting(true);
    setError('');
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  };

  return (
    <div
      className="board-confirm"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault(); // inside a dialog, only cancel this step
        if (!deleting) onCancel();
      }}
    >
      <p>{children}</p>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="form-actions">
        <button type="button" className="btn-danger" onClick={confirm} disabled={deleting}>
          {deleting ? busyAction : action}
        </button>
        <button type="button" className="btn-subtle" onClick={onCancel} disabled={deleting} autoFocus>
          Cancel
        </button>
      </div>
    </div>
  );
}
