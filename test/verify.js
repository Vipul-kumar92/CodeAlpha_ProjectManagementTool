const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { createAppServer } = require('../server');

async function run() {
  const { server, db } = createAppServer({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  let wsMarcus;
  try {
    // 1. Login two demo users
    const elenaRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'elena@demo.com', password: 'Demo@1234' }),
    });
    assert.equal(elenaRes.status, 200);
    const elena = await elenaRes.json();

    const marcusRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'marcus@demo.com', password: 'Demo@1234' }),
    });
    assert.equal(marcusRes.status, 200);
    const marcus = await marcusRes.json();

    // 2. Connect Marcus via WebSocket and collect events
    const receivedEvents = [];
    wsMarcus = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(marcus.token)}`);
    await new Promise((resolve, reject) => {
      wsMarcus.once('open', resolve);
      wsMarcus.once('error', reject);
    });
    wsMarcus.on('message', (raw) => {
      receivedEvents.push(JSON.parse(raw.toString()));
    });

    // 3. Elena creates a group project inviting Marcus
    const projRes = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${elena.token}` },
      body: JSON.stringify({
        name: 'Realtime Sprint',
        description: 'Testing WS notifications and Kanban',
        memberEmails: ['marcus@demo.com'],
      }),
    });
    assert.equal(projRes.status, 201);
    const { project } = await projRes.json();

    // 4. Elena creates and assigns a task to Marcus
    const taskRes = await fetch(`${base}/api/projects/${project.id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${elena.token}` },
      body: JSON.stringify({
        title: 'Build WebSocket Alert',
        description: 'Verify real-time delivery',
        status: 'todo',
        priority: 'high',
        assigneeId: marcus.user.id,
      }),
    });
    assert.equal(taskRes.status, 201);
    const { task } = await taskRes.json();

    // 5. Marcus moves task to in_progress and comments
    const patchRes = await fetch(`${base}/api/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${marcus.token}` },
      body: JSON.stringify({ status: 'in_progress' }),
    });
    assert.equal(patchRes.status, 200);

    const commentRes = await fetch(`${base}/api/tasks/${task.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${marcus.token}` },
      body: JSON.stringify({ content: 'Started working on this task!' }),
    });
    assert.equal(commentRes.status, 201);

    // Wait briefly for WS messages to arrive
    await new Promise((r) => setTimeout(r, 150));

    assert.ok(receivedEvents.some((e) => e.type === 'task_created'), 'Expected WS task_created event');
    assert.ok(receivedEvents.some((e) => e.type === 'notification'), 'Expected WS notification event');
    assert.ok(receivedEvents.some((e) => e.type === 'comment_added'), 'Expected WS comment_added event');

    // Verify persistent notifications for Marcus
    const notifRes = await fetch(`${base}/api/notifications`, {
      headers: { Authorization: `Bearer ${marcus.token}` },
    });
    const notifData = await notifRes.json();
    assert.ok(notifData.notifications.length >= 2);

    console.log('Task 3 (CodeAlpha_ProjectManagementTool) verification passed!');
  } finally {
    if (wsMarcus) wsMarcus.close();
    server.close();
    db.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
