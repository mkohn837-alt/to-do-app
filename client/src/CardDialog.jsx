import { useEffect, useRef, useState } from 'react';
import CardAssignees from './CardAssignees.jsx';
import { formatDate } from './CardBadges.jsx';
import CardComments from './CardComments.jsx';
import { COVERS } from './covers.js';
import Modal from './Modal.jsx';
import { useBoardEvents } from './realtime.js';

/**
 * Card details. Everything except the due date and new text saves right away. Viewers see the
 * same details without the controls.
 */
export default function CardDialog({
  card,
  members,
  canEdit,
  onUpdate,
  onAssign,
  checklist,
  comments,
  onClose,
}) {
  const dueRef = useRef(null);
  const addRef = useRef(null);
  const savedLabels = useRef(card.labels);
  const savingLabels = useRef(0);
  const shownDue = useRef(card.due_date ?? ''); // the saved date the input last showed
  const [due, setDue] = useState(card.due_date ?? '');
  const [labels, setLabels] = useState(card.labels);
  const [items, setItems] = useState(null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(null); // 'due' | 'item' while that form is saving
  const [error, setError] = useState(null); // { section, message }

  useEffect(() => {
    let active = true;
    checklist
      .list(card.id)
      .then((loaded) => active && setItems(loaded))
      .catch((err) => active && setError({ section: 'checklist', message: err.message }));
    return () => {
      active = false;
    };
    // Load once: the parent mounts a new dialog for each card.
  }, []);

  useBoardEvents([card.board_id], ({ type, card_id: cardId }) => {
    if (type !== 'subscribed' && !(type.startsWith('checklist.') && cardId === card.id)) return;
    // If this fails, what is shown stays until the next change.
    checklist.list(card.id).then(setItems, () => {});
  });

  // Follow changes made elsewhere, except over a date being entered or labels being saved.
  useEffect(() => {
    const saved = card.due_date ?? '';
    const previous = shownDue.current;
    shownDue.current = saved;
    setDue((current) => (current === previous ? saved : current));
  }, [card.due_date]);
  useEffect(() => {
    if (savingLabels.current) return;
    savedLabels.current = card.labels;
    setLabels(card.labels);
  }, [card.labels]);

  const saveDue = async (value) => {
    if (saving) return;
    setSaving('due');
    setError(null);
    try {
      await onUpdate(card.id, { due_date: value || null });
      setDue(value);
    } catch (err) {
      setError({ section: 'due', message: err.message });
    }
    setSaving(null);
  };

  const submitDue = (e) => {
    e.preventDefault();
    if (dueRef.current.validity.badInput) {
      return setError({ section: 'due', message: 'Please enter a complete date.' });
    }
    if (due !== (card.due_date ?? '')) saveDue(due);
  };

  const toggleLabel = async (id) => {
    const next = labels.includes(id) ? labels.filter((l) => l !== id) : [...labels, id];
    setLabels(next);
    setError(null);
    savingLabels.current += 1;
    try {
      await onUpdate(card.id, { labels: next });
      savedLabels.current = next;
    } catch (err) {
      setLabels(savedLabels.current);
      setError({ section: 'labels', message: err.message });
    }
    savingLabels.current -= 1;
  };

  const addItem = async (e) => {
    e.preventDefault();
    if (saving) return;
    addRef.current.focus();
    if (!text.trim()) {
      return setError({ section: 'checklist', message: 'Checklist item text is required.' });
    }
    setSaving('item');
    setError(null);
    try {
      const item = await checklist.add(card.id, text.trim());
      setItems((all) => [...all, item]);
      setText('');
    } catch (err) {
      setError({ section: 'checklist', message: err.message });
    }
    setSaving(null);
  };

  const toggleItem = async (item) => {
    const mark = (completed) =>
      setItems((all) => all.map((i) => (i.id === item.id ? { ...i, completed } : i)));
    mark(!item.completed);
    setError(null);
    try {
      await checklist.setCompleted(card.id, item.id, !item.completed);
    } catch (err) {
      mark(item.completed);
      setError({ section: 'checklist', message: err.message });
    }
  };

  const removeItem = async (item) => {
    setError(null);
    try {
      await checklist.remove(card.id, item);
      setItems((all) => all.filter((i) => i.id !== item.id));
      // The focused button is gone with its item.
      addRef.current?.focus();
    } catch (err) {
      setError({ section: 'checklist', message: err.message });
    }
  };

  const errorFor = (section) =>
    error?.section === section && (
      <span className="field-error" role="alert">{error.message}</span>
    );

  return (
    <Modal title={card.title} onClose={onClose}>
      {card.description && <p className="card-dialog-description">{card.description}</p>}

      {canEdit ? (
        <form className="card-dialog-section" onSubmit={submitDue} noValidate>
          <label htmlFor="card-due">Due date</label>
          <div className="card-dialog-row">
            <input
              id="card-due"
              ref={dueRef}
              type="date"
              max="9999-12-31"
              value={due}
              onChange={(e) => {
                setDue(e.target.value);
                setError(null);
              }}
            />
            <button type="submit">{saving === 'due' ? 'Saving…' : 'Save'}</button>
            {card.due_date && (
              <button
                type="button"
                className="btn-subtle"
                onClick={() => {
                  dueRef.current.focus(); // this button goes away once the date does
                  saveDue('');
                }}
              >
                Remove
              </button>
            )}
          </div>
          {errorFor('due')}
        </form>
      ) : (
        <section className="card-dialog-section" aria-labelledby="card-due-heading">
          <h3 id="card-due-heading">Due date</h3>
          <p className={card.due_date ? undefined : 'muted'}>
            {card.due_date ? formatDate(card.due_date) : 'No due date.'}
          </p>
        </section>
      )}

      <section className="card-dialog-section" role="group" aria-labelledby="card-labels-heading">
        <h3 id="card-labels-heading">Labels</h3>
        {canEdit ? (
          <div className="label-toggles">
            {Object.entries(COVERS).map(([id, { label, color }]) => (
              <button
                key={id}
                type="button"
                className="label-toggle"
                style={{ '--label': color }}
                aria-pressed={labels.includes(id)}
                onClick={() => toggleLabel(id)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <>
            {!card.labels.length && <p className="muted">No labels.</p>}
            <ul className="card-badges">
              {card.labels.map((id) => (
                <li key={id} className="card-label" style={{ background: COVERS[id]?.color }}>
                  {COVERS[id]?.label ?? id}
                </li>
              ))}
            </ul>
          </>
        )}
        {errorFor('labels')}
      </section>

      <CardAssignees card={card} members={members} canEdit={canEdit} onAssign={onAssign} />

      <section className="card-dialog-section" aria-labelledby="card-checklist-heading">
        <h3 id="card-checklist-heading">
          Checklist
          {items?.length > 0 && (
            <span className="muted">
              {' '}{items.filter((i) => i.completed).length} of {items.length} done
            </span>
          )}
        </h3>
        {!items && !error && <p className="muted">Loading checklist…</p>}
        {items && (
          <>
            <ul className="checklist">
              {items.map((item) => (
                <li key={item.id}>
                  <label className={item.completed ? 'checklist-done' : undefined}>
                    <input
                      type="checkbox"
                      checked={item.completed}
                      disabled={!canEdit}
                      onChange={() => toggleItem(item)}
                    />
                    <span>{item.text}</span>
                  </label>
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Delete item ${item.text}`}
                      onClick={() => removeItem(item)}
                    >
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {canEdit && (
              <form className="card-dialog-row" onSubmit={addItem} noValidate>
                <input
                  ref={addRef}
                  aria-label="New checklist item"
                  placeholder="Add an item"
                  value={text}
                  maxLength={500}
                  readOnly={saving === 'item'}
                  onChange={(e) => {
                    setText(e.target.value);
                    setError(null);
                  }}
                />
                <button type="submit">{saving === 'item' ? 'Adding…' : 'Add'}</button>
              </form>
            )}
            {!canEdit && !items.length && <p className="muted">No checklist items.</p>}
          </>
        )}
        {errorFor('checklist')}
      </section>

      <CardComments card={card} canEdit={canEdit} comments={comments} />
    </Modal>
  );
}
