import { Router } from 'express';
import { parseId, validateNoTransfer } from './validation.js';

/**
 * Mounted by the cards router at /:cardId/assignees, after authentication, board membership and
 * role, and the card in the URL have been checked (req.card). Cards list their assignees' user
 * ids, so there is no separate GET.
 */
export function createAssigneesRouter({ db, broadcast, notifier }) {
  const isMember = db
    .prepare('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?')
    .pluck();
  const assign = db.prepare('INSERT OR IGNORE INTO card_assignees (card_id, user_id) VALUES (?, ?)');
  const unassign = db.prepare('DELETE FROM card_assignees WHERE card_id = ? AND user_id = ?');
  const assignees = db
    .prepare('SELECT user_id FROM card_assignees WHERE card_id = ? ORDER BY user_id')
    .pluck();

  const router = Router();

  // Assigning someone twice is harmless, and only the first time is announced.
  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const { user_id: userId } = body;
    let error = validateNoTransfer(body, 'card');
    if (!error && !Number.isSafeInteger(userId)) error = 'User id must be a whole number.';
    // The same answer whether or not the user exists.
    if (!error && !isMember.get(req.boardId, userId)) {
      error = 'Only members of this board can be assigned.';
    }
    if (error) return res.status(400).json({ error });
    if (assign.run(req.card.id, userId).changes) {
      broadcast(req, 'assignee.added');
      notifier.notify([userId], {
        actorId: req.user.id,
        boardId: req.boardId,
        cardId: req.card.id,
        type: 'assignment',
        message: `${req.user.email} assigned you to “${req.card.title}” on “${req.board.title}”.`,
      });
    }
    res.json({ assignees: assignees.all(req.card.id) });
  });

  router.delete('/:userId', (req, res) => {
    const id = parseId(req.params.userId);
    const removed = id && unassign.run(req.card.id, id).changes;
    if (!removed) return res.status(404).json({ error: 'Assignee not found.' });
    broadcast(req, 'assignee.removed');
    res.status(204).end();
  });

  return router;
}
