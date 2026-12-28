import { Router } from 'express';
import { createFindBoard, createRequireBoard, requireOwner } from './access.js';
import {
  normalizeEmail,
  parseId,
  validateEmail,
  validateNoTransfer,
  validateRole,
} from './validation.js';

const COLUMNS = 'id, board_id, invited_email, role, invited_by, status, created_at';

/** Mounted at /api/boards/:boardId/invites: the owner's side. */
export function createBoardInvitesRouter({ db, requireAuth, notifier }) {
  const pendingInvites = db.prepare(
    `SELECT ${COLUMNS} FROM board_invites WHERE board_id = ? AND status = 'pending' ORDER BY id`,
  );
  const findPending = db
    .prepare(
      `SELECT 1 FROM board_invites
       WHERE board_id = ? AND invited_email = ? AND status = 'pending'`,
    )
    .pluck();
  const isMember = db
    .prepare(
      `SELECT 1 FROM board_members m JOIN users u ON u.id = m.user_id
       WHERE m.board_id = ? AND u.email = ?`,
    )
    .pluck();
  const findUserId = db.prepare('SELECT id FROM users WHERE email = ?').pluck();
  const insertInvite = db.prepare(`
    INSERT INTO board_invites (board_id, invited_email, role, invited_by) VALUES (?, ?, ?, ?)
    RETURNING ${COLUMNS}
  `);
  const removeInvite = db.prepare(
    "DELETE FROM board_invites WHERE id = ? AND board_id = ? AND status = 'pending'",
  );

  const router = Router({ mergeParams: true });
  router.use(requireAuth, createRequireBoard(db), requireOwner);

  router.get('/', (req, res) => {
    res.json({ invites: pendingInvites.all(req.boardId) });
  });

  // The address doesn't need an account yet, and the response doesn't reveal whether it has one.
  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const email = normalizeEmail(body.email);
    const error =
      validateNoTransfer(body, 'board') ?? validateEmail(email) ?? validateRole(body.role);
    if (error) return res.status(400).json({ error });
    if (isMember.get(req.boardId, email)) {
      return res.status(409).json({ error: 'This person is already a member of the board.' });
    }
    if (findPending.get(req.boardId, email)) {
      return res.status(409).json({ error: 'This person already has a pending invite.' });
    }
    const invite = insertInvite.get(req.boardId, email, body.role, req.user.id);
    // Without an account there is nobody to notify yet; the invite is on their boards page later.
    const inviteeId = findUserId.get(email);
    if (inviteeId) {
      notifier.notify([inviteeId], {
        actorId: req.user.id,
        boardId: req.boardId,
        type: 'invite',
        message: `${req.user.email} invited you to “${req.board.title}” as ${body.role}.`,
      });
    }
    res.status(201).json({ invite });
  });

  router.delete('/:inviteId', (req, res) => {
    const id = parseId(req.params.inviteId);
    const removed = id && removeInvite.run(id, req.boardId).changes;
    if (!removed) return res.status(404).json({ error: 'Invite not found.' });
    res.status(204).end();
  });

  return router;
}

/** Mounted at /api/invites: pending invites addressed to the current user. */
export function createInvitesRouter({ db, requireAuth, realtime }) {
  const findBoard = createFindBoard(db);
  const select = `
    SELECT i.id, i.board_id, b.title AS board_title, i.role, u.email AS invited_by_email,
           i.created_at
    FROM board_invites i
    JOIN boards b ON b.id = i.board_id
    JOIN users u ON u.id = i.invited_by
    WHERE i.invited_email = ? AND i.status = 'pending'`;
  const myInvites = db.prepare(`${select} ORDER BY i.id`);
  const findInvite = db.prepare(`${select} AND i.id = ?`);
  const setStatus = db.prepare('UPDATE board_invites SET status = ? WHERE id = ?');
  const insertMember = db.prepare(
    'INSERT OR IGNORE INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)',
  );

  const acceptInvite = db.transaction((invite, userId) => {
    insertMember.run(invite.board_id, userId, invite.role);
    setStatus.run('accepted', invite.id);
  });

  const router = Router();
  router.use(requireAuth);

  // Someone else's invite, or one already answered, looks like a missing one.
  router.param('inviteId', (req, res, next, value) => {
    const id = parseId(value);
    req.invite = id && findInvite.get(req.user.email, id);
    if (!req.invite) return res.status(404).json({ error: 'Invite not found.' });
    next();
  });

  router.get('/', (req, res) => {
    res.json({ invites: myInvites.all(req.user.email) });
  });

  router.post('/:inviteId/accept', (req, res) => {
    acceptInvite(req.invite, req.user.id);
    realtime.broadcast(req.invite.board_id, {
      type: 'member.added',
      actor_id: req.user.id,
      user_id: req.user.id,
    });
    res.json({ board: findBoard(req.invite.board_id, req.user.id) });
  });

  router.post('/:inviteId/decline', (req, res) => {
    setStatus.run('declined', req.invite.id);
    res.json({ ok: true });
  });

  return router;
}
