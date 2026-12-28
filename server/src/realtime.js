import cookieParser from 'cookie-parser';
import { WebSocketServer } from 'ws';
import { createFindBoard } from './access.js';
import { COOKIE_NAME } from './auth.js';

export const WS_PATH = '/api/ws';
const HEARTBEAT_MS = 30_000;

/**
 * Live updates. Each client holds one WebSocket, on which it receives its own user's
 * notifications and the events of the boards it subscribes to:
 *   client: { type: 'subscribe' | 'unsubscribe', board_id }
 *   server: { type: 'subscribed', board_id } or { type: 'error', status, error, board_id }
 * Board events carry ids rather than content ({ type: 'card.updated', board_id, card_id, ... });
 * clients re-read what changed over REST, which stays the only place that decides who sees what.
 */
export function createRealtime({ db }) {
  const findBoard = createFindBoard(db);
  const clients = new Set(); // { ws, userId, expiresAt, boards, alive }

  const send = (client, event) => {
    if (client.ws.readyState === client.ws.OPEN) client.ws.send(JSON.stringify(event));
  };

  /** Sends an event to everyone viewing a board. */
  function broadcast(boardId, event) {
    for (const client of clients) {
      if (client.boards.has(boardId)) send(client, { ...event, board_id: boardId });
    }
  }

  /** Sends an event to every connection a user has open. */
  function sendToUser(userId, event) {
    for (const client of clients) if (client.userId === userId) send(client, event);
  }

  /** Stops a board's events for one user, or for everyone if no user is given. */
  function dropSubscriptions(boardId, userId) {
    for (const client of clients) {
      if (userId === undefined || client.userId === userId) client.boards.delete(boardId);
    }
  }

  function onMessage(client, data) {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      message = null;
    }
    const { type, board_id: boardId } = message ?? {};
    const validType = type === 'subscribe' || type === 'unsubscribe';
    if (!validType || !Number.isSafeInteger(boardId)) {
      return send(client, { type: 'error', status: 400, error: 'Invalid message.' });
    }
    if (type === 'unsubscribe') return client.boards.delete(boardId);
    // As in the REST API, a board the user isn't a member of looks like a missing one.
    if (!findBoard(boardId, client.userId)) {
      return send(client, {
        type: 'error',
        status: 404,
        error: 'Board not found.',
        board_id: boardId,
      });
    }
    client.boards.add(boardId);
    send(client, { type: 'subscribed', board_id: boardId });
  }

  function onConnection(ws, { user, expiresAt }) {
    const client = { ws, userId: user.id, expiresAt, boards: new Set(), alive: true };
    clients.add(client);
    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('message', (data) => {
      try {
        onMessage(client, data);
      } catch (err) {
        console.error(err);
        ws.close(1011);
      }
    });
    ws.on('close', () => clients.delete(client));
    ws.on('error', () => ws.terminate()); // e.g. an oversized or malformed frame
  }

  function heartbeat() {
    for (const client of clients) {
      if (!client.alive) {
        client.ws.terminate();
      } else if (client.expiresAt <= Date.now()) {
        client.ws.close(4401, 'Session expired');
      } else {
        client.alive = false;
        client.ws.ping();
        // Browsers don't expose pings, so this lets the page notice a dead connection too.
        send(client, { type: 'heartbeat' });
      }
    }
  }

  /** Accepts WebSockets on an HTTP server, for requests that `authenticate` recognizes. */
  function attach(server, authenticate) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    const parseCookies = cookieParser();

    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy());
      if (req.url.split('?')[0] !== WS_PATH) return refuse(socket, '404 Not Found');
      if (!isSameOrigin(req)) return refuse(socket, '403 Forbidden');
      parseCookies(req, null, () => {
        const session = authenticate(req.cookies[COOKIE_NAME]);
        if (!session) return refuse(socket, '401 Unauthorized');
        wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, session));
      });
    });

    const timer = setInterval(heartbeat, HEARTBEAT_MS);
    timer.unref();
    server.on('close', () => clearInterval(timer));
  }

  return { attach, broadcast, sendToUser, dropSubscriptions };
}

function refuse(socket, status) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/**
 * CORS doesn't apply to WebSockets, so other sites' pages have to be turned away here. Clients
 * that aren't browsers send no Origin. A reverse proxy must pass the original Host through.
 */
function isSameOrigin({ headers }) {
  if (!headers.origin) return true;
  try {
    return new URL(headers.origin).host === headers.host;
  } catch {
    return false;
  }
}
