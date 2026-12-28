let onSessionExpired = () => {};

/** Called when a signed-in request is rejected because the session is no longer valid. */
export function setSessionExpiredHandler(handler) {
  onSessionExpired = handler;
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // On /auth routes a 401 just means "not logged in" or "wrong password".
    if (res.status === 401 && !path.startsWith('/auth/')) onSessionExpired();
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const cardPath = (boardId, listId, cardId) =>
  `/boards/${boardId}/lists/${listId}/cards/${cardId}`;
const checklistPath = (boardId, listId, cardId) =>
  `${cardPath(boardId, listId, cardId)}/checklist`;

export const api = {
  me: () => request('/auth/me'),
  signup: (email, password) =>
    request('/auth/signup', { method: 'POST', body: { email, password } }),
  login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password } }),
  logout: () => request('/auth/logout', { method: 'POST', body: {} }),
  boards: {
    list: () => request('/boards'),
    get: (id) => request(`/boards/${encodeURIComponent(id)}`),
    create: (values) => request('/boards', { method: 'POST', body: values }),
    update: (id, changes) => request(`/boards/${id}`, { method: 'PATCH', body: changes }),
    remove: (id) => request(`/boards/${id}`, { method: 'DELETE' }),
  },
  lists: {
    list: (boardId) => request(`/boards/${encodeURIComponent(boardId)}/lists`),
    create: (boardId, values) =>
      request(`/boards/${boardId}/lists`, { method: 'POST', body: values }),
    update: (boardId, id, changes) =>
      request(`/boards/${boardId}/lists/${id}`, { method: 'PATCH', body: changes }),
    remove: (boardId, id) => request(`/boards/${boardId}/lists/${id}`, { method: 'DELETE' }),
  },
  cards: {
    /** Every card on the board, in order within each list. */
    list: (boardId) => request(`/boards/${encodeURIComponent(boardId)}/cards`),
    create: (boardId, listId, values) =>
      request(`/boards/${boardId}/lists/${listId}/cards`, { method: 'POST', body: values }),
    /** Edits a card; pass list_id and/or position to move it. */
    update: (boardId, listId, id, changes) =>
      request(`/boards/${boardId}/lists/${listId}/cards/${id}`, { method: 'PATCH', body: changes }),
    remove: (boardId, listId, id) =>
      request(`/boards/${boardId}/lists/${listId}/cards/${id}`, { method: 'DELETE' }),
  },
  assignees: {
    add: (boardId, listId, cardId, userId) =>
      request(`${cardPath(boardId, listId, cardId)}/assignees`, {
        method: 'POST',
        body: { user_id: userId },
      }),
    remove: (boardId, listId, cardId, userId) =>
      request(`${cardPath(boardId, listId, cardId)}/assignees/${userId}`, { method: 'DELETE' }),
  },
  comments: {
    list: (boardId, listId, cardId) => request(`${cardPath(boardId, listId, cardId)}/comments`),
    create: (boardId, listId, cardId, body) =>
      request(`${cardPath(boardId, listId, cardId)}/comments`, { method: 'POST', body: { body } }),
  },
  members: {
    list: (boardId) => request(`/boards/${encodeURIComponent(boardId)}/members`),
    setRole: (boardId, userId, role) =>
      request(`/boards/${boardId}/members/${userId}`, { method: 'PATCH', body: { role } }),
    remove: (boardId, userId) =>
      request(`/boards/${boardId}/members/${userId}`, { method: 'DELETE' }),
    invites: (boardId) => request(`/boards/${boardId}/invites`),
    invite: (boardId, values) =>
      request(`/boards/${boardId}/invites`, { method: 'POST', body: values }),
    cancelInvite: (boardId, id) =>
      request(`/boards/${boardId}/invites/${id}`, { method: 'DELETE' }),
  },
  /** Invites addressed to the current user. */
  invites: {
    list: () => request('/invites'),
    accept: (id) => request(`/invites/${id}/accept`, { method: 'POST', body: {} }),
    decline: (id) => request(`/invites/${id}/decline`, { method: 'POST', body: {} }),
  },
  notifications: {
    list: () => request('/notifications'),
    unreadCount: () => request('/notifications/unread-count'),
    markRead: (id) => request(`/notifications/${id}/read`, { method: 'POST', body: {} }),
    markAllRead: () => request('/notifications/read-all', { method: 'POST', body: {} }),
  },
  checklist: {
    list: (boardId, listId, cardId) => request(checklistPath(boardId, listId, cardId)),
    create: (boardId, listId, cardId, values) =>
      request(checklistPath(boardId, listId, cardId), { method: 'POST', body: values }),
    update: (boardId, listId, cardId, id, changes) =>
      request(`${checklistPath(boardId, listId, cardId)}/${id}`, { method: 'PATCH', body: changes }),
    remove: (boardId, listId, cardId, id) =>
      request(`${checklistPath(boardId, listId, cardId)}/${id}`, { method: 'DELETE' }),
  },
};
