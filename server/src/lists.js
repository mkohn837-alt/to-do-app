import { Router } from 'express';
import { parseId, validateListTitle } from './validation.js';

const COLUMNS = 'id, board_id, title, position, created_at, updated_at';
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/**
 * Mounted at /api/boards/:boardId/lists. Board ownership is checked once for every route, and
 * every statement is scoped by board_id, so lists on other boards look like missing ones.
 * Positions are kept contiguous (0..n-1) within a board.
 */
export function createListsRouter({ db, requireAuth }) {
  const findBoard = db.prepare('SELECT id FROM boards WHERE id = ? AND owner_id = ?');
  const allLists = db.prepare(
    `SELECT ${COLUMNS} FROM lists WHERE board_id = ? ORDER BY position, id`,
  );
  const findList = db.prepare(`SELECT ${COLUMNS} FROM lists WHERE id = ? AND board_id = ?`);
  const countLists = db.prepare('SELECT COUNT(*) FROM lists WHERE board_id = ?').pluck();
  const insertList = db.prepare(`
    INSERT INTO lists (board_id, title, position)
    VALUES (@boardId, @title,
            (SELECT COALESCE(MAX(position) + 1, 0) FROM lists WHERE board_id = @boardId))
    RETURNING ${COLUMNS}
  `);
  const updateList = db.prepare(`
    UPDATE lists SET title = ?, position = ?, updated_at = ${NOW}
    WHERE id = ? AND board_id = ?
    RETURNING ${COLUMNS}
  `);
  const removeList = db.prepare('DELETE FROM lists WHERE id = ? AND board_id = ?');
  const shiftLists = db.prepare(`
    UPDATE lists SET position = position + @by
    WHERE board_id = @boardId AND position BETWEEN @from AND @to
  `);

  const saveList = db.transaction((list, title, position) => {
    const boardId = list.board_id;
    if (position < list.position) {
      shiftLists.run({ boardId, by: 1, from: position, to: list.position - 1 });
    } else if (position > list.position) {
      shiftLists.run({ boardId, by: -1, from: list.position + 1, to: position });
    }
    return updateList.get(title, position, list.id, boardId);
  });

  const deleteList = db.transaction((list) => {
    const boardId = list.board_id;
    removeList.run(list.id, boardId);
    shiftLists.run({ boardId, by: -1, from: list.position + 1, to: Number.MAX_SAFE_INTEGER });
  });

  const router = Router({ mergeParams: true });
  router.use(requireAuth);

  router.use((req, res, next) => {
    const id = parseId(req.params.boardId);
    const board = id && findBoard.get(id, req.user.id);
    if (!board) return res.status(404).json({ error: 'Board not found.' });
    req.boardId = board.id;
    next();
  });

  router.param('listId', (req, res, next, value) => {
    const id = parseId(value);
    req.list = id && findList.get(id, req.boardId);
    if (!req.list) return res.status(404).json({ error: 'List not found.' });
    next();
  });

  router.get('/', (req, res) => {
    res.json({ lists: allLists.all(req.boardId) });
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const error = validateNoTransfer(body) ?? validateListTitle(body.title);
    if (error) return res.status(400).json({ error });
    const list = insertList.get({ boardId: req.boardId, title: body.title.trim() });
    res.status(201).json({ list });
  });

  router.patch('/:listId', (req, res) => {
    const body = req.body ?? {};
    const { title, position } = body;
    let error = validateNoTransfer(body);
    if (!error && title === undefined && position === undefined) {
      error = 'Provide a title or position to update.';
    }
    if (!error && title !== undefined) error = validateListTitle(title);
    if (!error && position !== undefined) {
      const last = countLists.get(req.boardId) - 1;
      if (!Number.isInteger(position) || position < 0 || position > last) {
        error = `Position must be a whole number from 0 to ${last}.`;
      }
    }
    if (error) return res.status(400).json({ error });

    const list = saveList(req.list, title?.trim() ?? req.list.title, position ?? req.list.position);
    res.json({ list });
  });

  router.delete('/:listId', (req, res) => {
    deleteList(req.list);
    res.status(204).end();
  });

  return router;
}

/** A list belongs to the board in the URL, and a board to its owner; the body can't change either. */
function validateNoTransfer(body) {
  return body.board_id !== undefined || body.owner_id !== undefined
    ? 'A list cannot be moved to another board or owner.'
    : null;
}
