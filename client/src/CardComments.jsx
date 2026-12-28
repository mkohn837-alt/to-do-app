import { useEffect, useRef, useState } from 'react';
import { useBoardEvents } from './realtime.js';

const formatTime = (iso) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function CardComments({ card, canEdit, comments }) {
  const inputRef = useRef(null);
  const [items, setItems] = useState(null);
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    comments
      .list(card.id)
      .then((loaded) => active && setItems(loaded))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
    // Load once: the dialog is mounted anew for each card.
  }, []);

  useBoardEvents([card.board_id], ({ type, card_id: cardId }) => {
    if (type !== 'subscribed' && !(type === 'comment.created' && cardId === card.id)) return;
    // If this fails, what is shown stays until the next change.
    comments.list(card.id).then(setItems, () => {});
  });

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    inputRef.current.focus();
    if (!body.trim()) return setError('Comment is required.');
    setSaving(true);
    setError('');
    try {
      const comment = await comments.add(card.id, body.trim());
      setItems((all) => [...all, comment]);
      setBody('');
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  return (
    <section className="card-dialog-section" aria-labelledby="card-comments-heading">
      <h3 id="card-comments-heading">Comments</h3>
      {!items && !error && <p className="muted">Loading comments…</p>}
      {items?.length === 0 && <p className="muted">No comments yet.</p>}
      {items?.length > 0 && (
        <ul className="comments">
          {items.map((comment) => (
            <li key={comment.id}>
              <div className="comment-meta">
                <strong>{comment.author_email}</strong>{' '}
                <time dateTime={comment.created_at}>{formatTime(comment.created_at)}</time>
              </div>
              <p>{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
      {items && canEdit && (
        <form className="comment-form" onSubmit={submit} noValidate>
          <textarea
            ref={inputRef}
            aria-label="New comment"
            placeholder="Write a comment"
            rows={2}
            value={body}
            maxLength={2000}
            readOnly={saving}
            onChange={(e) => {
              setBody(e.target.value);
              setError('');
            }}
          />
          <button type="submit">{saving ? 'Adding…' : 'Add comment'}</button>
        </form>
      )}
      {error && <span className="field-error" role="alert">{error}</span>}
    </section>
  );
}
