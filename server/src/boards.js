import { Router } from 'express';
import { createFindBoard, requireOwner } from './access.js';
import { CARD_COLUMNS, toCard } from './cards.js';
import { COVER_COLORS, DEFAULT_COVER_COLOR, parseId, validateBoardTitle } from './validation.js';

const COLUMNS = 'id, owner_id, title, cover_color, created_at, updated_at';

/**
 * Boards are visible to their members, and carry the current user's role. A board the user isn't
 * a member of looks like a missing one; only the owner can change or delete a board.
 */
export function createBoardsRouter({ db, requireAuth, realtime, notifier }) {
  const findBoard = createFindBoard(db);
  const listBoards = db.prepare(`
    SELECT b.id, b.owner_id, b.title, b.cover_color, b.created_at, b.updated_at, m.role
    FROM boards b JOIN board_members m ON m.board_id = b.id
    WHERE m.user_id = ?
    ORDER BY b.id
  `);
  const boardCards = db.prepare(
    `SELECT ${CARD_COLUMNS} FROM cards WHERE board_id = ? ORDER BY list_id, position, id`,
  );
  const insertBoard = db.prepare(
    `INSERT INTO boards (owner_id, title, cover_color) VALUES (?, ?, ?) RETURNING ${COLUMNS}`,
  );
  const insertOwner = db.prepare(
    "INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'owner')",
  );
  const updateBoard = db.prepare(`
    UPDATE boards
    SET title = COALESCE(?, title),
        cover_color = COALESCE(?, cover_color),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `);
  const deleteBoard = db.prepare('DELETE FROM boards WHERE id = ?');

  const createBoard = db.transaction((userId, title, cover) => {
    const { id } = insertBoard.get(userId, title, cover);
    insertOwner.run(id, userId);
    return findBoard(id, userId);
  });

  const router = Router();
  router.use(requireAuth);

  // Runs before role checks and validation, so neither can reveal anything about other boards.
  router.param('id', (req, res, next, value) => {
    const id = parseId(value);
    req.board = id && findBoard(id, req.user.id);
    if (!req.board) return res.status(404).json({ error: 'Board not found.' });
    req.role = req.board.role;
    next();
  });

  router.get('/', (req, res) => {
    res.json({ boards: listBoards.all(req.user.id) });
  });

  router.post('/', (req, res) => {
    const { title, cover_color: cover = DEFAULT_COVER_COLOR } = req.body ?? {};
    const error = validateBoardTitle(title) ?? validateCover(cover);
    if (error) return res.status(400).json({ error });
    res.status(201).json({ board: createBoard(req.user.id, title.trim(), cover) });
  });

  router.get('/:id', (req, res) => {
    res.json({ board: req.board });
  });

  // Every card on the board in one request; changes go through /:id/lists/:listId/cards.
  router.get('/:id/cards', (req, res) => {
    res.json({ cards: boardCards.all(req.board.id).map(toCard) });
  });

  router.patch('/:id', requireOwner, (req, res) => {
    const { title, cover_color: cover } = req.body ?? {};
    if (title === undefined && cover === undefined) {
      return res.status(400).json({ error: 'Provide a title or cover color to update.' });
    }
    const error =
      (title !== undefined ? validateBoardTitle(title) : null) ??
      (cover !== undefined ? validateCover(cover) : null);
    if (error) return res.status(400).json({ error });

    updateBoard.run(title?.trim() ?? null, cover ?? null, req.board.id);
    realtime.broadcast(req.board.id, { type: 'board.updated', actor_id: req.user.id });
    res.json({ board: findBoard(req.board.id, req.user.id) });
  });

  router.delete('/:id', requireOwner, (req, res) => {
    const notified = notifier.boardRecipients(req.board.id);
    deleteBoard.run(req.board.id);
    realtime.broadcast(req.board.id, { type: 'board.deleted', actor_id: req.user.id });
    realtime.dropSubscriptions(req.board.id);
    // The board's notifications went with it.
    notified.forEach(notifier.sendUpdated);
    res.status(204).end();
  });

  return router;
}

function validateCover(cover) {
  return COVER_COLORS.includes(cover) ? null : 'Please choose a valid cover color.';
}
