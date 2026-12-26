const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { initDatabase } = require('./src/db');
const { createRealtimeHub } = require('./src/ws');
const { createAuthRouter } = require('./src/routes/auth');
const { createProjectsRouter } = require('./src/routes/projects');
const { createTasksRouter } = require('./src/routes/tasks');
const { createNotificationsRouter } = require('./src/routes/notifications');

function createAppServer({ dbPath } = {}) {
  const db = initDatabase(dbPath);
  const app = express();
  const server = http.createServer(app);
  const hub = createRealtimeHub(server, db);

  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'CodeAlpha_ProjectManagementTool' });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/projects', createProjectsRouter(db, hub));
  app.use('/api', createTasksRouter(db, hub));
  app.use('/api/notifications', createNotificationsRouter(db));

  app.use((req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API endpoint not found.' });
    }
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  return { app, server, db, hub };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3003);
  const { server } = createAppServer();
  server.listen(port, () => {
    console.log(`CodeAlpha Project Management Tool listening at http://localhost:${port}`);
  });
}

module.exports = { createAppServer };
