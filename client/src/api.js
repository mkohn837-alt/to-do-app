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

const checklistPath = (boardId, listId, cardId) =>
  `/boards/${boardId}/lists/${listId}/cards/${cardId}/checklist`;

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
