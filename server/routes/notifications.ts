import { Router } from 'express';
import type { Request, Response } from 'express';
import { db } from '../db.ts';
import { requireAuth } from '../middleware.ts';
import { parsePositiveIntId } from '../security.ts';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

function getNotificationCounts(userId: number) {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0) AS unreadCount,
         COALESCE(SUM(CASE WHEN is_read = 1 THEN 1 ELSE 0 END), 0) AS readCount,
         COUNT(*) AS totalCount
       FROM notifications
       WHERE user_id = ?`
    )
    .get(userId) as { unreadCount: number; readCount: number; totalCount: number };

  return {
    unreadCount: Number(row?.unreadCount || 0),
    readCount: Number(row?.readCount || 0),
    totalCount: Number(row?.totalCount || 0),
  };
}

notificationsRouter.get('/', (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const notifications = db
    .prepare(
      `SELECT id, user_id AS userId, title, message, link, type,
              is_read AS isRead, created_at AS createdAt
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`
    )
    .all(userId)
    .map((n: any) => ({ ...n, isRead: Boolean(n.isRead) }));

  return res.json({
    notifications,
    ...getNotificationCounts(userId),
  });
});

notificationsRouter.post('/:id/read', (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid notification ID.' });
  }
  const upd = db
    .prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`)
    .run(id, userId);
  if (upd.changes === 0) {
    return res.status(404).json({ error: 'Notification not found.' });
  }
  return res.json({ ok: true, ...getNotificationCounts(userId) });
});

notificationsRouter.post('/read-all', (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(userId);
  return res.json({ ok: true, ...getNotificationCounts(userId) });
});

notificationsRouter.delete('/:id', (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid notification ID.' });
  }
  const del = db
    .prepare(`DELETE FROM notifications WHERE id = ? AND user_id = ?`)
    .run(id, userId);
  if (del.changes === 0) {
    return res.status(404).json({ error: 'Notification not found.' });
  }
  return res.json({ ok: true, ...getNotificationCounts(userId) });
});

notificationsRouter.delete('/', (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const scope = req.query.scope === 'read' ? 'read' : 'all';
  const del =
    scope === 'read'
      ? db.prepare(`DELETE FROM notifications WHERE user_id = ? AND is_read = 1`).run(userId)
      : db.prepare(`DELETE FROM notifications WHERE user_id = ?`).run(userId);
  return res.json({ ok: true, deletedCount: del.changes, ...getNotificationCounts(userId) });
});
