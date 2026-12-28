import { useState } from 'react';
import { Link } from 'react-router-dom';
import BoardForm from './BoardForm.jsx';
import { coverColor } from './covers.js';
import RoleBadge from './RoleBadge.jsx';

export default function BoardCard({ board, onUpdate, onDelete }) {
  const [mode, setMode] = useState('view'); // 'view' | 'edit' | 'delete'
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  if (mode === 'edit') {
    return (
      <li className="board-card board-card-open">
        <BoardForm
          board={board}
          submitLabel="Save"
          onSubmit={async (changes) => {
            await onUpdate(board.id, changes);
            setMode('view');
          }}
          onCancel={() => setMode('view')}
        />
      </li>
    );
  }

  const confirmDelete = async () => {
    setDeleting(true);
    setError('');
    try {
      await onDelete(board.id); // removes this card
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  };

  const cover = <div className="board-cover" style={{ background: coverColor(board.cover_color) }} />;

  if (mode === 'delete') {
    return (
      <li className="board-card board-card-open">
        {cover}
        <div
          className="board-confirm"
          role="group"
          aria-label={`Delete ${board.title}`}
          onKeyDown={(e) => e.key === 'Escape' && !deleting && setMode('view')}
        >
          <p>Delete <strong>{board.title}</strong>? This can’t be undone.</p>
          {error && <span className="field-error" role="alert">{error}</span>}
          <div className="form-actions">
            <button type="button" className="btn-danger" onClick={confirmDelete} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
            <button
              type="button"
              className="btn-subtle"
              onClick={() => {
                setError('');
                setMode('view');
              }}
              disabled={deleting}
              autoFocus
            >
              Cancel
            </button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li className="board-card">
      <Link to={`/boards/${board.id}`} className="board-link">
        {cover}
        <span className="board-title" title={board.title}>{board.title}</span>
      </Link>
      {board.role === 'owner' ? (
        <div className="board-actions">
          <button type="button" aria-label={`Edit ${board.title}`} onClick={() => setMode('edit')}>
            Edit
          </button>
          <button
            type="button"
            aria-label={`Delete ${board.title}`}
            onClick={() => setMode('delete')}
          >
            Delete
          </button>
        </div>
      ) : (
        <div className="board-role"><RoleBadge role={board.role} /></div>
      )}
    </li>
  );
}
