import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from './api.js';
import { coverColor } from './covers.js';
import Header from './Header.jsx';

/** Placeholder workspace: shows only the board's title and cover theme for now. */
export default function BoardView() {
  const { id } = useParams();
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setBoard(null);
    setError('');
    api.boards
      .get(id)
      .then(({ board }) => active && setBoard(board))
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
        {board && <p className="workspace-empty">This board is empty for now.</p>}
      </main>
    </div>
  );
}
