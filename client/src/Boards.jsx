import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import BoardCard from './BoardCard.jsx';
import CreateBoardDialog from './CreateBoardDialog.jsx';
import Header from './Header.jsx';
import PendingInvites from './PendingInvites.jsx';
import { useBoardEvents, useRealtime } from './realtime.js';

export default function Boards() {
  const [boards, setBoards] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const headingRef = useRef(null);

  const lastLoad = useRef(0);

  const load = () => {
    lastLoad.current += 1;
    const id = lastLoad.current;
    const isLatest = () => id === lastLoad.current;
    api.boards
      .list()
      .then(({ boards }) => {
        if (!isLatest()) return;
        setBoards(boards);
        setError('');
      })
      .catch((err) => isLatest() && setError(err.message));
  };

  useEffect(() => {
    load();
    return () => {
      lastLoad.current += 1; // ignore the answer
    };
  }, []);

  // Titles, covers and the user's roles can change, and boards can go away.
  useBoardEvents((boards ?? []).map((b) => b.id), ({ type }) => {
    if (/^(board|member)\./.test(type)) load();
  });
  useRealtime(({ type }) => {
    if (type === 'connected') load();
  });

  const createBoard = async (values) => {
    const { board } = await api.boards.create(values);
    setBoards((list) => [...list, board]);
    setCreating(false);
    load(); // in case an older answer is on its way
  };

  // The board list may still be loading, in which case it may already include this board.
  const addBoard = (board) => {
    setBoards((list) => [...(list ?? []).filter((b) => b.id !== board.id), board]);
    load();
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
        <PendingInvites onAccepted={addBoard} onAnswered={() => headingRef.current?.focus()} />
        <h1 ref={headingRef} tabIndex={-1}>Your boards</h1>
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
