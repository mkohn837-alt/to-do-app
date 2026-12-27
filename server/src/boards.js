import { Router } from 'express';
import { CARD_COLUMNS, toCard } from './cards.js';
import { COVER_COLORS, DEFAULT_COVER_COLOR, parseId, validateBoardTitle } from './validation.js';

const COLUMNS = 'id, owner_id, title, cover_color, created_at, updated_at';

/** Every statement is scoped by owner_id, so another user's board looks like a missing one. */
export function createBoardsRouter({ db, requireAuth }) {
  const listBoards = db.prepare(`SELECT ${COLUMNS} FROM boards WHERE owner_id = ? ORDER BY id`);
  const findBoard = db.prepare(`SELECT ${COLUMNS} FROM boards WHERE id = ? AND owner_id = ?`);
  const boardCards = db.prepare(
    `SELECT ${CARD_COLUMNS} FROM cards WHERE board_id = ? ORDER BY list_id, position, id`,
  );
  const insertBoard = db.prepare(
    `INSERT INTO boards (owner_id, title, cover_color) VALUES (?, ?, ?) RETURNING ${COLUMNS}`,
  );
  const updateBoard = db.prepare(`
    UPDATE boards
    SET title = COALESCE(?, title),
        cover_color = COALESCE(?, cover_color),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND owner_id = ?
    RETURNING ${COLUMNS}
  `);
  const deleteBoard = db.prepare('DELETE FROM boards WHERE id = ? AND owner_id = ?');

  const notFound = (res) => res.status(404).json({ error: 'Board not found.' });

  const router = Router();
  router.use(requireAuth);

  router.param('id', (req, res, next, id) => {
    req.boardId = parseId(id);
    if (!req.boardId) return notFound(res);
    next();
  });

  router.get('/', (req, res) => {
    res.json({ boards: listBoards.all(req.user.id) });
  });

  router.post('/', (req, res) => {
    const { title, cover_color: cover = DEFAULT_COVER_COLOR } = req.body ?? {};
    const error = validateBoardTitle(title) ?? validateCover(cover);
    if (error) return res.status(400).json({ error });
    res.status(201).json({ board: insertBoard.get(req.user.id, title.trim(), cover) });
  });

  router.get('/:id', (req, res) => {
    const board = findBoard.get(req.boardId, req.user.id);
    if (!board) return notFound(res);
    res.json({ board });
  });

  // Every card on the board in one request; changes go through /:id/lists/:listId/cards.
  router.get('/:id/cards', (req, res) => {
    if (!findBoard.get(req.boardId, req.user.id)) return notFound(res);
    res.json({ cards: boardCards.all(req.boardId).map(toCard) });
  });

  router.patch('/:id', (req, res) => {
    // Check ownership first so validation errors can't reveal anything about other boards.
    if (!findBoard.get(req.boardId, req.user.id)) return notFound(res);

    const { title, cover_color: cover } = req.body ?? {};
    if (title === undefined && cover === undefined) {
      return res.status(400).json({ error: 'Provide a title or cover color to update.' });
    }
    const error =
      (title !== undefined ? validateBoardTitle(title) : null) ??
      (cover !== undefined ? validateCover(cover) : null);
    if (error) return res.status(400).json({ error });

    const board = updateBoard.get(title?.trim() ?? null, cover ?? null, req.boardId, req.user.id);
    if (!board) return notFound(res);
    res.json({ board });
  });

  router.delete('/:id', (req, res) => {
    const { changes } = deleteBoard.run(req.boardId, req.user.id);
    if (!changes) return notFound(res);
    res.status(204).end();
  });

  return router;
}

function validateCover(cover) {
  return COVER_COLORS.includes(cover) ? null : 'Please choose a valid cover color.';
}
