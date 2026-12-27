import { Router } from 'express';
import {
  parseId,
  validateCardDescription,
  validateCardTitle,
  validateNoTransfer,
  validatePosition,
} from './validation.js';

export const CARD_COLUMNS =
  'id, board_id, list_id, title, description, position, created_at, updated_at';
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/**
 * Mounted by the lists router at /:listId/cards, after it has checked authentication, board
 * ownership and that the list is on the board (req.list). Every statement is scoped by list_id,
 * so a card in another list looks like a missing one.
 * Positions are kept contiguous (0..n-1) within a list.
 */
export function createCardsRouter({ db }) {
  const allCards = db.prepare(
    `SELECT ${CARD_COLUMNS} FROM cards WHERE list_id = ? ORDER BY position, id`,
  );
  const findCard = db.prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE id = ? AND list_id = ?`);
  const findList = db.prepare('SELECT id FROM lists WHERE id = ? AND board_id = ?');
  const countCards = db.prepare('SELECT COUNT(*) FROM cards WHERE list_id = ?').pluck();
  const insertCard = db.prepare(`
    INSERT INTO cards (board_id, list_id, title, description, position)
    VALUES (@boardId, @listId, @title, @description,
            (SELECT COALESCE(MAX(position) + 1, 0) FROM cards WHERE list_id = @listId))
    RETURNING ${CARD_COLUMNS}
  `);
  const updateCard = db.prepare(`
    UPDATE cards
    SET list_id = @list_id, title = @title, description = @description, position = @position,
        updated_at = ${NOW}
    WHERE id = @id
    RETURNING ${CARD_COLUMNS}
  `);
  const removeCard = db.prepare('DELETE FROM cards WHERE id = ?');
  const shiftCards = db.prepare(
    'UPDATE cards SET position = position + @by WHERE list_id = @listId AND position >= @from',
  );

  const saveCard = db.transaction((card, changes) => {
    const next = { ...card, ...changes };
    if (next.list_id !== card.list_id || next.position !== card.position) {
      // Close the gap the card leaves, then open one where it lands.
      shiftCards.run({ listId: card.list_id, by: -1, from: card.position + 1 });
      shiftCards.run({ listId: next.list_id, by: 1, from: next.position });
    }
    return updateCard.get(next);
  });

  const deleteCard = db.transaction((card) => {
    removeCard.run(card.id);
    shiftCards.run({ listId: card.list_id, by: -1, from: card.position + 1 });
  });

  const router = Router();

  router.param('cardId', (req, res, next, value) => {
    const id = parseId(value);
    req.card = id && findCard.get(id, req.list.id);
    if (!req.card) return res.status(404).json({ error: 'Card not found.' });
    next();
  });

  router.get('/', (req, res) => {
    res.json({ cards: allCards.all(req.list.id) });
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const error =
      validateNoTransfer(body, 'card') ??
      (body.list_id !== undefined ? 'The list is set by the URL.' : null) ??
      validateCardTitle(body.title) ??
      validateCardDescription(body.description);
    if (error) return res.status(400).json({ error });
    const card = insertCard.get({
      boardId: req.boardId,
      listId: req.list.id,
      title: body.title.trim(),
      description: body.description?.trim() || null,
    });
    res.status(201).json({ card });
  });

  // Edits and moves. A list_id moves the card to that list, at the end unless a position is given.
  router.patch('/:cardId', (req, res) => {
    const body = req.body ?? {};
    const { title, description, list_id: listId, position } = body;
    let error = validateNoTransfer(body, 'card');
    if (!error && [title, description, listId, position].every((value) => value === undefined)) {
      error = 'Provide a title, description, list or position to update.';
    }
    if (!error && title !== undefined) error = validateCardTitle(title);
    if (!error) error = validateCardDescription(description);
    if (!error && listId !== undefined && !Number.isSafeInteger(listId)) {
      error = 'List id must be a whole number.';
    }
    if (error) return res.status(400).json({ error });

    if (listId !== undefined && !findList.get(listId, req.boardId)) {
      return res.status(404).json({ error: 'List not found.' });
    }

    const changes = {};
    if (title !== undefined) changes.title = title.trim();
    if (description !== undefined) changes.description = description?.trim() || null;
    const changesList = listId !== undefined && listId !== req.card.list_id;
    if (changesList || position !== undefined) {
      const count = countCards.get(changesList ? listId : req.card.list_id);
      const last = changesList ? count : count - 1;
      error = position !== undefined ? validatePosition(position, last) : null;
      if (error) return res.status(400).json({ error });
      changes.position = position ?? last;
      if (changesList) changes.list_id = listId;
    }

    res.json({ card: saveCard(req.card, changes) });
  });

  router.delete('/:cardId', (req, res) => {
    deleteCard(req.card);
    res.status(204).end();
  });

  return router;
}
