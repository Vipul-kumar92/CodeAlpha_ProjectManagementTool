const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

function initDatabase(dbPath) {
  const resolvedPath = dbPath || path.join(__dirname, '..', 'data', 'pm.db');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role_title TEXT NOT NULL DEFAULT 'Contributor',
      avatar_color TEXT NOT NULL DEFAULT '#4f46e5',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#4f46e5',
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS project_members (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (project_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'done')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      due_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
      task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedDatabase(db);
  return db;
}

function seedDatabase(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount > 0) return;

  const passwordHash = hashPassword('Demo@1234');
  const insertUser = db.prepare(
    'INSERT INTO users (name, email, role_title, avatar_color, password_hash) VALUES (?, ?, ?, ?, ?)'
  );

  const elenaId = Number(
    insertUser.run('Elena Vance', 'elena@demo.com', 'Product Lead', '#4f46e5', passwordHash).lastInsertRowid
  );
  const marcusId = Number(
    insertUser.run('Marcus Chen', 'marcus@demo.com', 'Full-Stack Dev', '#059669', passwordHash).lastInsertRowid
  );
  const sofiaId = Number(
    insertUser.run('Sofia Alvarez', 'sofia@demo.com', 'UI/UX Designer', '#db2777', passwordHash).lastInsertRowid
  );

  const insertProject = db.prepare(
    'INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)'
  );
  const p1Id = Number(
    insertProject.run(
      'Web Platform v2 Launch',
      'Cross-functional sprint board for API hardening, checkout redesign, and QA release.',
      '#4f46e5',
      elenaId
    ).lastInsertRowid
  );
  const p2Id = Number(
    insertProject.run(
      'Design System Refresh',
      'Shared component tokens, accessibility audit, and dark-mode contrast pass.',
      '#059669',
      sofiaId
    ).lastInsertRowid
  );

  const insertMember = db.prepare(
    'INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
  );
  insertMember.run(p1Id, elenaId, 'owner');
  insertMember.run(p1Id, marcusId, 'member');
  insertMember.run(p1Id, sofiaId, 'member');
  insertMember.run(p2Id, sofiaId, 'owner');
  insertMember.run(p2Id, elenaId, 'member');

  const insertTask = db.prepare(
    `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, creator_id, due_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const t1 = Number(
    insertTask.run(
      p1Id,
      'Finalize REST API rate limiting',
      'Add sliding-window rate limits to public authentication endpoints and verify 429 headers.',
      'in_progress',
      'high',
      marcusId,
      elenaId,
      '2026-12-22'
    ).lastInsertRowid
  );
  const t2 = Number(
    insertTask.run(
      p1Id,
      'Design empty-state illustrations',
      'Create crisp SVG empty states for project boards and notifications tray.',
      'review',
      'medium',
      sofiaId,
      elenaId,
      '2026-12-20'
    ).lastInsertRowid
  );
  insertTask.run(
    p1Id,
    'Write WebSocket reconnect backoff',
    'Ensure clients automatically reconnect with exponential backoff when the server restarts.',
    'todo',
    'urgent',
    marcusId,
    elenaId,
    '2026-12-24'
  );
  insertTask.run(
    p1Id,
    'Set up SQLite WAL backup script',
    'Configure daily snapshot verification for production SQLite databases.',
    'done',
    'low',
    elenaId,
    marcusId,
    '2026-12-15'
  );
  insertTask.run(
    p2Id,
    'Audit WCAG AA color contrast',
    'Verify all badge, pill, and secondary text combinations meet 4.5:1 contrast ratio.',
    'in_progress',
    'high',
    sofiaId,
    sofiaId,
    '2026-12-23'
  );

  const insertComment = db.prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)');
  insertComment.run(t1, marcusId, 'Middleware is implemented; running load tests on /api/auth/login now.');
  insertComment.run(t1, elenaId, 'Awesome — please share the p95 latency numbers once done.');
  insertComment.run(t2, sofiaId, 'Uploaded first batch of SVG assets for review!');

  db.prepare(
    'INSERT INTO notifications (user_id, project_id, task_id, message) VALUES (?, ?, ?, ?)'
  ).run(elenaId, p1Id, t1, 'Marcus Chen commented on "Finalize REST API rate limiting"');
}

module.exports = { initDatabase };
