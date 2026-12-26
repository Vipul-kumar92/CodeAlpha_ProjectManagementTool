# CodeAlpha_ProjectManagementTool (Task 3)

A collaborative Trello/Asana-style project management tool (**FlowBoard**) built with **HTML, CSS, Vanilla JavaScript**, **Node.js + Express.js**, **SQLite** (`node:sqlite`), and **WebSockets** (`ws`).

## Features
- **Authentication System:** Registration, login, and role-based project membership.
- **Group Projects & Team Collaboration:** Create group projects, invite registered members by email, and view team member avatars on the board.
- **Kanban Project Boards & Task Cards:** 4-column board (`To Do`, `In Progress`, `Review`, `Done`) with drag-and-drop card movement, priority badges, due dates, and task assignment.
- **Task Discussion Comments:** Open any task card to edit details, reassign members, and collaborate via task comment threads.
- **Bonus — Real-Time Updates & Notifications (WebSockets):** Live `/ws` connection pushes instant board refreshes and unread notifications whenever tasks are assigned, moved, or commented on.

## Quick Start
```bash
npm install
npm start
```
Open `http://localhost:3003` in your browser.

**Demo Team Accounts (Password: `Demo@1234`):**
- `elena@demo.com` (Product Lead)
- `marcus@demo.com` (Full-Stack Dev)
- `sofia@demo.com` (UI/UX Designer)

## Automated Verification
```bash
npm test
```
