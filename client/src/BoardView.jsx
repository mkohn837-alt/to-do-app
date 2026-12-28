import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from './api.js';
import { coverColor } from './covers.js';
import BoardLists from './BoardLists.jsx';
import Header from './Header.jsx';
import MembersDialog from './MembersDialog.jsx';
import { useBoardEvents } from './realtime.js';
import RoleBadge from './RoleBadge.jsx';

/** Board workspace: the title bar and the board's lists, themed by its cover color. */
export default function BoardView() {
  const { id } = useParams();
  const [board, setBoard] = useState(null);
  const [lists, setLists] = useState([]);
  const [cards, setCards] = useState([]);
  const [members, setMembers] = useState([]);
  const [showMembers, setShowMembers] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false); // something changed while the board was loading
  const missedEvent = useRef(false);
  const lastRefresh = useRef(0);

  useEffect(() => {
    let active = true;
    setBoard(null);
    setShowMembers(false);
    setError('');
    missedEvent.current = false;
    lastRefresh.current += 1; // ignore answers about the previous board
    Promise.all([
      api.boards.get(id),
      api.lists.list(id),
      api.cards.list(id),
      api.members.list(id),
    ])
      .then(([{ board }, { lists }, { cards }, { members }]) => {
        if (!active) return;
        setLists(lists);
        setCards(cards);
        setMembers(members);
        setBoard(board);
        setStale(missedEvent.current);
        if (missedEvent.current) refresh();
      })
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [id]);

  const refresh = async () => {
    lastRefresh.current += 1;
    const current = lastRefresh.current;
    try {
      const [{ board }, { members }] = await Promise.all([api.boards.get(id), api.members.list(id)]);
      if (current !== lastRefresh.current) return; // a newer one is on its way
      setBoard(board);
      setMembers(members);
    } catch (err) {
      // Other failures keep what is shown; reconnecting refreshes it again.
      if (current !== lastRefresh.current || err.status !== 404) return;
      setBoard(null);
      setShowMembers(false);
      setError('This board was deleted, or you no longer have access to it.');
    }
  };

  // Lists and cards refresh themselves, in BoardLists.
  useBoardEvents(/^\d{1,15}$/.test(id) ? [Number(id)] : [], ({ type }) => {
    if (!board) missedEvent.current = true;
    else if (/^(board|member)\.|^(subscribed|error)$/.test(type)) refresh();
  });

  return (
    <div className="workspace" style={board && { background: coverColor(board.cover_color) }}>
      <Header />
      <div className={board ? 'workspace-bar themed' : 'workspace-bar'}>
        <Link to="/" className="workspace-back">Back to boards</Link>
        {board && (
          <>
            <h1>{board.title}</h1>
            <RoleBadge role={board.role} />
            <button
              type="button"
              className="btn-subtle workspace-members"
              aria-haspopup="dialog"
              onClick={() => setShowMembers(true)}
            >
              Members ({members.length})
            </button>
          </>
        )}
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
            initiallyStale={stale}
            members={members}
            canEdit={board.role !== 'viewer'}
          />
        )}
      </main>
      {board && showMembers && (
        <MembersDialog
          board={board}
          members={members}
          setMembers={setMembers}
          onClose={() => setShowMembers(false)}
        />
      )}
    </div>
  );
}
