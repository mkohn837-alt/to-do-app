import { useEffect, useRef, useState } from 'react';
import CardItem from './CardItem.jsx';
import ConfirmDelete from './ConfirmDelete.jsx';
import ListForm from './ListForm.jsx';

export default function ListColumn({
  list,
  lists,
  cards, // every card on the board, in order within each list
  members,
  canEdit,
  drag, // { cardId, listId, index } while a card is dragged; listId/index is the drop target
  setDrag,
  onRename,
  onDelete,
  onCreateCard,
  onUpdateCard,
  onDeleteCard,
  onMoveCard,
  onOpenCard,
}) {
  const [mode, setMode] = useState('view'); // 'view' | 'edit' | 'delete'
  const [returnFocus, setReturnFocus] = useState(null); // the button that opened the last mode
  const [adding, setAdding] = useState(false);
  const [returnAddFocus, setReturnAddFocus] = useState(false);
  const cardsRef = useRef(null);
  const addRef = useRef(null);

  const open = (next) => {
    setReturnFocus(next);
    setMode(next);
  };
  const close = () => setMode('view');

  const ownCards = cards.filter((c) => c.list_id === list.id);
  const isTarget = drag?.listId === list.id;
  // Drop positions count only the cards that stay put, matching the API's position.
  const stayingCards = ownCards.filter((c) => c.id !== drag?.cardId);
  const dropBeforeId = isTarget ? stayingCards[drag.index]?.id : undefined;

  // While adding, keep the newest card in view above the form.
  useEffect(() => {
    if (adding) cardsRef.current.scrollTop = cardsRef.current.scrollHeight;
  }, [adding, ownCards.length]);

  const deleteCard = async (id) => {
    await onDeleteCard(id);
    // The focused button is gone with its card, so move focus to "Add card".
    addRef.current?.querySelector('input, button').focus();
  };

  const onDragOver = (e) => {
    if (!drag) return; // not one of our cards
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const index = [...cardsRef.current.children].filter((el) => {
      if (Number(el.dataset.cardId) === drag.cardId) return false;
      const { top, height } = el.getBoundingClientRect();
      return top + height / 2 < e.clientY;
    }).length;
    if (!isTarget || drag.index !== index) setDrag({ ...drag, listId: list.id, index });
  };

  return (
    <li
      className="list-column"
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (isTarget && !e.currentTarget.contains(e.relatedTarget)) {
          setDrag({ ...drag, listId: null, index: null });
        }
      }}
      onDrop={(e) => {
        if (!drag) return;
        e.preventDefault();
        setDrag(null);
        if (isTarget) onMoveCard(drag.cardId, list.id, drag.index);
      }}
    >
      {mode === 'edit' ? (
        <ListForm
          initialTitle={list.title}
          submitLabel="Save"
          onSubmit={async (title) => {
            await onRename(list.id, title);
            close();
          }}
          onCancel={close}
        />
      ) : (
        <h2>{list.title}</h2>
      )}
      {mode === 'delete' && (
        <ConfirmDelete
          label={`Delete ${list.title}`}
          onConfirm={() => onDelete(list.id)}
          onCancel={close}
        >
          Delete this list and all its cards? This can’t be undone.
        </ConfirmDelete>
      )}
      {canEdit && mode === 'view' && (
        <div className="board-actions">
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

      <ul
        className={
          isTarget && drag.index === stayingCards.length ? 'card-list card-drop-end' : 'card-list'
        }
        aria-label={`Cards in ${list.title}`}
        ref={cardsRef}
      >
        {ownCards.map((card) => (
          <CardItem
            key={card.id}
            card={card}
            lists={lists}
            cards={cards}
            members={members}
            canEdit={canEdit}
            dragging={drag?.cardId === card.id}
            dropBefore={dropBeforeId === card.id}
            onUpdate={onUpdateCard}
            onDelete={deleteCard}
            onMove={onMoveCard}
            onOpen={onOpenCard}
            onDragStart={(cardId) => setDrag({ cardId, listId: null, index: null })}
            onDragEnd={() => setDrag(null)}
          />
        ))}
      </ul>

      {canEdit && (
        <div className="card-add" ref={addRef}>
          {adding ? (
            <ListForm
              label="Card title"
              maxLength={200}
              submitLabel="Add card"
              onSubmit={(title) => onCreateCard(list.id, title)}
              onCancel={() => {
                setReturnAddFocus(true);
                setAdding(false);
              }}
            />
          ) : (
            <button
              type="button"
              className="card-open"
              aria-label={`Add card to ${list.title}`}
              onClick={() => setAdding(true)}
              autoFocus={returnAddFocus}
            >
              + Add card
            </button>
          )}
        </div>
      )}
    </li>
  );
}
