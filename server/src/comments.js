import { Router } from 'express';
import { validateCommentBody, validateNoTransfer } from './validation.js';

const MAX_EXCERPT = 100;

/**
 * Mounted by the cards router at /:cardId/comments, after authentication, board membership and
 * role, and the card in the URL have been checked (req.card).
 */
export function createCommentsRouter({ db, broadcast, notifier }) {
  const select = `
    SELECT c.id, c.card_id, c.author_id, u.email AS author_email, c.body, c.created_at
    FROM card_comments c JOIN users u ON u.id = c.author_id`;
  const allComments = db.prepare(`${select} WHERE c.card_id = ? ORDER BY c.id`);
  const findComment = db.prepare(`${select} WHERE c.id = ?`);
  const insertComment = db.prepare(
    'INSERT INTO card_comments (card_id, author_id, body) VALUES (?, ?, ?)',
  );

  const assignees = db.prepare('SELECT user_id FROM card_assignees WHERE card_id = ?').pluck();

  const router = Router();

  router.get('/', (req, res) => {
    res.json({ comments: allComments.all(req.card.id) });
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const error =
      validateNoTransfer(body, 'comment') ??
      (body.author_id !== undefined || body.card_id !== undefined
        ? "A comment's author and card cannot be set."
        : null) ??
      validateCommentBody(body.body);
    if (error) return res.status(400).json({ error });
    const { lastInsertRowid } = insertComment.run(req.card.id, req.user.id, body.body.trim());
    const comment = findComment.get(lastInsertRowid);
    broadcast(req, 'comment.created');
    // Only the people it most concerns: the card's assignees and the board's owner.
    notifier.notify([...assignees.all(req.card.id), req.board.owner_id], {
      actorId: req.user.id,
      boardId: req.boardId,
      cardId: req.card.id,
      type: 'comment',
      message: `${req.user.email} commented on “${req.card.title}”: ${excerpt(comment.body)}`,
    });
    res.status(201).json({ comment });
  });

  return router;
}

function excerpt(text) {
  const chars = [...text]; // whole characters, so emoji aren't cut in half
  return chars.length > MAX_EXCERPT ? `${chars.slice(0, MAX_EXCERPT).join('')}…` : text;
}
