import { Router } from 'express';
import { parseId, validateChecklistText, validateNoTransfer, validatePosition } from './validation.js';

const COLUMNS = 'id, card_id, text, completed, position';

/** SQLite has no booleans; the API does. */
const toItem = (row) => ({ ...row, completed: row.completed === 1 });

/**
 * Mounted by the cards router at /:cardId/checklist, after authentication, board membership and
 * role, and the list and card in the URL have been checked (req.card). Every statement is scoped
 * by card_id, so an item on another card looks like a missing one.
 * Positions are kept contiguous (0..n-1) within a card.
 */
export function createChecklistRouter({ db, broadcast }) {
  const allItems = db.prepare(
    `SELECT ${COLUMNS} FROM checklist_items WHERE card_id = ? ORDER BY position, id`,
  );
  const findItem = db.prepare(`SELECT ${COLUMNS} FROM checklist_items WHERE id = ? AND card_id = ?`);
  const countItems = db.prepare('SELECT COUNT(*) FROM checklist_items WHERE card_id = ?').pluck();
  const insertItem = db.prepare(`
    INSERT INTO checklist_items (card_id, text, position)
    VALUES (@cardId, @text,
            (SELECT COALESCE(MAX(position) + 1, 0) FROM checklist_items WHERE card_id = @cardId))
    RETURNING ${COLUMNS}
  `);
  const updateItem = db.prepare(`
    UPDATE checklist_items SET text = @text, completed = @completed, position = @position
    WHERE id = @id
    RETURNING ${COLUMNS}
  `);
  const removeItem = db.prepare('DELETE FROM checklist_items WHERE id = ?');
  const shiftItems = db.prepare(
    'UPDATE checklist_items SET position = position + @by WHERE card_id = @cardId AND position >= @from',
  );

  const saveItem = db.transaction((item, changes) => {
    const next = { ...item, ...changes };
    if (next.position !== item.position) {
      // Close the gap the item leaves, then open one where it lands.
      shiftItems.run({ cardId: item.card_id, by: -1, from: item.position + 1 });
      shiftItems.run({ cardId: item.card_id, by: 1, from: next.position });
    }
    return updateItem.get(next);
  });

  const deleteItem = db.transaction((item) => {
    removeItem.run(item.id);
    shiftItems.run({ cardId: item.card_id, by: -1, from: item.position + 1 });
  });

  const router = Router();

  router.param('itemId', (req, res, next, value) => {
    const id = parseId(value);
    req.item = id && findItem.get(id, req.card.id);
    if (!req.item) return res.status(404).json({ error: 'Checklist item not found.' });
    next();
  });

  router.get('/', (req, res) => {
    res.json({ items: allItems.all(req.card.id).map(toItem) });
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const error = validateItemTransfer(body) ?? validateChecklistText(body.text);
    if (error) return res.status(400).json({ error });
    const item = insertItem.get({ cardId: req.card.id, text: body.text.trim() });
    broadcast(req, 'checklist.created');
    res.status(201).json({ item: toItem(item) });
  });

  router.patch('/:itemId', (req, res) => {
    const body = req.body ?? {};
    const { text, completed, position } = body;
    let error = validateItemTransfer(body);
    if (!error && [text, completed, position].every((value) => value === undefined)) {
      error = 'Provide text, completed or a position to update.';
    }
    if (!error && text !== undefined) error = validateChecklistText(text);
    if (!error && completed !== undefined && typeof completed !== 'boolean') {
      error = 'Completed must be true or false.';
    }
    if (!error && position !== undefined) {
      error = validatePosition(position, countItems.get(req.card.id) - 1);
    }
    if (error) return res.status(400).json({ error });

    const changes = {};
    if (text !== undefined) changes.text = text.trim();
    if (completed !== undefined) changes.completed = completed ? 1 : 0;
    if (position !== undefined) changes.position = position;
    const item = saveItem(req.item, changes);
    broadcast(req, 'checklist.updated');
    res.json({ item: toItem(item) });
  });

  router.delete('/:itemId', (req, res) => {
    deleteItem(req.item);
    broadcast(req, 'checklist.deleted');
    res.status(204).end();
  });

  return router;
}

function validateItemTransfer(body) {
  return (
    validateNoTransfer(body, 'checklist item') ??
    (body.card_id !== undefined ? 'A checklist item cannot be moved to another card.' : null)
  );
}
