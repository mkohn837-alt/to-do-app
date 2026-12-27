import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import ListColumn from './ListColumn.jsx';
import ListForm from './ListForm.jsx';

/** Puts a card at an index within its list. Only the order within each list is meaningful. */
function placeCard(cards, card, index) {
  const rest = cards.filter((c) => c.id !== card.id);
  const next = rest.filter((c) => c.list_id === card.list_id)[index];
  rest.splice(next ? rest.indexOf(next) : rest.length, 0, card);
  return rest;
}

export default function BoardLists({ boardId, initialLists, initialCards }) {
  const [lists, setLists] = useState(initialLists);
  const [cards, setCards] = useState(initialCards);
  const [adding, setAdding] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);
  const [drag, setDrag] = useState(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState(''); // announced to screen readers
  const rowRef = useRef(null);
  const addRef = useRef(null);
  const focusCardId = useRef(null);
  const queue = useRef(Promise.resolve());

  // Each new column pushes the open form sideways; keep it on screen.
  useEffect(() => {
    if (adding) addRef.current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [adding, lists.length]);

  // A card moved to another list is a new element, so give its Move button focus back.
  useEffect(() => {
    if (focusCardId.current === null) return;
    rowRef.current.querySelector(`[data-card-id="${focusCardId.current}"] .card-move`)?.focus();
    focusCardId.current = null;
  }, [cards]);

  // Moves show up before they are saved, so later changes must wait for them: a card's URL
  // includes its list, and positions depend on what came before.
  const enqueue = (request) => {
    const result = queue.current.then(request);
    queue.current = result.catch(() => {});
    return result;
  };

  const createList = async (title) => {
    const { list } = await api.lists.create(boardId, { title });
    setLists((all) => [...all, list]);
  };

  const renameList = async (id, title) => {
    const { list } = await api.lists.update(boardId, id, { title });
    setLists((all) => all.map((l) => (l.id === id ? list : l)));
  };

  const deleteList = async (id) => {
    await enqueue(() => api.lists.remove(boardId, id));
    setLists((all) => all.filter((l) => l.id !== id));
    setCards((all) => all.filter((c) => c.list_id !== id));
    // The focused button is gone with its column, so move focus to "Add list".
    addRef.current?.querySelector('input, button').focus();
  };

  const listOf = (cardId) => cards.find((c) => c.id === cardId).list_id;

  const createCard = async (listId, title) => {
    const { card } = await enqueue(() => api.cards.create(boardId, listId, { title }));
    setCards((all) => [...all, card]);
  };

  const updateCard = async (id, changes) => {
    const listId = listOf(id);
    const { card } = await enqueue(() => api.cards.update(boardId, listId, id, changes));
    const { title, description } = card; // the card may have been dragged elsewhere meanwhile
    setCards((all) => all.map((c) => (c.id === id ? { ...c, title, description } : c)));
  };

  const deleteCard = async (id) => {
    const listId = listOf(id);
    await enqueue(() => api.cards.remove(boardId, listId, id));
    setCards((all) => all.filter((c) => c.id !== id));
  };

  const moveCard = async (id, listId, index, { focus = false } = {}) => {
    const card = cards.find((c) => c.id === id);
    const from = cards.filter((c) => c.list_id === card.list_id).indexOf(card);
    if (card.list_id === listId && from === index) return;

    if (focus) focusCardId.current = id;
    setError('');
    setCards((all) => placeCard(all, { ...card, list_id: listId }, index));
    try {
      await enqueue(() =>
        api.cards.update(boardId, card.list_id, id, { list_id: listId, position: index }),
      );
      const { title } = lists.find((l) => l.id === listId);
      setStatus(`Moved ${card.title} to ${title}, position ${index + 1}.`);
    } catch (err) {
      setError(`Couldn’t move “${card.title}”: ${err.message}`);
      // Go back to what the server has; if that fails too, the message above still stands.
      const saved = await enqueue(() => api.cards.list(boardId)).catch(() => null);
      if (saved) setCards(saved.cards);
    }
  };

  return (
    <>
      {error && <div className="alert" role="alert">{error}</div>}
      <p className="visually-hidden" role="status">{status}</p>
      <ul className="list-row" aria-label="Lists" ref={rowRef}>
        {lists.map((list) => (
          <ListColumn
            key={list.id}
            list={list}
            lists={lists}
            cards={cards}
            drag={drag}
            setDrag={setDrag}
            onRename={renameList}
            onDelete={deleteList}
            onCreateCard={createCard}
            onUpdateCard={updateCard}
            onDeleteCard={deleteCard}
            onMoveCard={moveCard}
          />
        ))}
        <li className="list-add" ref={addRef}>
          {adding ? (
            <ListForm
              submitLabel="Add list"
              onSubmit={createList}
              onCancel={() => {
                setReturnFocus(true);
                setAdding(false);
              }}
            />
          ) : (
            <button
              type="button"
              className="list-open"
              onClick={() => setAdding(true)}
              autoFocus={returnFocus}
            >
              + Add list
            </button>
          )}
        </li>
      </ul>
    </>
  );
}
