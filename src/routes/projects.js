const express = require('express');
const { requireAuth } = require('../auth');

function isMember(db, projectId, userId) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, userId)
  );
}

function getTaskWithDetails(db, taskRow) {
  const assignee = taskRow.assignee_id
    ? db
        .prepare('SELECT id, name, email, role_title, avatar_color FROM users WHERE id = ?')
        .get(taskRow.assignee_id)
    : null;
  const commentCount = db
    .prepare('SELECT COUNT(*) AS count FROM comments WHERE task_id = ?')
    .get(taskRow.id).count;
  return {
    ...taskRow,
    assignee,
    comment_count: commentCount,
  };
}

function createProjectsRouter(db, hub) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*,
                (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS member_count,
                (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count
         FROM projects p
         JOIN project_members pm ON pm.project_id = p.id
         WHERE pm.user_id = ?
         ORDER BY p.id DESC`
      )
      .all(req.user.userId);
    res.json({ projects: rows });
  });

  router.post('/', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    const color = String(req.body?.color || '#4f46e5').trim();
    const memberEmails = Array.isArray(req.body?.memberEmails) ? req.body.memberEmails : [];

    if (name.length < 2) {
      return res.status(400).json({ error: 'Project name must be at least 2 characters.' });
    }

    const resProj = db
      .prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)')
      .run(name, description, color, req.user.userId);
    const projectId = Number(resProj.lastInsertRowid);

    db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
      projectId,
      req.user.userId,
      'owner'
    );

    const insertMember = db.prepare(
      'INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
    );
    for (const rawEmail of memberEmails) {
      const email = String(rawEmail || '').trim().toLowerCase();
      if (!email) continue;
      const u = db.prepare('SELECT id, name FROM users WHERE email = ?').get(email);
      if (u && u.id !== req.user.userId) {
        insertMember.run(projectId, u.id, 'member');
        hub.notifyUser({
          userId: u.id,
          projectId,
          message: `${req.user.name} added you to project "${name}"`,
        });
      }
    }

    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    hub.broadcastToProject(projectId, { type: 'project_created', project });
    return res.status(201).json({ project });
  });

  router.get('/:id', (req, res) => {
    const projectId = Number(req.params.id);
    if (!isMember(db, projectId, req.user.userId)) {
      return res.status(403).json({ error: 'You do not have access to this project.' });
    }

    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const members = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role_title, u.avatar_color, pm.role
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ?
         ORDER BY pm.role DESC, u.name ASC`
      )
      .all(projectId);

    const taskRows = db
      .prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY id DESC')
      .all(projectId);

    const tasks = taskRows.map((t) => getTaskWithDetails(db, t));
    return res.json({ project, members, tasks });
  });

  router.post('/:id/members', (req, res) => {
    const projectId = Number(req.params.id);
    if (!isMember(db, projectId, req.user.userId)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const targetUser = db.prepare('SELECT id, name, email, role_title, avatar_color FROM users WHERE email = ?').get(email);
    if (!targetUser) {
      return res.status(404).json({ error: `No registered user found with email "${email}".` });
    }

    if (isMember(db, projectId, targetUser.id)) {
      return res.status(409).json({ error: `${targetUser.name} is already a member of this project.` });
    }

    db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
      projectId,
      targetUser.id,
      'member'
    );

    const project = db.prepare('SELECT name FROM projects WHERE id = ?').get(projectId);
    hub.notifyUser({
      userId: targetUser.id,
      projectId,
      message: `${req.user.name} added you to "${project.name}"`,
    });
    hub.broadcastToProject(projectId, { type: 'member_added', projectId, member: targetUser });

    return res.status(201).json({ member: { ...targetUser, role: 'member' } });
  });

  return router;
}

module.exports = { createProjectsRouter, isMember, getTaskWithDetails };
