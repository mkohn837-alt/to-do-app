import { useEffect, useRef } from 'react';
import { api } from './api.js';

const MIN_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;
const SILENCE_MS = 75_000; // the server sends something at least every 30 seconds

/**
 * The page's single WebSocket. It reconnects by itself, waiting longer after each failure, and
 * then subscribes again to every board in use. Listeners get the server's events, plus
 * { type: 'connected' } whenever a connection opens. Events sent while disconnected are lost, so
 * on 'connected' (or 'subscribed', for a board) listeners should reload what they show.
 */
const listeners = new Set();
const boards = new Map(); // board id -> how many components are using it
let running = false;
let socket = null;
let retryTimer = null;
let silenceTimer = null;
let failures = 0;

const emit = (event) => [...listeners].forEach((listener) => listener(event));

function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function connect() {
  clearTimeout(retryTimer);
  const { protocol, host } = window.location;
  const ws = new WebSocket(`${protocol === 'https:' ? 'wss' : 'ws'}://${host}/api/ws`);
  let opened = false;
  socket = ws;
  watchSilence();

  ws.onopen = () => {
    opened = true;
    failures = 0;
    for (const id of boards.keys()) send({ type: 'subscribe', board_id: id });
    emit({ type: 'connected' });
  };
  ws.onmessage = ({ data }) => {
    watchSilence();
    emit(JSON.parse(data));
  };
  ws.onclose = () => {
    disconnect();
    // Browsers don't say why a connection was refused. If the session has ended, this request
    // gets a 401, which logs the user out here and stops the retries.
    if (!opened) api.notifications.unreadCount().catch(() => {});
    scheduleRetry();
  };
}

/** Drops the socket without waiting for it, as a dead connection may take minutes to close. */
function disconnect() {
  clearTimeout(silenceTimer);
  if (!socket) return;
  socket.onopen = socket.onmessage = socket.onclose = null;
  socket.close();
  socket = null;
}

function scheduleRetry() {
  const delay = Math.min(MAX_RETRY_MS, MIN_RETRY_MS * 2 ** failures);
  failures += 1;
  // Spread out, so that clients don't all come back at once after a server restart.
  retryTimer = setTimeout(connect, delay * (0.5 + Math.random() / 2));
}

function watchSilence() {
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => {
    disconnect();
    scheduleRetry();
  }, SILENCE_MS);
}

function retryNow() {
  if (!socket) connect();
}

/** Keeps a connection open until the returned function is called. */
export function startRealtime() {
  running = true;
  failures = 0;
  connect();
  window.addEventListener('online', retryNow);
  return () => {
    running = false;
    window.removeEventListener('online', retryNow);
    clearTimeout(retryTimer);
    disconnect();
  };
}

function joinBoard(id) {
  const users = boards.get(id) ?? 0;
  boards.set(id, users + 1);
  if (running && !users) send({ type: 'subscribe', board_id: id });
  return () => {
    const left = boards.get(id) - 1;
    if (left) return boards.set(id, left);
    boards.delete(id);
    send({ type: 'unsubscribe', board_id: id });
  };
}

/** Calls the latest `handler` with every event. */
export function useRealtime(handler) {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const listener = (event) => latest.current(event);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);
}

/** Subscribes to boards, and calls the latest `handler` with their events only. */
export function useBoardEvents(boardIds, handler) {
  const key = boardIds.join();
  useRealtime((event) => {
    if (boardIds.includes(event.board_id)) handler(event);
  });
  useEffect(() => {
    const leave = boardIds.map(joinBoard);
    return () => leave.forEach((fn) => fn());
  }, [key]);
}
