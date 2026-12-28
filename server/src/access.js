import { parseId } from './validation.js';

const forbidden = (res, error) => res.status(403).json({ error });

/** Looks up a board together with the user's role on it; undefined if they aren't a member. */
export function createFindBoard(db) {
  const query = db.prepare(`
    SELECT b.id, b.owner_id, b.title, b.cover_color, b.created_at, b.updated_at, m.role
    FROM boards b JOIN board_members m ON m.board_id = b.id
    WHERE b.id = ? AND m.user_id = ?
  `);
  return (boardId, userId) => query.get(boardId, userId);
}

/**
 * Middleware for routers mounted under /:boardId (with mergeParams), after requireAuth.
 * Attaches req.board, req.boardId and req.role. A board the user isn't a member of looks like a missing one.
 */
export function createRequireBoard(db) {
  const findBoard = createFindBoard(db);
  return (req, res, next) => {
    const id = parseId(req.params.boardId);
    const board = id && findBoard(id, req.user.id);
    if (!board) return res.status(404).json({ error: 'Board not found.' });
    req.board = board;
    req.boardId = board.id;
    req.role = board.role;
    next();
  };
}

/** Middleware: viewers may only read. Covers every route below it, so new ones are safe too. */
export function requireEditorToWrite(req, res, next) {
  const reading = req.method === 'GET' || req.method === 'HEAD';
  if (!reading && req.role !== 'owner' && req.role !== 'editor') {
    return forbidden(res, 'Viewers cannot make changes to this board.');
  }
  next();
}

/** Middleware: only the board's owner may continue. */
export function requireOwner(req, res, next) {
  if (req.role !== 'owner') return forbidden(res, 'Only the board owner can do this.');
  next();
}
