import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let db;
let server;
let base;
let alice;
let bob;
let carol;
let dave;

before(async () => {
  db = openDb(':memory:');
  const app = createApp({ db, jwtSecret: 'test-secret', rateLimitMax: 1000 });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://localhost:${server.address().port}/api`;
  alice = await signup('alice@example.com');
  bob = await signup('bob@example.com');
  carol = await signup('carol@example.com');
  dave = await signup('dave@example.com');
});

after(() => server.close());

function call(method, path, { cookie, body } = {}) {
  return fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(cookie && { Cookie: cookie }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function signup(email) {
  const res = await call('POST', '/auth/signup', { body: { email, password: 'password123' } });
  assert.equal(res.status, 201);
  const { user } = await res.json();
  return { id: user.id, cookie: res.headers.get('set-cookie').split(';')[0] };
}

async function createBoard(user, title = 'Board') {
  const res = await call('POST', '/boards', { cookie: user.cookie, body: { title } });
  assert.equal(res.status, 201);
  return (await res.json()).board;
}

async function createList(user, boardId, title) {
  const res = await call('POST', `/boards/${boardId}/lists`, {
    cookie: user.cookie,
    body: { title },
  });
  assert.equal(res.status, 201);
  return (await res.json()).list;
}

async function createCard(user, list, body) {
  const res = await call('POST', cardsPath(list), { cookie: user.cookie, body });
  assert.equal(res.status, 201);
  return (await res.json()).card;
}

/** A board with one list per key, holding a card for each title: { todo: ['A', 'B'] }. */
async function setup(user, layout) {
  const board = await createBoard(user);
  const lists = {};
  const cards = {};
  for (const [name, titles] of Object.entries(layout)) {
    lists[name] = await createList(user, board.id, name);
    for (const title of titles) cards[title] = await createCard(user, lists[name], { title });
  }
  return { board, lists, cards };
}

const cardsPath = (list) => `/boards/${list.board_id}/lists/${list.id}/cards`;
const cardPath = (card) => `/boards/${card.board_id}/lists/${card.list_id}/cards/${card.id}`;

async function getCards(user, list) {
  const res = await call('GET', cardsPath(list), { cookie: user.cookie });
  assert.equal(res.status, 200);
  return (await res.json()).cards;
}

const EMAILS = () => new Map([
  [alice, 'alice@example.com'],
  [bob, 'bob@example.com'],
  [carol, 'carol@example.com'],
  [dave, 'dave@example.com'],
]);

async function status(method, url, user, body) {
  return (await call(method, url, { cookie: user?.cookie, body })).status;
}

async function get(user, url) {
  const res = await call('GET', url, { cookie: user.cookie });
  assert.equal(res.status, 200, url);
  return res.json();
}

async function invite(owner, board, email, role = 'editor') {
  const res = await call('POST', `/boards/${board.id}/invites`, {
    cookie: owner.cookie,
    body: { email, role },
  });
  assert.equal(res.status, 201);
  return (await res.json()).invite;
}

async function join(owner, board, user, role) {
  const { id } = await invite(owner, board, EMAILS().get(user), role);
  assert.equal(await status('POST', `/invites/${id}/accept`, user, {}), 200);
}

/** Alice's board with Bob as editor and Carol as viewer. Dave is an outsider. */
async function shared(layout = { todo: ['A'], done: [] }) {
  const fixture = await setup(alice, layout);
  await join(alice, fixture.board, bob, 'editor');
  await join(alice, fixture.board, carol, 'viewer');
  return fixture;
}

const getMembers = async (user, board) =>
  (await get(user, `/boards/${board.id}/members`)).members;
const roles = async (user, board) =>
  (await getMembers(user, board)).map((m) => `${m.email.split('@')[0]}:${m.role}`);

/** Everything on the board as its owner sees it, to prove that rejected requests did nothing. */
async function snapshot({ board, lists, cards }) {
  const url = `/boards/${board.id}`;
  return {
    board: await get(alice, url),
    lists: await get(alice, `${url}/lists`),
    cards: await get(alice, `${url}/cards`),
    members: await get(alice, `${url}/members`),
    invites: await get(alice, `${url}/invites`),
    comments: await get(alice, `${cardsPath(lists.todo)}/${cards.A.id}/comments`),
    checklist: await get(alice, `${cardsPath(lists.todo)}/${cards.A.id}/checklist`),
  };
}

/** Every route that changes lists or anything below them. */
const contentWrites = ({ board, lists, cards }, item) => [
  ['POST', `/boards/${board.id}/lists`, { title: 'New' }],
  ['PATCH', `/boards/${board.id}/lists/${lists.todo.id}`, { title: 'Renamed' }],
  ['POST', cardsPath(lists.todo), { title: 'New' }],
  ['PATCH', cardPath(cards.A), { title: 'Edited', labels: ['red'] }],
  ['POST', `${cardPath(cards.A)}/checklist`, { text: 'New' }],
  ['PATCH', `${cardPath(cards.A)}/checklist/${item.id}`, { completed: true }],
  ['DELETE', `${cardPath(cards.A)}/checklist/${item.id}`],
  ['POST', `${cardPath(cards.A)}/comments`, { body: 'Hi' }],
  ['POST', `${cardPath(cards.A)}/assignees`, { user_id: carol.id }],
  ['DELETE', `${cardPath(cards.A)}/assignees/${bob.id}`],
  ['PATCH', cardPath(cards.A), { position: 0 }],
  ['DELETE', cardPath(cards.A)],
  ['DELETE', `/boards/${board.id}/lists/${lists.done.id}`],
];

/** Every route reserved for the owner. */
const ownerWrites = ({ board }, pending) => [
  ['PATCH', `/boards/${board.id}`, { title: 'Renamed' }],
  ['POST', `/boards/${board.id}/invites`, { email: 'erin@example.com', role: 'viewer' }],
  ['DELETE', `/boards/${board.id}/invites/${pending.id}`],
  ['PATCH', `/boards/${board.id}/members/${carol.id}`, { role: 'editor' }],
  ['DELETE', `/boards/${board.id}/members/${carol.id}`],
  ['DELETE', `/boards/${board.id}`],
];

const reads = ({ board, lists, cards }) => [
  `/boards/${board.id}`,
  `/boards/${board.id}/cards`,
  `/boards/${board.id}/members`,
  `/boards/${board.id}/lists`,
  cardsPath(lists.todo),
  `${cardPath(cards.A)}/checklist`,
  `${cardPath(cards.A)}/comments`,
];

async function populated() {
  const fixture = await shared();
  const url = cardPath(fixture.cards.A);
  const res = await call('POST', `${url}/checklist`, {
    cookie: alice.cookie,
    body: { text: 'Step' },
  });
  const { item } = await res.json();
  assert.equal(await status('POST', `${url}/assignees`, alice, { user_id: bob.id }), 200);
  assert.equal(await status('POST', `${url}/comments`, alice, { body: 'First' }), 201);
  const pending = await invite(alice, fixture.board, 'frank@example.com');
  return { fixture, item, pending };
}

test('every sharing route requires authentication', async () => {
  const { fixture, item, pending } = await populated();
  const before = await snapshot(fixture);
  const writes = [
    ...contentWrites(fixture, item),
    ...ownerWrites(fixture, pending),
    ['GET', '/invites'],
    ['GET', `/boards/${fixture.board.id}/invites`],
    ['POST', `/invites/${pending.id}/accept`, {}],
    ['POST', `/invites/${pending.id}/decline`, {}],
    ...reads(fixture).map((url) => ['GET', url]),
  ];
  for (const [method, url, body] of writes) {
    assert.equal(await status(method, url, null, body), 401, `${method} ${url}`);
  }
  assert.deepEqual(await snapshot(fixture), before);
});

test('viewers can read everything and change nothing', async () => {
  const { fixture, item, pending } = await populated();
  const before = await snapshot(fixture);
  for (const url of reads(fixture)) await get(carol, url);
  assert.equal((await get(carol, `/boards/${fixture.board.id}`)).board.role, 'viewer');
  assert.equal(await status('GET', `/boards/${fixture.board.id}/invites`, carol), 403);
  for (const [method, url, body] of [
    ...contentWrites(fixture, item),
    ...ownerWrites(fixture, pending),
  ]) {
    assert.equal(await status(method, url, carol, body), 403, `${method} ${url}`);
  }
  assert.deepEqual(await snapshot(fixture), before);
});

test('editors can change content but not the board or its members', async () => {
  const { fixture, item, pending } = await populated();
  const before = await snapshot(fixture);
  for (const url of reads(fixture)) await get(bob, url);
  assert.equal(await status('GET', `/boards/${fixture.board.id}/invites`, bob), 403);
  for (const [method, url, body] of ownerWrites(fixture, pending)) {
    assert.equal(await status(method, url, bob, body), 403, `${method} ${url}`);
  }
  assert.deepEqual(await snapshot(fixture), before);

  for (const [method, url, body] of contentWrites(fixture, item)) {
    const code = await status(method, url, bob, body);
    assert.ok(code >= 200 && code < 300, `${method} ${url}: ${code}`);
  }
});

test('owners can do everything, including deleting the board', async () => {
  const { fixture, item, pending } = await populated();
  assert.deepEqual(await roles(alice, fixture.board), ['alice:owner', 'bob:editor', 'carol:viewer']);
  for (const [method, url, body] of [
    ...contentWrites(fixture, item),
    ...ownerWrites(fixture, pending),
  ]) {
    const code = await status(method, url, alice, body);
    assert.ok(code >= 200 && code < 300, `${method} ${url}: ${code}`);
  }
  assert.equal(await status('GET', `/boards/${fixture.board.id}`, bob), 404);
  for (const table of ['board_members', 'board_invites']) {
    const left = db.prepare(`SELECT COUNT(*) FROM ${table} WHERE board_id = ?`).pluck();
    assert.equal(left.get(fixture.board.id), 0, table);
  }
});

test('outsiders get 404 for everything on the board', async () => {
  const { fixture, item, pending } = await populated();
  const before = await snapshot(fixture);
  for (const [method, url, body] of [
    ...contentWrites(fixture, item),
    ...ownerWrites(fixture, pending),
    ['GET', `/boards/${fixture.board.id}/invites`],
    ...reads(fixture).map((url) => ['GET', url]),
  ]) {
    assert.equal(await status(method, url, dave, body), 404, `${method} ${url}`);
  }
  assert.ok(!(await get(dave, '/boards')).boards.some((b) => b.id === fixture.board.id));
  assert.deepEqual(await snapshot(fixture), before);

  // Nor can Alice's card be reached through a board Dave does own.
  const daves = await setup(dave, { mine: ['Mine'] });
  const { A } = fixture.cards;
  for (const url of [
    `${cardsPath(daves.lists.mine)}/${A.id}/comments`,
    `/boards/${daves.board.id}/lists/${A.list_id}/cards/${A.id}/comments`,
  ]) {
    assert.equal(await status('GET', url, dave), 404);
    assert.equal(await status('POST', url, dave, { body: 'Hi' }), 404);
  }
});

test('accepting an invite gives access with the invited role', async () => {
  const { board } = await setup(alice, { todo: [] });
  const url = `/boards/${board.id}`;
  const { id, ...sent } = await invite(alice, board, '  Bob@Example.com ', 'viewer');
  assert.equal(sent.invited_email, 'bob@example.com');
  assert.equal(sent.status, 'pending');
  assert.equal(sent.invited_by, alice.id);

  // Invited isn't the same as being a member.
  assert.equal(await status('GET', url, bob), 404);
  const mine = (await get(bob, '/invites')).invites.find((i) => i.id === id);
  assert.equal(mine.board_title, board.title);
  assert.equal(mine.role, 'viewer');
  assert.equal(mine.invited_by_email, 'alice@example.com');

  // Only the invited person can see or answer it.
  for (const user of [alice, dave]) {
    assert.ok(!(await get(user, '/invites')).invites.some((i) => i.id === id));
    assert.equal(await status('POST', `/invites/${id}/accept`, user, {}), 404);
    assert.equal(await status('POST', `/invites/${id}/decline`, user, {}), 404);
  }

  const res = await call('POST', `/invites/${id}/accept`, { cookie: bob.cookie, body: {} });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).board, { ...board, role: 'viewer' });
  assert.deepEqual(await roles(bob, board), ['alice:owner', 'bob:viewer']);
  assert.ok((await get(bob, '/boards')).boards.some((b) => b.id === board.id));

  // It can only be answered once.
  assert.ok(!(await get(bob, '/invites')).invites.some((i) => i.id === id));
  assert.equal(await status('POST', `/invites/${id}/accept`, bob, {}), 404);
  assert.equal(await status('POST', `/invites/${id}/decline`, bob, {}), 404);
  assert.deepEqual((await get(alice, `${url}/invites`)).invites, []);
});

test('declining or cancelling an invite gives no access and allows a new one', async () => {
  const { board } = await setup(alice, { todo: [] });
  const url = `/boards/${board.id}`;
  const declined = await invite(alice, board, 'bob@example.com');
  assert.equal(await status('POST', `/invites/${declined.id}/decline`, bob, {}), 200);
  assert.equal(await status('POST', `/invites/${declined.id}/accept`, bob, {}), 404);
  assert.equal(await status('GET', url, bob), 404);

  const cancelled = await invite(alice, board, 'bob@example.com');
  assert.equal(await status('DELETE', `${url}/invites/${cancelled.id}`, alice), 204);
  assert.equal(await status('DELETE', `${url}/invites/${cancelled.id}`, alice), 404);
  assert.equal(await status('POST', `/invites/${cancelled.id}/accept`, bob, {}), 404);
  assert.equal(await status('GET', url, bob), 404);

  await join(alice, board, bob, 'editor');
  assert.deepEqual(await roles(alice, board), ['alice:owner', 'bob:editor']);
});

test('someone without an account can be invited and sees it after signing up', async () => {
  const { board } = await setup(alice, { todo: [] });
  const { id } = await invite(alice, board, 'newcomer@example.com', 'viewer');
  const newcomer = await signup('newcomer@example.com');
  assert.deepEqual((await get(newcomer, '/invites')).invites.map((i) => i.id), [id]);
  assert.equal(await status('POST', `/invites/${id}/accept`, newcomer, {}), 200);
  assert.equal((await get(newcomer, `/boards/${board.id}`)).board.role, 'viewer');
});

test('invalid invites and role changes are rejected and change nothing', async () => {
  const { fixture } = await populated();
  const { board } = fixture;
  const before = await snapshot(fixture);
  const invites = `/boards/${board.id}/invites`;
  const email = 'erin@example.com';
  for (const body of [
    {},
    { email },
    { email: 'nope', role: 'viewer' },
    { email: 42, role: 'viewer' },
    { email, role: 'owner' },
    { email, role: 'admin' },
    { email, role: ['editor'] },
    { email, role: 'viewer', board_id: 1 },
    { email, role: 'viewer', owner_id: bob.id },
  ]) {
    assert.equal(await status('POST', invites, alice, body), 400, JSON.stringify(body));
  }
  // Existing members, the owner included, and people already invited.
  for (const taken of ['alice@example.com', 'BOB@example.com', 'frank@example.com']) {
    assert.equal(await status('POST', invites, alice, { email: taken, role: 'viewer' }), 409);
  }
  const members = `/boards/${board.id}/members`;
  for (const body of [{}, { role: 'owner' }, { role: null }, { role: 'viewer', owner_id: bob.id }]) {
    assert.equal(await status('PATCH', `${members}/${bob.id}`, alice, body), 400);
  }
  assert.equal(await status('PATCH', `${members}/${alice.id}`, alice, { role: 'viewer' }), 400);
  assert.equal(await status('DELETE', `${members}/${alice.id}`, alice), 400);
  for (const id of [dave.id, 999999, 'abc']) {
    assert.equal(await status('PATCH', `${members}/${id}`, alice, { role: 'viewer' }), 404);
    assert.equal(await status('DELETE', `${members}/${id}`, alice), 404);
  }
  assert.deepEqual(await snapshot(fixture), before);
});

test('role changes and removal take effect immediately', async () => {
  const { board, lists, cards } = await shared();
  const other = await setup(alice, { todo: ['Other'] });
  await join(alice, other.board, bob, 'editor');
  const members = `/boards/${board.id}/members`;
  const rename = () => status('PATCH', cardPath(cards.A), bob, { title: 'By Bob' });
  assert.equal(await rename(), 200);

  assert.equal(await status('PATCH', `${members}/${bob.id}`, alice, { role: 'viewer' }), 200);
  assert.equal(await rename(), 403);
  assert.equal(await status('PATCH', `${members}/${bob.id}`, alice, { role: 'editor' }), 200);
  assert.equal(await rename(), 200);

  for (const card of [cards.A, other.cards.Other]) {
    const url = `${cardPath(card)}/assignees`;
    assert.equal(await status('POST', url, alice, { user_id: bob.id }), 200);
  }
  assert.equal(await status('POST', `${cardPath(cards.A)}/comments`, bob, { body: 'Bye' }), 201);
  assert.equal(await status('DELETE', `${members}/${bob.id}`, alice), 204);
  assert.equal(await rename(), 404);
  assert.equal(await status('GET', `/boards/${board.id}`, bob), 404);

  // Assignments go with the membership, on that board only; comments stay.
  assert.deepEqual((await getCards(alice, lists.todo))[0].assignees, []);
  assert.deepEqual((await getCards(alice, other.lists.todo))[0].assignees, [bob.id]);
  const { comments } = await get(alice, `${cardPath(cards.A)}/comments`);
  assert.equal(comments[0].author_email, 'bob@example.com');
});

test('board members can be assigned to and unassigned from cards', async () => {
  const { board, lists, cards } = await shared();
  assert.deepEqual(cards.A.assignees, []);
  const url = `${cardPath(cards.A)}/assignees`;
  const assign = async (user_id) => {
    const res = await call('POST', url, { cookie: bob.cookie, body: { user_id } });
    assert.equal(res.status, 200);
    return (await res.json()).assignees;
  };
  await assign(carol.id);
  assert.deepEqual(await assign(alice.id), [alice.id, carol.id]);
  assert.deepEqual(await assign(carol.id), [alice.id, carol.id]); // twice is harmless

  for (const body of [
    {},
    { user_id: String(bob.id) },
    { user_id: null },
    { user_id: dave.id }, // not a member
    { user_id: 999999 },
    { user_id: bob.id, board_id: board.id },
    { user_id: bob.id, owner_id: bob.id },
  ]) {
    assert.equal(await status('POST', url, alice, body), 400, JSON.stringify(body));
  }
  assert.equal(await status('DELETE', `${url}/${alice.id}`, bob), 204);
  for (const id of [alice.id, 999999, 'abc']) {
    assert.equal(await status('DELETE', `${url}/${id}`, bob), 404);
  }

  // Assignments survive edits and moves, and every view of the card agrees.
  const res = await call('PATCH', cardPath(cards.A), {
    cookie: bob.cookie,
    body: { title: 'A2', list_id: lists.done.id },
  });
  const { card } = await res.json();
  assert.deepEqual(card.assignees, [carol.id]);
  assert.deepEqual(await getCards(alice, lists.done), [card]);
  assert.deepEqual((await get(carol, `/boards/${board.id}/cards`)).cards, [card]);
});

test('comments are saved in order with their author', async () => {
  const { board, cards } = await shared({ todo: ['A', 'B'], done: [] });
  const url = `${cardPath(cards.A)}/comments`;
  const add = async (user, body) => {
    const res = await call('POST', url, { cookie: user.cookie, body: { body } });
    assert.equal(res.status, 201);
    return (await res.json()).comment;
  };
  const first = await add(alice, '  Line one\nline two  ');
  assert.equal(first.body, 'Line one\nline two');
  assert.equal(first.author_id, alice.id);
  assert.equal(first.author_email, 'alice@example.com');
  assert.equal(first.card_id, cards.A.id);
  assert.ok(first.created_at);
  const second = await add(bob, '€'.repeat(2000)); // the largest still fits in 10 KB
  assert.deepEqual((await get(carol, url)).comments, [first, second]);

  for (const body of [
    {},
    { body: '  ' },
    { body: 42 },
    { body: 'x'.repeat(2001) },
    { body: 'ok', author_id: bob.id },
    { body: 'ok', card_id: cards.B.id },
    { body: 'ok', board_id: board.id },
    { body: 'ok', owner_id: bob.id },
  ]) {
    assert.equal(await status('POST', url, alice, body), 400);
  }
  assert.equal(await status('POST', url, alice, { body: 'x'.repeat(11_000) }), 413);
  assert.deepEqual((await get(alice, url)).comments, [first, second]);
  assert.deepEqual((await get(alice, `${cardPath(cards.B)}/comments`)).comments, []);

  assert.equal(await status('POST', `${cardPath(cards.A)}/assignees`, alice, { user_id: bob.id }), 200);
  assert.equal(await status('DELETE', cardPath(cards.A), alice), 204);
  for (const table of ['card_comments', 'card_assignees']) {
    const left = db.prepare(`SELECT COUNT(*) FROM ${table} WHERE card_id = ?`).pluck();
    assert.equal(left.get(cards.A.id), 0, table);
  }
});

test('boards from before memberships get their owner as a member', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'members-'));
  const file = path.join(dir, 'old.db');
  try {
    const old = new Database(file);
    old.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, password_hash TEXT, created_at TEXT);
      CREATE TABLE boards (
        id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT, cover_color TEXT, created_at TEXT, updated_at TEXT
      );
      INSERT INTO users (id, email) VALUES (1, 'a@example.com'), (2, 'b@example.com');
      INSERT INTO boards (id, owner_id, title, created_at) VALUES (5, 1, 'X', 'then'), (6, 2, 'Y', 'then');
    `);
    old.close();
    // Opening twice checks that the backfill can run again without duplicates.
    for (let i = 0; i < 2; i += 1) {
      const upgraded = openDb(file);
      const rows = upgraded.prepare('SELECT * FROM board_members ORDER BY board_id').all();
      upgraded.close();
      assert.deepEqual(rows, [
        { board_id: 5, user_id: 1, role: 'owner', created_at: 'then' },
        { board_id: 6, user_id: 2, role: 'owner', created_at: 'then' },
      ]);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
