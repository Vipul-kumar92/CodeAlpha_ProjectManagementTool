const express = require('express');
const { requireAuth } = require('../auth');

function createNotificationsRouter(db) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30')
      .all(req.user.userId);
    const unreadCount = notifications.filter((n) => n.is_read === 0).length;
    res.json({ notifications, unreadCount });
  });

  router.post('/read-all', (req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.userId);
    res.json({ success: true });
  });

  router.patch('/:id/read', (req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
      Number(req.params.id),
      req.user.userId
    );
    res.json({ success: true });
  });

  return router;
}

module.exports = { createNotificationsRouter };
