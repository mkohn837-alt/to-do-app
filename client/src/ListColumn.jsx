import { useState } from 'react';
import ListForm from './ListForm.jsx';

export default function ListColumn({ list, onRename, onDelete }) {
  const [mode, setMode] = useState('view'); // 'view' | 'edit' | 'delete'
  const [returnFocus, setReturnFocus] = useState(null); // the button that opened the last mode
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const open = (next) => {
    setError('');
    setReturnFocus(next);
    setMode(next);
  };
  const close = () => setMode('view');

  const confirmDelete = async () => {
    setDeleting(true);
    setError('');
    try {
      await onDelete(list.id); // removes this column
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  };

  if (mode === 'edit') {
    return (
      <li className="list-column">
        <ListForm
          initialTitle={list.title}
          submitLabel="Save"
          onSubmit={async (title) => {
            await onRename(list.id, title);
            close();
          }}
          onCancel={close}
        />
      </li>
    );
  }

  return (
    <li className="list-column">
      <h2>{list.title}</h2>
      {mode === 'delete' ? (
        <div
          className="board-confirm"
          role="group"
          aria-label={`Delete ${list.title}`}
          onKeyDown={(e) => e.key === 'Escape' && !deleting && close()}
        >
          <p>Delete this list? This can’t be undone.</p>
          {error && <span className="field-error" role="alert">{error}</span>}
          <div className="form-actions">
            <button type="button" className="btn-danger" onClick={confirmDelete} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
            <button type="button" className="btn-subtle" onClick={close} disabled={deleting} autoFocus>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="board-actions" key="actions">
          <button
            type="button"
            aria-label={`Rename ${list.title}`}
            onClick={() => open('edit')}
            autoFocus={returnFocus === 'edit'}
          >
            Rename
          </button>
          <button
            type="button"
            aria-label={`Delete ${list.title}`}
            onClick={() => open('delete')}
            autoFocus={returnFocus === 'delete'}
          >
            Delete
          </button>
        </div>
      )}
    </li>
  );
}
