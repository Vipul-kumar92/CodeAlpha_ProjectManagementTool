const express = require('express');
const { hashPassword, verifyPassword, signToken, requireAuth } = require('../auth');

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role_title: row.role_title,
    avatar_color: row.avatar_color,
    created_at: row.created_at,
  };
}

function createAuthRouter(db) {
  const router = express.Router();

  router.post('/register', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const roleTitle = String(req.body?.roleTitle || 'Contributor').trim() || 'Contributor';
    const password = String(req.body?.password || '');

    if (name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    if (!email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'Email is already registered.' });
    }

    const colors = ['#4f46e5', '#059669', '#db2777', '#d97706', '#0284c7'];
    const color = colors[Math.floor(Math.random() * colors.length)];

    const result = db
      .prepare('INSERT INTO users (name, email, role_title, avatar_color, password_hash) VALUES (?, ?, ?, ?, ?)')
      .run(name, email, roleTitle, color, hashPassword(password));

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
    const user = sanitizeUser(userRow);
    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    return res.status(201).json({ token, user });
  });

  router.post('/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = sanitizeUser(row);
    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    return res.json({ token, user });
  });

  router.get('/me', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId);
    if (!row) return res.status(404).json({ error: 'User not found.' });
    return res.json({ user: sanitizeUser(row) });
  });

  router.get('/users', requireAuth, (_req, res) => {
    const rows = db
      .prepare('SELECT id, name, email, role_title, avatar_color FROM users ORDER BY name ASC')
      .all();
    res.json({ users: rows });
  });

  return router;
}

module.exports = { createAuthRouter };
