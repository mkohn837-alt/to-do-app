import { Router } from 'express';
import { createRequireBoard, requireOwner } from './access.js';
import { parseId, validateNoTransfer, validateRole } from './validation.js';

/**
 * Mounted at /api/boards/:boardId/members. Every member can see who else is on the board; only
 * the owner can change that. A board has exactly one owner, whose membership is fixed.
 */
export function createMembersRouter({ db, requireAuth, realtime, notifier }) {
  const select = `
    SELECT m.user_id, u.email, m.role, m.created_at
    FROM board_members m JOIN users u ON u.id = m.user_id
    WHERE m.board_id = ?`;
  const allMembers = db.prepare(`${select} ORDER BY m.role = 'owner' DESC, u.email`);
  const findMember = db.prepare(`${select} AND m.user_id = ?`);
  const updateRole = db.prepare(
    'UPDATE board_members SET role = ? WHERE board_id = ? AND user_id = ?',
  );
  const removeMember = db.prepare('DELETE FROM board_members WHERE board_id = ? AND user_id = ?');
  const removeAssignments = db.prepare(`
    DELETE FROM card_assignees
    WHERE user_id = ? AND card_id IN (SELECT id FROM cards WHERE board_id = ?)
  `);

  const deleteMember = db.transaction((boardId, userId) => {
    removeAssignments.run(userId, boardId);
    removeMember.run(boardId, userId);
  });

  const broadcast = (req, type) =>
    realtime.broadcast(req.boardId, {
      type,
      actor_id: req.user.id,
      user_id: req.member.user_id,
    });

  const router = Router({ mergeParams: true });
  router.use(requireAuth, createRequireBoard(db));

  router.get('/', (req, res) => {
    res.json({ members: allMembers.all(req.boardId) });
  });

  router.use(requireOwner);

  router.param('userId', (req, res, next, value) => {
    const id = parseId(value);
    req.member = id && findMember.get(req.boardId, id);
    if (!req.member) return res.status(404).json({ error: 'Member not found.' });
    next();
  });

  router.patch('/:userId', (req, res) => {
    const body = req.body ?? {};
    const error =
      validateNoTransfer(body, 'member') ??
      validateRole(body.role) ??
      (req.member.role === 'owner' ? "The owner's role cannot be changed." : null);
    if (error) return res.status(400).json({ error });
    if (body.role !== req.member.role) {
      updateRole.run(body.role, req.boardId, req.member.user_id);
      broadcast(req, 'member.updated');
      notifier.notify([req.member.user_id], {
        actorId: req.user.id,
        boardId: req.boardId,
        type: 'role',
        message: `${req.user.email} changed your role on “${req.board.title}” to ${body.role}.`,
      });
    }
    res.json({ member: findMember.get(req.boardId, req.member.user_id) });
  });

  router.delete('/:userId', (req, res) => {
    if (req.member.role === 'owner') {
      return res.status(400).json({ error: 'The owner cannot be removed from the board.' });
    }
    deleteMember(req.boardId, req.member.user_id);
    // The person removed hears about it too, as the last event they get from this board.
    broadcast(req, 'member.removed');
    realtime.dropSubscriptions(req.boardId, req.member.user_id);
    res.status(204).end();
  });

  return router;
}
