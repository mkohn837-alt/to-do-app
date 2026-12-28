import { Router } from 'express';
import { createAssigneesRouter } from './assignees.js';
import { createChecklistRouter } from './checklist.js';
import { createCommentsRouter } from './comments.js';
import {
  CARD_LABELS,
  parseId,
  validateCardDescription,
  validateCardTitle,
  validateDueDate,
  validateLabels,
  validateNoTransfer,
  validatePosition,
} from './validation.js';

export const CARD_COLUMNS = `
  id, board_id, list_id, title, description, due_date, labels, position, created_at, updated_at,
  (SELECT COUNT(*) FROM checklist_items WHERE card_id = cards.id) AS checklist_total,
  (SELECT COUNT(*) FROM checklist_items WHERE card_id = cards.id AND completed) AS checklist_done,
  (SELECT json_group_array(user_id ORDER BY user_id) FROM card_assignees
   WHERE card_id = cards.id) AS assignees
`;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/** Turns a CARD_COLUMNS row into its API form: labels and assignees arrive as JSON arrays. */
export const toCard = (row) => ({
  ...row,
  labels: JSON.parse(row.labels),
  assignees: JSON.parse(row.assignees),
});

/** Stored in palette order without repeats, so the same set of labels always looks the same. */
const serializeLabels = (labels) =>
  JSON.stringify(CARD_LABELS.filter((label) => labels.includes(label)));

/**
 * Mounted by the lists router at /:listId/cards, after it has checked authentication, board
 * membership and role, and that the list is on the board (req.list). Every statement is scoped by list_id,
 * so a card in another list looks like a missing one.
 * Positions are kept contiguous (0..n-1) within a list.
 */
export function createCardsRouter({ db, realtime, notifier }) {
  const allCards = db.prepare(
    `SELECT ${CARD_COLUMNS} FROM cards WHERE list_id = ? ORDER BY position, id`,
  );
  const findCard = db.prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE id = ? AND list_id = ?`);
  const findList = db.prepare('SELECT id FROM lists WHERE id = ? AND board_id = ?');
  const countCards = db.prepare('SELECT COUNT(*) FROM cards WHERE list_id = ?').pluck();
  const insertCard = db.prepare(`
    INSERT INTO cards (board_id, list_id, title, description, due_date, labels, position)
    VALUES (@boardId, @listId, @title, @description, @dueDate, @labels,
            (SELECT COALESCE(MAX(position) + 1, 0) FROM cards WHERE list_id = @listId))
    RETURNING ${CARD_COLUMNS}
  `);
  const updateCard = db.prepare(`
    UPDATE cards
    SET list_id = @list_id, title = @title, description = @description, due_date = @due_date,
        labels = @labels, position = @position, updated_at = ${NOW}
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

  /** Announces a change to a card, or to something on it, to everyone viewing the board. */
  const broadcast = (req, type, card = req.card) =>
    realtime.broadcast(req.boardId, {
      type,
      actor_id: req.user.id,
      list_id: card.list_id,
      card_id: card.id,
    });

  const router = Router();

  router.param('cardId', (req, res, next, value) => {
    const id = parseId(value);
    req.card = id && findCard.get(id, req.list.id);
    if (!req.card) return res.status(404).json({ error: 'Card not found.' });
    next();
  });

  router.use('/:cardId/assignees', createAssigneesRouter({ db, broadcast, notifier }));
  router.use('/:cardId/comments', createCommentsRouter({ db, broadcast, notifier }));
  router.use('/:cardId/checklist', createChecklistRouter({ db, broadcast }));

  router.get('/', (req, res) => {
    res.json({ cards: allCards.all(req.list.id).map(toCard) });
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const error =
      validateNoTransfer(body, 'card') ??
      (body.list_id !== undefined ? 'The list is set by the URL.' : null) ??
      validateCardTitle(body.title) ??
      validateCardDescription(body.description) ??
      validateDueDate(body.due_date) ??
      validateLabels(body.labels);
    if (error) return res.status(400).json({ error });
    const card = insertCard.get({
      boardId: req.boardId,
      listId: req.list.id,
      title: body.title.trim(),
      description: body.description?.trim() || null,
      dueDate: body.due_date ?? null,
      labels: serializeLabels(body.labels ?? []),
    });
    broadcast(req, 'card.created', card);
    res.status(201).json({ card: toCard(card) });
  });

  // Edits and moves. A list_id moves the card to that list, at the end unless a position is given.
  router.patch('/:cardId', (req, res) => {
    const body = req.body ?? {};
    const { title, description, due_date: dueDate, labels, list_id: listId, position } = body;
    let error = validateNoTransfer(body, 'card');
    const fields = [title, description, dueDate, labels, listId, position];
    if (!error && fields.every((value) => value === undefined)) {
      error = 'Provide a title, description, due date, labels, list or position to update.';
    }
    if (!error && title !== undefined) error = validateCardTitle(title);
    error ??= validateCardDescription(description) ?? validateDueDate(dueDate) ?? validateLabels(labels);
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
    if (dueDate !== undefined) changes.due_date = dueDate;
    if (labels !== undefined) changes.labels = serializeLabels(labels);
    const changesList = listId !== undefined && listId !== req.card.list_id;
    if (changesList || position !== undefined) {
      const count = countCards.get(changesList ? listId : req.card.list_id);
      const last = changesList ? count : count - 1;
      error = position !== undefined ? validatePosition(position, last) : null;
      if (error) return res.status(400).json({ error });
      changes.position = position ?? last;
      if (changesList) changes.list_id = listId;
    }

    const card = saveCard(req.card, changes);
    broadcast(req, 'card.updated', card);
    res.json({ card: toCard(card) });
  });

  router.delete('/:cardId', (req, res) => {
    deleteCard(req.card);
    broadcast(req, 'card.deleted');
    res.status(204).end();
  });

  return router;
}
