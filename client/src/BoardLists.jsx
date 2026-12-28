import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from './api.js';
import CardDialog from './CardDialog.jsx';
import ListColumn from './ListColumn.jsx';
import ListForm from './ListForm.jsx';
import { useBoardEvents } from './realtime.js';

/** Puts a card at an index within its list. Only the order within each list is meaningful. */
function placeCard(cards, card, index) {
  const rest = cards.filter((c) => c.id !== card.id);
  const next = rest.filter((c) => c.list_id === card.list_id)[index];
  rest.splice(next ? rest.indexOf(next) : rest.length, 0, card);
  return rest;
}

export default function BoardLists({
  boardId,
  initialLists,
  initialCards,
  initiallyStale,
  members,
  canEdit,
}) {
  const [lists, setLists] = useState(initialLists);
  const [cards, setCards] = useState(initialCards);
  const [adding, setAdding] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);
  const [drag, setDrag] = useState(null);
  const [openCardId, setOpenCardId] = useState(null); // the card shown in the details dialog
  const [error, setError] = useState('');
  const [status, setStatus] = useState(''); // announced to screen readers
  const rowRef = useRef(null);
  const addRef = useRef(null);
  const focusCardId = useRef(null);
  const queue = useRef(Promise.resolve());
  const requests = useRef(0); // how many requests this page has queued, besides refreshes
  const refreshQueued = useRef(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedCardId = searchParams.get('card');

  // A notification links to its card with ?card=. Clearing it lets the same link work again.
  useEffect(() => {
    if (!linkedCardId) return;
    setOpenCardId(Number(linkedCardId));
    setSearchParams({}, { replace: true });
  }, [linkedCardId]);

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
  const addToQueue = (request) => {
    const result = queue.current.then(request);
    queue.current = result.catch(() => {});
    return result;
  };
  const enqueue = (request) => {
    requests.current += 1;
    return addToQueue(request);
  };

  /** Catches up with changes made elsewhere. Any number of calls while one waits count as one. */
  const refresh = async () => {
    if (refreshQueued.current) return;
    refreshQueued.current = true;
    let before;
    try {
      const [{ lists: newLists }, { cards: newCards }] = await addToQueue(() => {
        refreshQueued.current = false;
        before = requests.current;
        return Promise.all([api.lists.list(boardId), api.cards.list(boardId)]);
      });
      // Something was changed here meanwhile and may already be showing; don't undo it.
      if (requests.current !== before) return refresh();
      setLists(newLists);
      setCards(newCards);
      setDrag((d) => (d && newCards.some((c) => c.id === d.cardId) ? d : null));
    } catch {
      // Keep what is shown. Reconnecting refreshes it again, and BoardView handles lost access.
    }
  };

  useEffect(() => {
    if (initiallyStale) refresh();
  }, []);

  useBoardEvents([boardId], ({ type }) => {
    // Removing a member also unassigns them.
    if (/^(list|card|checklist|assignee)\.|^(subscribed|member\.removed)$/.test(type)) refresh();
  });

  const createList = async (title) => {
    const { list } = await enqueue(() => api.lists.create(boardId, { title }));
    setLists((all) => [...all, list]);
  };

  const renameList = async (id, title) => {
    const { list } = await enqueue(() => api.lists.update(boardId, id, { title }));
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

  const patchCard = (id, getChanges) =>
    setCards((all) => all.map((c) => (c.id === id ? { ...c, ...getChanges(c) } : c)));

  const createCard = async (listId, title) => {
    const { card } = await enqueue(() => api.cards.create(boardId, listId, { title }));
    setCards((all) => [...all, card]);
  };

  const updateCard = async (id, changes) => {
    const listId = listOf(id);
    const { card } = await enqueue(() => api.cards.update(boardId, listId, id, changes));
    // Leave its place alone: the card may have been dragged elsewhere meanwhile.
    const { title, description, due_date, labels } = card;
    patchCard(id, () => ({ title, description, due_date, labels }));
  };

  const deleteCard = async (id) => {
    const listId = listOf(id);
    await enqueue(() => api.cards.remove(boardId, listId, id));
    setCards((all) => all.filter((c) => c.id !== id));
  };

  // Checklist items live in the dialog; the cards here only track the counts.
  const checklist = {
    list: async (cardId) => {
      const listId = listOf(cardId);
      const { items } = await enqueue(() => api.checklist.list(boardId, listId, cardId));
      patchCard(cardId, () => ({
        checklist_total: items.length,
        checklist_done: items.filter((i) => i.completed).length,
      }));
      return items;
    },
    add: async (cardId, text) => {
      const listId = listOf(cardId);
      const { item } = await enqueue(() => api.checklist.create(boardId, listId, cardId, { text }));
      patchCard(cardId, (c) => ({ checklist_total: c.checklist_total + 1 }));
      return item;
    },
    setCompleted: async (cardId, id, completed) => {
      const listId = listOf(cardId);
      await enqueue(() => api.checklist.update(boardId, listId, cardId, id, { completed }));
      patchCard(cardId, (c) => ({ checklist_done: c.checklist_done + (completed ? 1 : -1) }));
    },
    remove: async (cardId, { id, completed }) => {
      const listId = listOf(cardId);
      await enqueue(() => api.checklist.remove(boardId, listId, cardId, id));
      patchCard(cardId, (c) => ({
        checklist_total: c.checklist_total - 1,
        checklist_done: c.checklist_done - (completed ? 1 : 0),
      }));
    },
  };

  const comments = {
    list: async (cardId) => {
      const listId = listOf(cardId);
      return (await enqueue(() => api.comments.list(boardId, listId, cardId))).comments;
    },
    add: async (cardId, body) => {
      const listId = listOf(cardId);
      return (await enqueue(() => api.comments.create(boardId, listId, cardId, body))).comment;
    },
  };

  const assignCard = async (cardId, userId, assigned) => {
    const listId = listOf(cardId);
    const mark = (on) =>
      patchCard(cardId, (c) => {
        const others = c.assignees.filter((id) => id !== userId);
        return { assignees: on ? [...others, userId] : others };
      });
    mark(assigned);
    const save = assigned ? api.assignees.add : api.assignees.remove;
    try {
      await enqueue(() => save(boardId, listId, cardId, userId));
    } catch (err) {
      mark(!assigned);
      throw err;
    }
  };

  const openCard = cards.find((c) => c.id === openCardId);

  const moveCard = async (id, listId, index, { focus = false } = {}) => {
    const card = cards.find((c) => c.id === id);
    if (!card) return; // deleted by someone else meanwhile
    const from = cards.filter((c) => c.list_id === card.list_id).indexOf(card);
    if (card.list_id === listId && from === index) return;

    if (focus) focusCardId.current = id;
    setError('');
    setCards((all) => placeCard(all, { ...card, list_id: listId }, index));
    try {
      await enqueue(() =>
        api.cards.update(boardId, card.list_id, id, { list_id: listId, position: index }),
      );
      const list = lists.find((l) => l.id === listId);
      setStatus(`Moved ${card.title} to ${list?.title}, position ${index + 1}.`);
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
            members={members}
            canEdit={canEdit}
            drag={drag}
            setDrag={setDrag}
            onRename={renameList}
            onDelete={deleteList}
            onCreateCard={createCard}
            onUpdateCard={updateCard}
            onDeleteCard={deleteCard}
            onMoveCard={moveCard}
            onOpenCard={setOpenCardId}
          />
        ))}
        {canEdit && (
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
        )}
      </ul>
      {openCard && (
        <CardDialog
          key={openCard.id}
          card={openCard}
          onUpdate={updateCard}
          members={members}
          canEdit={canEdit}
          checklist={checklist}
          comments={comments}
          onAssign={assignCard}
          onClose={() => setOpenCardId(null)}
        />
      )}
    </>
  );
}
