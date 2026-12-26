const express = require('express');
const { requireAuth } = require('../auth');
const { isMember, getTaskWithDetails } = require('./projects');

const VALID_STATUSES = new Set(['todo', 'in_progress', 'review', 'done']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);

function createTasksRouter(db, hub) {
  const router = express.Router();
  router.use(requireAuth);

  router.post('/projects/:projectId/tasks', (req, res) => {
    const projectId = Number(req.params.projectId);
    if (!isMember(db, projectId, req.user.userId)) {
      return res.status(403).json({ error: 'You are not a member of this project.' });
    }

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'todo';
    const priority = VALID_PRIORITIES.has(req.body?.priority) ? req.body.priority : 'medium';
    const assigneeId = req.body?.assigneeId ? Number(req.body.assigneeId) : null;
    const dueDate = req.body?.dueDate ? String(req.body.dueDate).trim() : null;

    if (title.length < 2) {
      return res.status(400).json({ error: 'Task title must be at least 2 characters.' });
    }

    if (assigneeId && !isMember(db, projectId, assigneeId)) {
      return res.status(400).json({ error: 'Assignee must be a member of the project.' });
    }

    const resTask = db
      .prepare(
        `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, creator_id, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(projectId, title, description, status, priority, assigneeId, req.user.userId, dueDate);

    const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(resTask.lastInsertRowid));
    const task = getTaskWithDetails(db, taskRow);

    if (assigneeId && assigneeId !== req.user.userId) {
      hub.notifyUser({
        userId: assigneeId,
        projectId,
        taskId: task.id,
        message: `${req.user.name} assigned you to "${task.title}"`,
      });
    }

    hub.broadcastToProject(projectId, { type: 'task_created', projectId, task });
    return res.status(201).json({ task });
  });

  router.patch('/tasks/:id', (req, res) => {
    const taskId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });

    if (!isMember(db, existing.project_id, req.user.userId)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : existing.title;
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
    const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : existing.status;
    const priority = VALID_PRIORITIES.has(req.body?.priority) ? req.body.priority : existing.priority;
    const dueDate = req.body?.dueDate !== undefined ? (req.body.dueDate || null) : existing.due_date;

    let assigneeId = existing.assignee_id;
    if (req.body?.assigneeId !== undefined) {
      assigneeId = req.body.assigneeId ? Number(req.body.assigneeId) : null;
      if (assigneeId && !isMember(db, existing.project_id, assigneeId)) {
        return res.status(400).json({ error: 'Assignee must be a project member.' });
      }
    }

    if (title.length < 2) {
      return res.status(400).json({ error: 'Task title must be at least 2 characters.' });
    }

    db.prepare(
      `UPDATE tasks
       SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, due_date = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, description, status, priority, assigneeId, dueDate, taskId);

    const updatedRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    const task = getTaskWithDetails(db, updatedRow);

    if (assigneeId && assigneeId !== existing.assignee_id && assigneeId !== req.user.userId) {
      hub.notifyUser({
        userId: assigneeId,
        projectId: existing.project_id,
        taskId: task.id,
        message: `${req.user.name} assigned you to "${task.title}"`,
      });
    } else if (status !== existing.status && existing.assignee_id && existing.assignee_id !== req.user.userId) {
      hub.notifyUser({
        userId: existing.assignee_id,
        projectId: existing.project_id,
        taskId: task.id,
        message: `${req.user.name} moved "${task.title}" to ${status.replace('_', ' ')}`,
      });
    }

    hub.broadcastToProject(existing.project_id, { type: 'task_updated', projectId: existing.project_id, task });
    return res.json({ task });
  });

  router.delete('/tasks/:id', (req, res) => {
    const taskId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });

    if (!isMember(db, existing.project_id, req.user.userId)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
    hub.broadcastToProject(existing.project_id, {
      type: 'task_deleted',
      projectId: existing.project_id,
      taskId,
    });
    return res.json({ deleted: true });
  });

  router.get('/tasks/:id/comments', (req, res) => {
    const taskId = Number(req.params.id);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    if (!isMember(db, task.project_id, req.user.userId)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const comments = db
      .prepare(
        `SELECT c.*, u.name AS author_name, u.avatar_color AS author_color, u.role_title AS author_role
         FROM comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.task_id = ?
         ORDER BY c.id ASC`
      )
      .all(taskId);

    return res.json({ comments });
  });

  router.post('/tasks/:id/comments', (req, res) => {
    const taskId = Number(req.params.id);
    const content = String(req.body?.content || '').trim();
    if (!content) {
      return res.status(400).json({ error: 'Comment content is required.' });
    }

    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    if (!isMember(db, task.project_id, req.user.userId)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const resComment = db
      .prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)')
      .run(taskId, req.user.userId, content);

    const comment = db
      .prepare(
        `SELECT c.*, u.name AS author_name, u.avatar_color AS author_color, u.role_title AS author_role
         FROM comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.id = ?`
      )
      .get(Number(resComment.lastInsertRowid));

    const recipients = new Set();
    if (task.assignee_id && task.assignee_id !== req.user.userId) recipients.add(task.assignee_id);
    if (task.creator_id && task.creator_id !== req.user.userId) recipients.add(task.creator_id);

    for (const recipientId of recipients) {
      hub.notifyUser({
        userId: recipientId,
        projectId: task.project_id,
        taskId: task.id,
        message: `${req.user.name} commented on "${task.title}"`,
      });
    }

    hub.broadcastToProject(task.project_id, {
      type: 'comment_added',
      projectId: task.project_id,
      taskId,
      comment,
    });

    return res.status(201).json({ comment });
  });

  return router;
}

module.exports = { createTasksRouter };
