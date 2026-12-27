import { useState } from 'react';

/** Keyboard-friendly alternative to dragging: pick a list and a position. */
export default function MoveCardForm({ card, lists, cards, onSubmit, onCancel }) {
  const othersIn = (listId) => cards.filter((c) => c.list_id === listId && c.id !== card.id).length;
  const [listId, setListId] = useState(card.list_id);
  const [index, setIndex] = useState(() =>
    cards.filter((c) => c.list_id === card.list_id).findIndex((c) => c.id === card.id),
  );
  const last = othersIn(listId);

  return (
    <form
      className="list-form"
      aria-label={`Move ${card.title}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(listId, Math.min(index, last));
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <label>
        List
        <select
          value={listId}
          onChange={(e) => {
            const next = Number(e.target.value);
            setListId(next);
            setIndex(othersIn(next)); // default to the end of the chosen list
          }}
          autoFocus
        >
          {lists.map((list) => (
            <option key={list.id} value={list.id}>{list.title}</option>
          ))}
        </select>
      </label>
      <label>
        Position
        <select value={Math.min(index, last)} onChange={(e) => setIndex(Number(e.target.value))}>
          {Array.from({ length: last + 1 }, (_, i) => (
            <option key={i} value={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      <div className="form-actions">
        <button type="submit">Move</button>
        <button type="button" className="btn-subtle" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
