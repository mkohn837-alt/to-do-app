import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from './api.js';
import { coverColor } from './covers.js';
import BoardLists from './BoardLists.jsx';
import Header from './Header.jsx';

/** Board workspace: the title bar and the board's lists, themed by its cover color. */
export default function BoardView() {
  const { id } = useParams();
  const [board, setBoard] = useState(null);
  const [lists, setLists] = useState([]);
  const [cards, setCards] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setBoard(null);
    setError('');
    Promise.all([api.boards.get(id), api.lists.list(id), api.cards.list(id)])
      .then(([{ board }, { lists }, { cards }]) => {
        if (!active) return;
        setLists(lists);
        setCards(cards);
        setBoard(board);
      })
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <div className="workspace" style={board && { background: coverColor(board.cover_color) }}>
      <Header />
      <div className={board ? 'workspace-bar themed' : 'workspace-bar'}>
        <Link to="/" className="workspace-back">Back to boards</Link>
        {board && <h1>{board.title}</h1>}
      </div>
      <main className="workspace-body">
        {error && <div className="alert" role="alert">{error}</div>}
        {!board && !error && <p className="muted">Loading board…</p>}
        {board && (
          <BoardLists
            key={board.id}
            boardId={board.id}
            initialLists={lists}
            initialCards={cards}
          />
        )}
      </main>
    </div>
  );
}
