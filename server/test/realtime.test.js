import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.js';
import { createServer } from '../src/app.js';

const JWT_SECRET = 'test-secret';

let db;
let server;
let host;
let alice;
let bob;
let carol;
let dave;
const sockets = new Set();

before(async () => {
  db = openDb(':memory:');
  server = createServer({ db, jwtSecret: JWT_SECRET, rateLimitMax: 1000 });
  await new Promise((resolve) => {
    server.listen(0, resolve);
  });
  host = `localhost:${server.address().port}`;
  alice = await signup('alice@example.com');
  bob = await signup('bob@example.com');
  carol = await signup('carol@example.com');
  dave = await signup('dave@example.com');
});

after(() => {
  for (const ws of sockets) ws.terminate();
  server.close();
});

async function call(method, url, user, body) {
  const res = await fetch(`http://${host}/api${url}`, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(user && { Cookie: user.cookie }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, headers: res.headers };
}

/** A request that has to succeed; resolves to its body. */
async function ok(method, url, user, body) {
  const { status, data } = await call(method, url, user, body);
  assert.ok(status < 300, `${method} ${url}: ${status} ${JSON.stringify(data)}`);
  return data;
}

async function signup(email) {
  const { status, data, headers } = await call('POST', '/auth/signup', null, {
    email,
    password: 'password123',
  });
  assert.equal(status, 201);
  return { id: data.user.id, email, cookie: headers.get('set-cookie').split(';')[0] };
}

/** Alice's board with Bob as editor and Carol as viewer (Dave is no member), and one card. */
async function setup(title = 'Board') {
  const { board } = await ok('POST', '/boards', alice, { title });
  const addMember = db.prepare(
    'INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)',
  );
  addMember.run(board.id, bob.id, 'editor');
  addMember.run(board.id, carol.id, 'viewer');
  const boardUrl = `/boards/${board.id}`;
  const { list } = await ok('POST', `${boardUrl}/lists`, alice, { title: 'List' });
  const cardsUrl = `${boardUrl}/lists/${list.id}/cards`;
  const { card } = await ok('POST', cardsUrl, alice, { title: 'Card' });
  return { board, list, card, boardUrl, cardsUrl, cardUrl: `${cardsUrl}/${card.id}` };
}

/** Opens a WebSocket; resolves to its status code if the server refuses it. */
function open(headers, wsPath = '/api/ws') {
  const ws = new WebSocket(`ws://${host}${wsPath}`, { headers });
  const received = [];
  const waiting = [];
  ws.on('message', (data) => {
    const event = JSON.parse(data);
    if (waiting.length) waiting.shift()(event);
    else received.push(event);
  });
  const client = {
    send: (message) => ws.send(typeof message === 'string' ? message : JSON.stringify(message)),
    /** The next message, in the order they were sent. */
    next: () =>
      received.length
        ? Promise.resolve(received.shift())
        : new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('No message arrived.')), 2000);
            waiting.push((event) => {
              clearTimeout(timer);
              resolve(event);
            });
          }),
    /**
     * Asserts that nothing else was sent. The server answers messages in order, so anything it
     * sent earlier would arrive before the answer to this one.
     */
    async assertQuiet() {
      client.send({ type: 'nonsense' });
      assert.equal((await client.next()).status, 400);
    },
    async subscribe(boardId) {
      client.send({ type: 'subscribe', board_id: boardId });
      return client.next();
    },
  };
  return new Promise((resolve, reject) => {
    ws.on('open', () => {
      sockets.add(ws);
      resolve(client);
    });
    ws.on('unexpected-response', (req, res) => {
      resolve(res.statusCode);
      req.destroy();
    });
    ws.on('error', reject);
  });
}

const connect = (user) => open({ Cookie: user.cookie });

async function watch(user, boardId) {
  const client = await connect(user);
  assert.deepEqual(await client.subscribe(boardId), { type: 'subscribed', board_id: boardId });
  return client;
}

test('a WebSocket needs a valid session, the right path and the same origin', async () => {
  assert.equal(await open({}), 401);
  assert.equal(await open({ Cookie: 'token=nonsense' }), 401);
  const forged = jwt.sign({ sub: String(alice.id) }, 'other-secret');
  assert.equal(await open({ Cookie: `token=${forged}` }), 401);
  const expired = jwt.sign({ sub: String(alice.id) }, JWT_SECRET, { expiresIn: -1 });
  assert.equal(await open({ Cookie: `token=${expired}` }), 401);
  const noUser = jwt.sign({ sub: '999999' }, JWT_SECRET, { expiresIn: 60 });
  assert.equal(await open({ Cookie: `token=${noUser}` }), 401);

  assert.equal(await open({ Cookie: alice.cookie }, '/api/other'), 404);
  assert.equal(await open({ Cookie: alice.cookie, Origin: 'https://evil.example' }), 403);
  assert.equal(await open({ Cookie: alice.cookie, Origin: 'null' }), 403);

  assert.equal(typeof (await connect(alice)), 'object');
  const sameOrigin = await open({ Cookie: alice.cookie, Origin: `http://${host}` });
  assert.equal(typeof sameOrigin, 'object');
});

test('only members can subscribe, and others get no events', async () => {
  const { board, cardsUrl } = await setup();
  for (const member of [alice, bob, carol]) await watch(member, board.id);

  const client = await connect(dave);
  const refused = await client.subscribe(board.id);
  assert.deepEqual(refused, {
    type: 'error',
    status: 404,
    error: 'Board not found.',
    board_id: board.id,
  });
  // The same answer as for a board that doesn't exist.
  assert.deepEqual(await client.subscribe(999999), { ...refused, board_id: 999999 });

  await ok('POST', cardsUrl, alice, { title: 'Secret' });
  await client.assertQuiet();
});

test('invalid messages are answered with an error and do not end the connection', async () => {
  const { board } = await setup();
  const client = await connect(alice);
  const invalid = [
    'not json',
    'null',
    '[]',
    { type: 'subscribe' },
    { type: 'subscribe', board_id: String(board.id) },
    { type: 'subscribe', board_id: 1.5 },
    { type: 'other', board_id: board.id },
  ];
  for (const message of invalid) {
    client.send(message);
    assert.equal((await client.next()).status, 400, JSON.stringify(message));
  }
  assert.equal((await client.subscribe(board.id)).type, 'subscribed');
});

test('every kind of change reaches everyone viewing the board', async () => {
  const { board, list, card, boardUrl, cardsUrl, cardUrl } = await setup();
  // Someone who isn't notified of anything here, so only board events arrive.
  const clients = [await watch(carol, board.id), await watch(carol, board.id)];
  const elsewhere = await watch(carol, (await setup('Other')).board.id);

  const expectEvent = async (type, ids = {}, actor = alice) => {
    for (const client of clients) {
      assert.deepEqual(await client.next(), {
        type,
        board_id: board.id,
        actor_id: actor.id,
        ...ids,
      });
    }
  };
  const onCard = { list_id: list.id, card_id: card.id };

  await ok('PATCH', boardUrl, alice, { title: 'Renamed' });
  await expectEvent('board.updated');

  const { list: second } = await ok('POST', `${boardUrl}/lists`, bob, { title: 'Second' });
  await expectEvent('list.created', { list_id: second.id }, bob);
  await ok('PATCH', `${boardUrl}/lists/${second.id}`, alice, { position: 0 });
  await expectEvent('list.updated', { list_id: second.id });
  await ok('DELETE', `${boardUrl}/lists/${second.id}`, alice);
  await expectEvent('list.deleted', { list_id: second.id });

  const { card: extra } = await ok('POST', cardsUrl, alice, { title: 'Extra' });
  await expectEvent('card.created', { list_id: list.id, card_id: extra.id });
  await ok('PATCH', `${cardsUrl}/${extra.id}`, alice, { position: 0 });
  await expectEvent('card.updated', { list_id: list.id, card_id: extra.id });
  await ok('DELETE', `${cardsUrl}/${extra.id}`, alice);
  await expectEvent('card.deleted', { list_id: list.id, card_id: extra.id });

  const { item } = await ok('POST', `${cardUrl}/checklist`, alice, { text: 'Item' });
  await expectEvent('checklist.created', onCard);
  await ok('PATCH', `${cardUrl}/checklist/${item.id}`, alice, { completed: true });
  await expectEvent('checklist.updated', onCard);
  await ok('DELETE', `${cardUrl}/checklist/${item.id}`, alice);
  await expectEvent('checklist.deleted', onCard);

  await ok('POST', `${cardUrl}/assignees`, alice, { user_id: bob.id });
  await expectEvent('assignee.added', onCard);
  await ok('POST', `${cardUrl}/assignees`, alice, { user_id: bob.id }); // no change, no event
  await ok('DELETE', `${cardUrl}/assignees/${bob.id}`, alice);
  await expectEvent('assignee.removed', onCard);

  await ok('POST', `${cardUrl}/comments`, bob, { body: 'Hello' });
  await expectEvent('comment.created', onCard, bob);

  const { invite } = await ok('POST', `${boardUrl}/invites`, alice, {
    email: dave.email,
    role: 'viewer',
  });
  await ok('POST', `/invites/${invite.id}/accept`, dave, {});
  await expectEvent('member.added', { user_id: dave.id }, dave);
  await ok('PATCH', `${boardUrl}/members/${dave.id}`, alice, { role: 'editor' });
  await expectEvent('member.updated', { user_id: dave.id });
  await ok('DELETE', `${boardUrl}/members/${dave.id}`, alice);
  await expectEvent('member.removed', { user_id: dave.id });

  // Requests that fail change nothing, so they announce nothing.
  assert.equal((await call('POST', cardsUrl, alice, { title: '' })).status, 400);
  assert.equal((await call('POST', cardsUrl, carol, { title: 'No' })).status, 403);

  await ok('DELETE', boardUrl, alice);
  await expectEvent('board.deleted');
  for (const client of [...clients, elsewhere]) await client.assertQuiet();
});

test('events stop after unsubscribing or being removed from the board', async () => {
  const { board, boardUrl, cardsUrl } = await setup();
  const left = await watch(carol, board.id);
  left.send({ type: 'unsubscribe', board_id: board.id });
  await left.assertQuiet();

  const removed = await watch(bob, board.id);
  const owner = await watch(alice, board.id);
  await ok('DELETE', `${boardUrl}/members/${bob.id}`, alice);
  const last = await removed.next();
  assert.equal(last.type, 'member.removed');
  assert.equal(last.user_id, bob.id);
  assert.equal((await owner.next()).type, 'member.removed');

  await ok('POST', cardsUrl, alice, { title: 'After' });
  assert.equal((await owner.next()).type, 'card.created');
  await removed.assertQuiet();
  await left.assertQuiet();
  assert.equal((await removed.subscribe(board.id)).status, 404);
});

const inbox = (user) => ok('GET', '/notifications', user);
const unreadCount = async (user) =>
  (await ok('GET', '/notifications/unread-count', user)).unread_count;

test('invites, role changes, assignments and comments notify the people concerned', async () => {
  const [owner, invitee, other] = [
    await signup('n-owner@example.com'),
    await signup('n-invitee@example.com'),
    await signup('n-other@example.com'),
  ];
  const { board } = await ok('POST', '/boards', owner, { title: 'Plans' });
  const boardUrl = `/boards/${board.id}`;
  // Notifications arrive without subscribing to anything.
  const live = await connect(invitee);
  const expectNew = async (user, client, count, expected) => {
    const { notifications, unread_count: unread } = await inbox(user);
    const [newest] = notifications;
    for (const [key, value] of Object.entries(expected)) assert.equal(newest[key], value, key);
    assert.equal(newest.actor_id, expected.actor_id ?? owner.id);
    assert.equal(newest.board_id, board.id);
    assert.equal(newest.read_at, null);
    assert.equal(unread, count);
    assert.equal(await unreadCount(user), count);
    if (client) {
      assert.deepEqual(await client.next(), {
        type: 'notification.created',
        notification: newest,
        unread_count: count,
      });
    }
  };

  const invite = async (user, role) => {
    const body = { email: user.email, role };
    return (await ok('POST', `${boardUrl}/invites`, owner, body)).invite;
  };
  const first = await invite(invitee, 'viewer');
  await expectNew(invitee, live, 1, {
    type: 'invite',
    card_id: null,
    message: 'n-owner@example.com invited you to “Plans” as viewer.',
  });
  await ok('POST', `/invites/${first.id}/accept`, invitee, {});
  await ok('POST', `/invites/${(await invite(other, 'editor')).id}/accept`, other, {});

  await ok('PATCH', `${boardUrl}/members/${invitee.id}`, owner, { role: 'viewer' }); // no change
  await ok('PATCH', `${boardUrl}/members/${invitee.id}`, owner, { role: 'editor' });
  await expectNew(invitee, live, 2, {
    type: 'role',
    message: 'n-owner@example.com changed your role on “Plans” to editor.',
  });

  const { list } = await ok('POST', `${boardUrl}/lists`, owner, { title: 'List' });
  const cardsUrl = `${boardUrl}/lists/${list.id}/cards`;
  const { card } = await ok('POST', cardsUrl, owner, { title: 'Venue' });
  const cardUrl = `${cardsUrl}/${card.id}`;
  await ok('POST', `${cardUrl}/assignees`, owner, { user_id: invitee.id });
  await ok('POST', `${cardUrl}/assignees`, owner, { user_id: invitee.id }); // already assigned
  await expectNew(invitee, live, 3, {
    type: 'assignment',
    card_id: card.id,
    message: 'n-owner@example.com assigned you to “Venue” on “Plans”.',
  });

  // The assignee and the board's owner hear about a comment; its author and others don't.
  const before = await unreadCount(other);
  await ok('POST', `${cardUrl}/comments`, owner, { body: 'x'.repeat(150) });
  await expectNew(invitee, live, 4, {
    type: 'comment',
    card_id: card.id,
    message: `n-owner@example.com commented on “Venue”: ${'x'.repeat(100)}…`,
  });
  assert.equal(await unreadCount(owner), 0);
  assert.equal(await unreadCount(other), before);
  await ok('POST', `${cardUrl}/comments`, invitee, { body: 'Yes' });
  await expectNew(owner, null, 1, { type: 'comment', actor_id: invitee.id });

  // Nobody is notified of what they did themselves.
  await ok('POST', `${cardUrl}/assignees`, owner, { user_id: owner.id });
  assert.equal(await unreadCount(owner), 1);
  await ok('POST', `${cardUrl}/comments`, owner, { body: 'Mine' });
  assert.equal(await unreadCount(owner), 1);
  assert.equal((await live.next()).notification.type, 'comment');
  await live.assertQuiet();
});

test('marking read is accurate, and updates every open page of that user', async () => {
  const { cardUrl } = await setup();
  const user = await signup('reader@example.com');
  const otherUser = await signup('bystander@example.com');
  const boardId = Number(cardUrl.split('/')[2]);
  const add = db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'editor')");
  for (const { id } of [user, otherUser]) {
    add.run(boardId, id);
    await ok('POST', `${cardUrl}/assignees`, alice, { user_id: id });
  }
  for (const body of ['One', 'Two', 'Three']) {
    await ok('POST', `${cardUrl}/comments`, alice, { body });
  }
  const { notifications } = await inbox(user);
  assert.equal(notifications.length, 4);
  assert.ok(notifications[0].message.endsWith('Three'), 'newest first');

  const pages = [await connect(user), await connect(user)];
  const bystander = await connect(otherUser);
  const expectUpdated = async (count) => {
    for (const page of pages) {
      assert.deepEqual(await page.next(), { type: 'notifications.updated', unread_count: count });
    }
  };

  const readUrl = `/notifications/${notifications[1].id}/read`;
  const read = await ok('POST', readUrl, user, {});
  assert.equal(read.unread_count, 3);
  assert.equal(read.notification.id, notifications[1].id);
  assert.ok(read.notification.read_at);
  await expectUpdated(3);
  assert.deepEqual(await ok('POST', readUrl, user, {}), read); // again changes nothing
  assert.deepEqual(
    (await inbox(user)).notifications.map((n) => n.read_at !== null),
    [false, true, false, false],
  );

  assert.deepEqual(await ok('POST', '/notifications/read-all', user, {}), { unread_count: 0 });
  await expectUpdated(0);
  const after = await inbox(user);
  assert.ok(after.notifications.every((n) => n.read_at));
  assert.equal(after.notifications[1].read_at, read.notification.read_at);
  assert.equal(await unreadCount(user), 0);

  assert.equal(await unreadCount(otherUser), 4);
  await bystander.assertQuiet();
  for (const page of pages) await page.assertQuiet();
});

test("another user's notifications look missing, and all routes need a session", async () => {
  const { cardUrl } = await setup();
  await ok('POST', `${cardUrl}/assignees`, alice, { user_id: bob.id });
  const { notifications, unread_count: count } = await inbox(bob);
  const { id } = notifications[0];

  for (const url of [`/notifications/${id}/read`, '/notifications/999999/read', '/notifications/x/read']) {
    const { status, data } = await call('POST', url, dave, {});
    assert.equal(status, 404, url);
    assert.deepEqual(data, { error: 'Notification not found.' });
  }
  await ok('POST', '/notifications/read-all', dave, {});
  assert.ok(!(await inbox(dave)).notifications.some((n) => n.id === id));
  assert.deepEqual(await inbox(bob), { notifications, unread_count: count });

  for (const [method, url] of [
    ['GET', '/notifications'],
    ['GET', '/notifications/unread-count'],
    ['POST', '/notifications/read-all'],
    ['POST', `/notifications/${id}/read`],
  ]) {
    assert.equal((await call(method, url, null, method === 'POST' ? {} : undefined)).status, 401, url);
  }
});

test('notifications outlive their card, but not their board', async () => {
  const { boardUrl, cardUrl } = await setup();
  await ok('POST', `${cardUrl}/assignees`, alice, { user_id: carol.id });
  const live = await connect(carol);
  const count = await unreadCount(carol);
  const [{ id }] = (await inbox(carol)).notifications;

  await ok('DELETE', cardUrl, alice);
  const [kept] = (await inbox(carol)).notifications;
  assert.equal(kept.id, id);
  assert.equal(kept.card_id, null);

  await ok('DELETE', boardUrl, alice);
  assert.ok(!(await inbox(carol)).notifications.some((n) => n.id === id));
  assert.deepEqual(await live.next(), { type: 'notifications.updated', unread_count: count - 1 });
});

test('an existing database gains the notifications table and keeps its data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notifications-'));
  const file = path.join(dir, 'old.db');
  try {
    const old = openDb(file);
    old.exec("INSERT INTO users (id, email, password_hash) VALUES (1, 'a@example.com', 'x')");
    old.exec("INSERT INTO boards (id, owner_id, title) VALUES (5, 1, 'Kept')");
    old.exec('DROP TABLE notifications');
    old.close();

    let upgraded = openDb(file);
    upgraded.exec(
      "INSERT INTO notifications (recipient_id, board_id, type, message) VALUES (1, 5, 'role', 'Hi')",
    );
    upgraded.close();
    upgraded = openDb(file); // opening again keeps what was saved
    const count = (table) => upgraded.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
    const counts = [count('boards'), count('notifications')];
    upgraded.close();
    assert.deepEqual(counts, [1, 1]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
