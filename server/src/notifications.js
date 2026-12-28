import { Router } from 'express';
import { parseId } from './validation.js';

const COLUMNS = 'id, actor_id, board_id, card_id, type, message, read_at, created_at';
const LIST_LIMIT = 50;

/** Saves notifications and delivers them live. */
export function createNotifier({ db, realtime }) {
  const insert = db.prepare(`
    INSERT INTO notifications (recipient_id, actor_id, board_id, card_id, type, message)
    VALUES (@recipientId, @actorId, @boardId, @cardId, @type, @message)
    RETURNING ${COLUMNS}
  `);
  const countUnread = db
    .prepare('SELECT COUNT(*) FROM notifications WHERE recipient_id = ? AND read_at IS NULL')
    .pluck();
  const boardRecipients = db
    .prepare('SELECT DISTINCT recipient_id FROM notifications WHERE board_id = ?')
    .pluck();

  /** Tells a user's open pages that their notifications changed other than by a new one. */
  const sendUpdated = (userId) =>
    realtime.sendToUser(userId, {
      type: 'notifications.updated',
      unread_count: countUnread.get(userId),
    });

  /** Notifies each recipient once, leaving out the person who did it. */
  function notify(recipientIds, { actorId, boardId, cardId = null, type, message }) {
    for (const recipientId of new Set(recipientIds)) {
      if (recipientId === actorId) continue;
      const notification = insert.get({ recipientId, actorId, boardId, cardId, type, message });
      realtime.sendToUser(recipientId, {
        type: 'notification.created',
        notification,
        unread_count: countUnread.get(recipientId),
      });
    }
  }

  return {
    notify,
    sendUpdated,
    countUnread: (userId) => countUnread.get(userId),
    boardRecipients: (boardId) => boardRecipients.all(boardId),
  };
}

/** Mounted at /api/notifications. Every statement is scoped to the current user. */
export function createNotificationsRouter({ db, requireAuth, notifier }) {
  const latest = db.prepare(
    `SELECT ${COLUMNS} FROM notifications WHERE recipient_id = ? ORDER BY id DESC LIMIT ${LIST_LIMIT}`,
  );
  const findOne = db.prepare(
    `SELECT ${COLUMNS} FROM notifications WHERE id = ? AND recipient_id = ?`,
  );
  const markRead = db.prepare(`
    UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND recipient_id = ? AND read_at IS NULL
  `);
  const markAllRead = db.prepare(`
    UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE recipient_id = ? AND read_at IS NULL
  `);

  const router = Router();
  router.use(requireAuth);

  // The most recent ones; unread_count covers all of them.
  router.get('/', (req, res) => {
    res.json({
      notifications: latest.all(req.user.id),
      unread_count: notifier.countUnread(req.user.id),
    });
  });

  router.get('/unread-count', (req, res) => {
    res.json({ unread_count: notifier.countUnread(req.user.id) });
  });

  router.post('/read-all', (req, res) => {
    if (markAllRead.run(req.user.id).changes) notifier.sendUpdated(req.user.id);
    res.json({ unread_count: notifier.countUnread(req.user.id) });
  });

  // Marking one twice is harmless and keeps the first time.
  router.post('/:notificationId/read', (req, res) => {
    const id = parseId(req.params.notificationId);
    const changed = id && markRead.run(id, req.user.id).changes;
    const notification = id && findOne.get(id, req.user.id);
    if (!notification) return res.status(404).json({ error: 'Notification not found.' });
    if (changed) notifier.sendUpdated(req.user.id);
    res.json({ notification, unread_count: notifier.countUnread(req.user.id) });
  });

  return router;
}
