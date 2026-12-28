import { Router } from 'express';
import { validateCommentBody, validateNoTransfer } from './validation.js';

/**
 * Mounted by the cards router at /:cardId/comments, after authentication, board membership and
 * role, and the card in the URL have been checked (req.card).
 */
export function createCommentsRouter({ db }) {
  const select = `
    SELECT c.id, c.card_id, c.author_id, u.email AS author_email, c.body, c.created_at
    FROM card_comments c JOIN users u ON u.id = c.author_id`;
  const allComments = db.prepare(`${select} WHERE c.card_id = ? ORDER BY c.id`);
  const findComment = db.prepare(`${select} WHERE c.id = ?`);
  const insertComment = db.prepare(
    'INSERT INTO card_comments (card_id, author_id, body) VALUES (?, ?, ?)',
  );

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
    res.status(201).json({ comment: findComment.get(lastInsertRowid) });
  });

  return router;
}
