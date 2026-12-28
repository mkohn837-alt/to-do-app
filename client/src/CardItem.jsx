import { useState } from 'react';
import CardForm from './CardForm.jsx';
import CardBadges from './CardBadges.jsx';
import ConfirmDelete from './ConfirmDelete.jsx';
import MoveCardForm from './MoveCardForm.jsx';

export default function CardItem({
  card,
  lists,
  cards,
  members,
  canEdit,
  dragging,
  dropBefore,
  onUpdate,
  onDelete,
  onMove,
  onOpen,
  onDragStart,
  onDragEnd,
}) {
  const [mode, setMode] = useState('view'); // 'view' | 'edit' | 'move' | 'delete'
  const [returnFocus, setReturnFocus] = useState(null); // the button that opened the last mode

  const open = (next) => {
    setReturnFocus(next);
    setMode(next);
  };
  const close = () => setMode('view');

  const className = ['card-item', dragging && 'card-dragging', dropBefore && 'card-drop-before']
    .filter(Boolean)
    .join(' ');

  if (mode === 'edit') {
    return (
      <li className={className} data-card-id={card.id}>
        <CardForm
          card={card}
          onSubmit={async (changes) => {
            await onUpdate(card.id, changes);
            close();
          }}
          onCancel={close}
        />
      </li>
    );
  }

  if (mode === 'move') {
    return (
      <li className={className} data-card-id={card.id}>
        <h3>{card.title}</h3>
        <MoveCardForm
          card={card}
          lists={lists}
          cards={cards}
          onSubmit={(listId, index) => {
            close();
            onMove(card.id, listId, index, { focus: true });
          }}
          onCancel={close}
        />
      </li>
    );
  }

  return (
    <li
      className={className}
      data-card-id={card.id}
      draggable={canEdit && mode === 'view'}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', card.title); // Firefox won't drag without data
        onDragStart(card.id);
      }}
      onDragEnd={onDragEnd}
    >
      <h3>{card.title}</h3>
      {card.description && <p className="card-description">{card.description}</p>}
      <CardBadges card={card} members={members} />
      {mode === 'delete' ? (
        <ConfirmDelete
          label={`Delete card ${card.title}`}
          onConfirm={() => onDelete(card.id)}
          onCancel={close}
        >
          Delete this card? This can’t be undone.
        </ConfirmDelete>
      ) : (
        <div className="board-actions">
          <button
            type="button"
            aria-label={`Details of card ${card.title}`}
            aria-haspopup="dialog"
            onClick={() => onOpen(card.id)}
          >
            Details
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                aria-label={`Edit card ${card.title}`}
                onClick={() => open('edit')}
                autoFocus={returnFocus === 'edit'}
              >
                Edit
              </button>
              <button
                type="button"
                className="card-move"
                aria-label={`Move card ${card.title}`}
                onClick={() => open('move')}
                autoFocus={returnFocus === 'move'}
              >
                Move
              </button>
              <button
                type="button"
                aria-label={`Delete card ${card.title}`}
                onClick={() => open('delete')}
                autoFocus={returnFocus === 'delete'}
              >
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
