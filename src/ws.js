const { WebSocketServer } = require('ws');
const { verifyToken } = require('./auth');

function createRealtimeHub(server, db) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const userSockets = new Map(); // userId -> Set<WebSocket>

  function addSocket(userId, ws) {
    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId).add(ws);
  }

  function removeSocket(userId, ws) {
    const set = userSockets.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      userSockets.delete(userId);
    }
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');
    const decoded = verifyToken(token);

    if (!decoded || !decoded.userId) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const userId = decoded.userId;
    addSocket(userId, ws);
    ws.send(JSON.stringify({ type: 'connected', userId }));

    ws.on('close', () => removeSocket(userId, ws));
    ws.on('error', () => removeSocket(userId, ws));
  });

  function sendToUser(userId, payload) {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    const msg = JSON.stringify(payload);
    for (const ws of sockets) {
      if (ws.readyState === 1) {
        ws.send(msg);
      }
    }
  }

  function broadcastToProject(projectId, payload) {
    const members = db
      .prepare('SELECT user_id FROM project_members WHERE project_id = ?')
      .all(projectId);
    for (const m of members) {
      sendToUser(m.user_id, payload);
    }
  }

  function notifyUser({ userId, projectId, taskId, message }) {
    if (!userId) return null;
    const res = db
      .prepare('INSERT INTO notifications (user_id, project_id, task_id, message) VALUES (?, ?, ?, ?)')
      .run(userId, projectId || null, taskId || null, message);

    const notification = db
      .prepare('SELECT * FROM notifications WHERE id = ?')
      .get(Number(res.lastInsertRowid));

    sendToUser(userId, { type: 'notification', notification });
    return notification;
  }

  return {
    wss,
    sendToUser,
    broadcastToProject,
    notifyUser,
  };
}

module.exports = { createRealtimeHub };
