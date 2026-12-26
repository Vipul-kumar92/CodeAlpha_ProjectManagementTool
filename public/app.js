const COLUMNS = [
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Review' },
  { key: 'done', label: 'Done' },
];

const state = {
  user: null,
  token: localStorage.getItem('flowboard_token') || null,
  projects: [],
  activeProjectId: null,
  activeProject: null,
  members: [],
  tasks: [],
  notifications: [],
  unreadCount: 0,
  allUsers: [],
  ws: null,
  authMode: 'login',
  openTaskId: null,
};

const els = {
  authGate: document.getElementById('authGate'),
  workspaceShell: document.getElementById('workspaceShell'),
  authForm: document.getElementById('authForm'),
  authError: document.getElementById('authError'),
  authName: document.getElementById('authName'),
  authRole: document.getElementById('authRole'),
  authEmail: document.getElementById('authEmail'),
  authPassword: document.getElementById('authPassword'),
  authSubmitBtn: document.getElementById('authSubmitBtn'),
  regNameField: document.getElementById('regNameField'),
  regRoleField: document.getElementById('regRoleField'),
  tabLogin: document.getElementById('tabLogin'),
  tabRegister: document.getElementById('tabRegister'),
  wsStatusPill: document.getElementById('wsStatusPill'),
  projectList: document.getElementById('projectList'),
  currentUserCard: document.getElementById('currentUserCard'),
  activeProjectName: document.getElementById('activeProjectName'),
  activeProjectDesc: document.getElementById('activeProjectDesc'),
  memberStack: document.getElementById('memberStack'),
  kanbanBoard: document.getElementById('kanbanBoard'),
  notifBadge: document.getElementById('notifBadge'),
  notifDropdown: document.getElementById('notifDropdown'),
  notifList: document.getElementById('notifList'),
  newProjectModal: document.getElementById('newProjectModal'),
  inviteModal: document.getElementById('inviteModal'),
  newTaskModal: document.getElementById('newTaskModal'),
  taskDetailModal: document.getElementById('taskDetailModal'),
  taskDetailBody: document.getElementById('taskDetailBody'),
  toastContainer: document.getElementById('toastContainer'),
};

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = String(text ?? '');
  return div.innerHTML;
}

function initials(name) {
  return String(name || '?')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function showToast(msg, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = msg;
  els.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

async function apiFetch(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function connectWebSocket() {
  if (!state.token) return;
  if (state.ws) {
    state.ws.close();
    state.ws = null;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(state.token)}`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    els.wsStatusPill.textContent = '● Live';
    els.wsStatusPill.classList.add('online');
  });

  ws.addEventListener('close', () => {
    els.wsStatusPill.textContent = '● Offline';
    els.wsStatusPill.classList.remove('online');
  });

  ws.addEventListener('message', async (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }

    if (payload.type === 'notification') {
      await loadNotifications();
      showToast(`🔔 ${payload.notification.message}`);
    } else if (payload.projectId && payload.projectId === state.activeProjectId) {
      await loadBoard(state.activeProjectId);
      if (state.openTaskId && payload.type === 'comment_added' && payload.taskId === state.openTaskId) {
        await openTaskDetail(state.openTaskId);
      }
    } else if (payload.type === 'project_created') {
      await loadProjects();
    }
  });
}

function renderCurrentUser() {
  if (!state.user) return;
  els.currentUserCard.innerHTML = `
    <div class="avatar" style="background:${escapeHtml(state.user.avatar_color)};border:none;">${initials(state.user.name)}</div>
    <div style="min-width:0;">
      <div style="font-weight:600;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(state.user.name)}</div>
      <div style="font-size:0.75rem;color:#94a3b8;">${escapeHtml(state.user.role_title)}</div>
    </div>
  `;
}

function renderProjectSidebar() {
  els.projectList.innerHTML = state.projects
    .map(
      (p) => `
      <button type="button" class="project-item ${p.id === state.activeProjectId ? 'active' : ''}" onclick="window.__selectProject(${p.id})">
        <span style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span class="project-dot" style="background:${escapeHtml(p.color)}"></span>
          <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</span>
        </span>
        <span style="font-size:0.75rem;opacity:0.8;">${p.task_count}</span>
      </button>
    `
    )
    .join('');
}

window.__selectProject = (id) => loadBoard(id);

function renderBoard() {
  if (!state.activeProject) {
    els.activeProjectName.textContent = 'No projects yet';
    els.activeProjectDesc.textContent = 'Create a new group project to get started.';
    els.memberStack.innerHTML = '';
    els.kanbanBoard.innerHTML = '';
    return;
  }

  els.activeProjectName.textContent = state.activeProject.name;
  els.activeProjectDesc.textContent = state.activeProject.description || 'Collaborative team board';

  els.memberStack.innerHTML = state.members
    .map(
      (m) =>
        `<div class="avatar" title="${escapeHtml(m.name)} (${escapeHtml(m.role_title)})" style="background:${escapeHtml(m.avatar_color)}">${initials(m.name)}</div>`
    )
    .join('');

  els.kanbanBoard.innerHTML = COLUMNS.map((col) => {
    const colTasks = state.tasks.filter((t) => t.status === col.key);
    return `
      <section class="kanban-col" data-status="${col.key}">
        <div class="col-header">
          <span class="col-title">${col.label}</span>
          <span class="col-count">${colTasks.length}</span>
        </div>
        <div class="task-list">
          ${colTasks
            .map(
              (t) => `
              <article class="task-card" draggable="true" data-task-id="${t.id}" onclick="window.__openTask(${t.id})">
                <div class="task-card-top">
                  <span class="priority-pill priority-${escapeHtml(t.priority)}">${escapeHtml(t.priority)}</span>
                  ${t.due_date ? `<span class="muted" style="font-size:0.74rem;">Due ${escapeHtml(t.due_date)}</span>` : ''}
                </div>
                <h4 class="task-title">${escapeHtml(t.title)}</h4>
                <div class="task-meta">
                  <span>💬 ${t.comment_count}</span>
                  ${
                    t.assignee
                      ? `<span style="display:inline-flex;align-items:center;gap:5px;">
                          <span class="avatar" style="width:22px;height:22px;font-size:0.65rem;background:${escapeHtml(t.assignee.avatar_color)}">${initials(t.assignee.name)}</span>
                          <span>${escapeHtml(t.assignee.name.split(' ')[0])}</span>
                        </span>`
                      : `<span>Unassigned</span>`
                  }
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }).join('');

  attachDragHandlers();
}

function attachDragHandlers() {
  let draggedTaskId = null;

  document.querySelectorAll('.task-card').forEach((card) => {
    card.addEventListener('dragstart', () => {
      draggedTaskId = Number(card.dataset.taskId);
    });
  });

  document.querySelectorAll('.kanban-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const targetStatus = col.dataset.status;
      if (!draggedTaskId) return;
      const task = state.tasks.find((t) => t.id === draggedTaskId);
      if (!task || task.status === targetStatus) return;

      try {
        await apiFetch(`/api/tasks/${draggedTaskId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: targetStatus }),
        });
        await loadBoard(state.activeProjectId);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

window.__openTask = (taskId) => openTaskDetail(taskId);

async function openTaskDetail(taskId) {
  state.openTaskId = taskId;
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  els.taskDetailModal.classList.remove('hidden');
  els.taskDetailBody.innerHTML = `<p class="muted">Loading task thread...</p>`;

  try {
    const { comments } = await apiFetch(`/api/tasks/${taskId}/comments`);
    const memberOptions = [
      `<option value="">Unassigned</option>`,
      ...state.members.map(
        (m) =>
          `<option value="${m.id}" ${task.assignee_id === m.id ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(m.role_title)})</option>`
      ),
    ].join('');

    els.taskDetailBody.innerHTML = `
      <form id="editTaskForm" class="stack">
        <div class="field">
          <label>Title</label>
          <input id="detailTitle" type="text" value="${escapeHtml(task.title)}" required />
        </div>
        <div class="field">
          <label>Description</label>
          <textarea id="detailDesc" rows="3">${escapeHtml(task.description)}</textarea>
        </div>
        <div class="form-row">
          <div class="field">
            <label>Status</label>
            <select id="detailStatus">
              ${COLUMNS.map(
                (c) => `<option value="${c.key}" ${task.status === c.key ? 'selected' : ''}>${c.label}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label>Priority</label>
            <select id="detailPriority">
              ${['low', 'medium', 'high', 'urgent']
                .map((p) => `<option value="${p}" ${task.priority === p ? 'selected' : ''}>${p}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label>Assignee</label>
            <select id="detailAssignee">${memberOptions}</select>
          </div>
          <div class="field">
            <label>Due Date</label>
            <input id="detailDue" type="date" value="${escapeHtml(task.due_date || '')}" />
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;gap:10px;">
          <button type="button" class="btn btn-danger btn-sm" id="deleteTaskBtn">Delete Task</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Changes</button>
        </div>
      </form>

      <div class="comment-thread">
        <h4 style="margin:0 0 10px;">Discussion (${comments.length})</h4>
        <div id="taskCommentsList">
          ${
            comments.length === 0
              ? '<p class="muted" style="font-size:0.85rem;">No comments yet. Discuss progress or blockers below.</p>'
              : comments
                  .map(
                    (c) => `
                    <div class="comment-card">
                      <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                        <strong>${escapeHtml(c.author_name)}</strong>
                        <span class="muted" style="font-size:0.75rem;">${escapeHtml(c.created_at)}</span>
                      </div>
                      <div>${escapeHtml(c.content)}</div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>
        <form id="addTaskCommentForm" style="display:flex;gap:8px;margin-top:10px;">
          <input id="newCommentInput" type="text" required placeholder="Write a comment..." style="flex:1;padding:8px 11px;border:1px solid var(--border);border-radius:9px;" />
          <button type="submit" class="btn btn-primary btn-sm">Send</button>
        </form>
      </div>
    `;

    document.getElementById('editTaskForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch(`/api/tasks/${taskId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: document.getElementById('detailTitle').value.trim(),
            description: document.getElementById('detailDesc').value.trim(),
            status: document.getElementById('detailStatus').value,
            priority: document.getElementById('detailPriority').value,
            assigneeId: document.getElementById('detailAssignee').value || null,
            dueDate: document.getElementById('detailDue').value || null,
          }),
        });
        await loadBoard(state.activeProjectId);
        showToast('Task updated');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('deleteTaskBtn').addEventListener('click', async () => {
      try {
        await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
        state.openTaskId = null;
        els.taskDetailModal.classList.add('hidden');
        await loadBoard(state.activeProjectId);
        showToast('Task deleted');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('addTaskCommentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('newCommentInput');
      const content = input.value.trim();
      if (!content) return;
      try {
        await apiFetch(`/api/tasks/${taskId}/comments`, {
          method: 'POST',
          body: JSON.stringify({ content }),
        });
        input.value = '';
        await loadBoard(state.activeProjectId);
        await openTaskDetail(taskId);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  } catch (err) {
    els.taskDetailBody.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
  }
}

async function loadProjects() {
  const { projects } = await apiFetch('/api/projects');
  state.projects = projects;
  if (!state.activeProjectId && projects.length > 0) {
    state.activeProjectId = projects[0].id;
  }
  renderProjectSidebar();
  if (state.activeProjectId) {
    await loadBoard(state.activeProjectId);
  } else {
    state.activeProject = null;
    renderBoard();
  }
}

async function loadBoard(projectId) {
  state.activeProjectId = projectId;
  renderProjectSidebar();
  const data = await apiFetch(`/api/projects/${projectId}`);
  state.activeProject = data.project;
  state.members = data.members;
  state.tasks = data.tasks;
  renderBoard();
}

async function loadNotifications() {
  const data = await apiFetch('/api/notifications');
  state.notifications = data.notifications;
  state.unreadCount = data.unreadCount;

  els.notifBadge.textContent = data.unreadCount;
  els.notifBadge.classList.toggle('hidden', data.unreadCount === 0);

  if (data.notifications.length === 0) {
    els.notifList.innerHTML = `<p class="muted" style="font-size:0.84rem;">No notifications yet.</p>`;
    return;
  }

  els.notifList.innerHTML = data.notifications
    .map(
      (n) => `
      <div class="notif-item ${n.is_read === 0 ? 'unread' : ''}">
        <div>${escapeHtml(n.message)}</div>
        <div class="muted" style="font-size:0.72rem;margin-top:3px;">${escapeHtml(n.created_at)}</div>
      </div>
    `
    )
    .join('');
}

async function enterWorkspace() {
  els.authGate.classList.add('hidden');
  els.workspaceShell.classList.remove('hidden');
  renderCurrentUser();
  connectWebSocket();

  const usersRes = await apiFetch('/api/auth/users');
  state.allUsers = usersRes.users;
  document.getElementById('knownUsersDatalist').innerHTML = state.allUsers
    .map((u) => `<option value="${escapeHtml(u.email)}">${escapeHtml(u.name)}</option>`)
    .join('');

  await Promise.all([loadProjects(), loadNotifications()]);
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isReg = mode === 'register';
  els.tabRegister.classList.toggle('active', isReg);
  els.tabLogin.classList.toggle('active', !isReg);
  els.regNameField.classList.toggle('hidden', !isReg);
  els.regRoleField.classList.toggle('hidden', !isReg);
  els.authName.required = isReg;
  els.authSubmitBtn.textContent = isReg ? 'Create Account' : 'Sign In';
  els.authError.classList.add('hidden');
}

function bindEvents() {
  els.tabLogin.addEventListener('click', () => setAuthMode('login'));
  els.tabRegister.addEventListener('click', () => setAuthMode('register'));

  document.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAuthMode('login');
      els.authEmail.value = btn.dataset.demo;
      els.authPassword.value = 'Demo@1234';
      els.authForm.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  });

  els.authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authError.classList.add('hidden');
    try {
      const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        state.authMode === 'register'
          ? {
              name: els.authName.value.trim(),
              roleTitle: els.authRole.value.trim() || 'Contributor',
              email: els.authEmail.value.trim(),
              password: els.authPassword.value,
            }
          : {
              email: els.authEmail.value.trim(),
              password: els.authPassword.value,
            };
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('flowboard_token', data.token);
      await enterWorkspace();
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.classList.remove('hidden');
    }
  });

  document.getElementById('signOutBtn').addEventListener('click', () => {
    if (state.ws) state.ws.close();
    state.token = null;
    state.user = null;
    state.activeProjectId = null;
    localStorage.removeItem('flowboard_token');
    els.workspaceShell.classList.add('hidden');
    els.authGate.classList.remove('hidden');
  });

  document.getElementById('openNewProjectBtn').addEventListener('click', () => {
    els.newProjectModal.classList.remove('hidden');
  });
  document.getElementById('closeProjectModal').addEventListener('click', () => {
    els.newProjectModal.classList.add('hidden');
  });

  document.getElementById('newProjectForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const memberEmails = document
      .getElementById('projectMembersInput')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const { project } = await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('projectNameInput').value.trim(),
          description: document.getElementById('projectDescInput').value.trim(),
          memberEmails,
        }),
      });
      e.target.reset();
      els.newProjectModal.classList.add('hidden');
      state.activeProjectId = project.id;
      await loadProjects();
      showToast(`Project "${project.name}" created`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('inviteMemberBtn').addEventListener('click', () => {
    document.getElementById('inviteError').classList.add('hidden');
    els.inviteModal.classList.remove('hidden');
  });
  document.getElementById('closeInviteModal').addEventListener('click', () => {
    els.inviteModal.classList.add('hidden');
  });
  document.getElementById('inviteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('inviteError');
    errEl.classList.add('hidden');
    try {
      await apiFetch(`/api/projects/${state.activeProjectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: document.getElementById('inviteEmailInput').value.trim() }),
      });
      e.target.reset();
      els.inviteModal.classList.add('hidden');
      await loadBoard(state.activeProjectId);
      showToast('Member added to project');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('openNewTaskBtn').addEventListener('click', () => {
    const assigneeSelect = document.getElementById('newTaskAssignee');
    assigneeSelect.innerHTML = [
      `<option value="">Unassigned</option>`,
      ...state.members.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`),
    ].join('');
    els.newTaskModal.classList.remove('hidden');
  });
  document.getElementById('closeNewTaskModal').addEventListener('click', () => {
    els.newTaskModal.classList.add('hidden');
  });

  document.getElementById('newTaskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/projects/${state.activeProjectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('newTaskTitle').value.trim(),
          description: document.getElementById('newTaskDesc').value.trim(),
          status: document.getElementById('newTaskStatus').value,
          priority: document.getElementById('newTaskPriority').value,
          assigneeId: document.getElementById('newTaskAssignee').value || null,
          dueDate: document.getElementById('newTaskDue').value || null,
        }),
      });
      e.target.reset();
      els.newTaskModal.classList.add('hidden');
      await loadBoard(state.activeProjectId);
      showToast('Task card added');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('closeTaskDetailModal').addEventListener('click', () => {
    state.openTaskId = null;
    els.taskDetailModal.classList.add('hidden');
  });

  document.getElementById('notifBellBtn').addEventListener('click', () => {
    els.notifDropdown.classList.toggle('hidden');
  });
  document.getElementById('markAllReadBtn').addEventListener('click', async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    await loadNotifications();
  });
}

async function init() {
  bindEvents();
  if (state.token) {
    try {
      const { user } = await apiFetch('/api/auth/me');
      state.user = user;
      await enterWorkspace();
      return;
    } catch {
      state.token = null;
      localStorage.removeItem('flowboard_token');
    }
  }
  els.authGate.classList.remove('hidden');
}

init();
