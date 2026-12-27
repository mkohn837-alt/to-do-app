import { useEffect, useState } from 'react';
import { api } from './api.js';
import BoardCard from './BoardCard.jsx';
import CreateBoardDialog from './CreateBoardDialog.jsx';
import Header from './Header.jsx';

export default function Boards() {
  const [boards, setBoards] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    api.boards
      .list()
      .then(({ boards }) => active && setBoards(boards))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, []);

  const createBoard = async (values) => {
    const { board } = await api.boards.create(values);
    setBoards((list) => [...list, board]);
    setCreating(false);
  };

  const updateBoard = async (id, changes) => {
    const { board } = await api.boards.update(id, changes);
    setBoards((list) => list.map((b) => (b.id === id ? board : b)));
  };

  const deleteBoard = async (id) => {
    await api.boards.remove(id);
    setBoards((list) => list.filter((b) => b.id !== id));
  };

  return (
    <>
      <Header />
      <main className="boards-page">
        <h1>Your boards</h1>
        {error && <div className="alert" role="alert">{error}</div>}
        {!boards && !error && <p className="muted">Loading boards…</p>}
        {boards && (
          <ul className="board-grid">
            {boards.map((board) => (
              <BoardCard
                key={board.id}
                board={board}
                onUpdate={updateBoard}
                onDelete={deleteBoard}
              />
            ))}
            <li>
              <button type="button" className="board-create" onClick={() => setCreating(true)}>
                Create new board
              </button>
            </li>
          </ul>
        )}
      </main>
      {creating && <CreateBoardDialog onCreate={createBoard} onClose={() => setCreating(false)} />}
    </>
  );
}
