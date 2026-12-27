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

before(async () => {
  db = openDb(':memory:');
  const app = createApp({ db, jwtSecret: 'test-secret', rateLimitMax: 1000 });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://localhost:${server.address().port}/api`;
  alice = await signup('alice@example.com');
  bob = await signup('bob@example.com');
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

const checklistPath = (card) => `${cardPath(card)}/checklist`;

async function getItems(user, card) {
  const res = await call('GET', checklistPath(card), { cookie: user.cookie });
  assert.equal(res.status, 200);
  return (await res.json()).items;
}

async function addItem(user, card, text) {
  const res = await call('POST', checklistPath(card), { cookie: user.cookie, body: { text } });
  assert.equal(res.status, 201);
  return (await res.json()).item;
}

async function patch(user, url, body) {
  const res = await call('PATCH', url, { cookie: user.cookie, body });
  assert.equal(res.status, 200, JSON.stringify(body));
  return res.json();
}

async function assertItems(user, card, texts) {
  const items = await getItems(user, card);
  assert.deepEqual(items.map((i) => i.text), texts);
  assert.deepEqual(items.map((i) => i.position), texts.map((_, i) => i));
}

test('every checklist route requires authentication', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A'] });
  const item = await addItem(alice, cards.A, 'Step');
  const url = checklistPath(cards.A);
  const responses = await Promise.all([
    call('GET', url),
    call('POST', url, { body: { text: 'x' } }),
    call('PATCH', `${url}/${item.id}`, { body: { completed: true } }),
    call('DELETE', `${url}/${item.id}`),
    call('PATCH', cardPath(cards.A), { body: { due_date: '2027-01-05', labels: ['red'] } }),
  ]);
  assert.deepEqual(responses.map((r) => r.status), [401, 401, 401, 401, 401]);
  assert.deepEqual(await getItems(alice, cards.A), [item]);
  const [card] = await getCards(alice, lists.todo);
  assert.equal(card.due_date, null);
  assert.deepEqual(card.labels, []);
});

test('due date and labels are saved, updated independently and cleared', async () => {
  const { board, lists, cards } = await setup(alice, { todo: ['A'], done: [] });
  assert.equal(cards.A.due_date, null);
  assert.deepEqual(cards.A.labels, []);

  const url = cardPath(cards.A);
  let { card } = await patch(alice, url, { due_date: '2028-02-29' });
  assert.equal(card.due_date, '2028-02-29');
  // Labels come back in a fixed order without repeats.
  ({ card } = await patch(alice, url, { labels: ['red', 'blue', 'red'] }));
  assert.deepEqual(card.labels, ['blue', 'red']);
  assert.equal(card.due_date, '2028-02-29');
  assert.equal(card.title, 'A');
  assert.deepEqual(await getCards(alice, lists.todo), [card]);

  // Other edits and moves keep them, and the board-wide view agrees.
  ({ card } = await patch(alice, url, { title: 'A2', list_id: lists.done.id }));
  assert.equal(card.due_date, '2028-02-29');
  assert.deepEqual(card.labels, ['blue', 'red']);
  const res = await call('GET', `/boards/${board.id}/cards`, { cookie: alice.cookie });
  assert.deepEqual((await res.json()).cards, [card]);

  ({ card } = await patch(alice, cardPath(card), { due_date: null, labels: [] }));
  assert.equal(card.due_date, null);
  assert.deepEqual(card.labels, []);

  const created = await createCard(alice, lists.todo, {
    title: 'New',
    due_date: '2027-01-05',
    labels: ['green'],
  });
  assert.equal(created.due_date, '2027-01-05');
  assert.deepEqual(created.labels, ['green']);
});

test('invalid due dates and labels are rejected and change nothing', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A'] });
  const { cookie } = alice;
  for (const extra of [
    { due_date: '' },
    { due_date: 'tomorrow' },
    { due_date: '2027-1-5' },
    { due_date: '2027-02-29' },
    { due_date: '2027-13-01' },
    { due_date: '2027-01-05T00:00:00Z' },
    { due_date: 20270105 },
    { labels: null },
    { labels: 'red' },
    { labels: ['red', 'nope'] },
    { labels: [1] },
    { labels: { red: true } },
  ]) {
    const body = { title: 'x', ...extra };
    const create = await call('POST', cardsPath(lists.todo), { cookie, body });
    assert.equal(create.status, 400, JSON.stringify(extra));
    const edit = await call('PATCH', cardPath(cards.A), { cookie, body });
    assert.equal(edit.status, 400, JSON.stringify(extra));
  }
  assert.deepEqual(await getCards(alice, lists.todo), [cards.A]);
});

test('checklist items persist when added, completed, edited, moved and deleted', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A', 'B'], done: [] });
  assert.deepEqual(await getItems(alice, cards.A), []);

  const one = await addItem(alice, cards.A, '  One  ');
  assert.deepEqual(one, {
    id: one.id,
    card_id: cards.A.id,
    text: 'One',
    completed: false,
    position: 0,
  });
  const two = await addItem(alice, cards.A, 'Two');
  const three = await addItem(alice, cards.A, 'Three');
  const other = await addItem(alice, cards.B, 'Other');
  await assertItems(alice, cards.A, ['One', 'Two', 'Three']);

  const url = checklistPath(cards.A);
  const done = await patch(alice, `${url}/${two.id}`, { completed: true });
  assert.deepEqual(done.item, { ...two, completed: true });
  assert.deepEqual(await getItems(alice, cards.A), [one, done.item, three]);
  const [a] = await getCards(alice, lists.todo);
  assert.equal(a.checklist_total, 3);
  assert.equal(a.checklist_done, 1);
  const undone = await patch(alice, `${url}/${two.id}`, { completed: false });
  assert.equal(undone.item.completed, false);

  await patch(alice, `${url}/${one.id}`, { text: ' First ', position: 2 });
  await assertItems(alice, cards.A, ['Two', 'Three', 'First']);
  await patch(alice, `${url}/${one.id}`, { position: 0 });
  await assertItems(alice, cards.A, ['First', 'Two', 'Three']);

  // The checklist follows its card to another list.
  const { card: moved } = await patch(alice, cardPath(cards.A), { list_id: lists.done.id });
  assert.equal(moved.checklist_total, 3);
  await assertItems(alice, moved, ['First', 'Two', 'Three']);

  const target = `${checklistPath(moved)}/${two.id}`;
  assert.equal((await call('DELETE', target, { cookie: alice.cookie })).status, 204);
  assert.equal((await call('DELETE', target, { cookie: alice.cookie })).status, 404);
  await assertItems(alice, moved, ['First', 'Three']);
  assert.deepEqual(await getItems(alice, cards.B), [other]);
});

test('invalid checklist input and transfers are rejected and change nothing', async () => {
  const { board, cards } = await setup(alice, { todo: ['A', 'B'] });
  const item = await addItem(alice, cards.A, 'x'.repeat(500));
  const url = checklistPath(cards.A);
  const { cookie } = alice;
  const transfers = [
    { text: 'ok', board_id: board.id },
    { text: 'ok', owner_id: bob.id },
    { text: 'ok', card_id: cards.B.id },
  ];
  for (const body of [{}, { text: ' ' }, { text: 5 }, { text: 'x'.repeat(501) }, ...transfers]) {
    const res = await call('POST', url, { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  for (const body of [
    {},
    { text: '' },
    { text: null },
    { completed: 1 },
    { completed: 'true' },
    { completed: null },
    { position: 1 },
    { position: -1 },
    { text: 'ok', position: '0' },
    ...transfers,
  ]) {
    const res = await call('PATCH', `${url}/${item.id}`, { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(await getItems(alice, cards.A), [item]);
  assert.deepEqual(await getItems(alice, cards.B), []);
});

test('missing or mismatched checklist ids return 404', async () => {
  const { board, lists, cards } = await setup(alice, { todo: ['A', 'B'], done: [] });
  const other = await setup(alice, { elsewhere: [] });
  const item = await addItem(alice, cards.A, 'Step');
  const { cookie } = alice;

  for (const url of [
    `${cardsPath(lists.todo)}/999999/checklist`,
    `${cardsPath(lists.done)}/${cards.A.id}/checklist`, // wrong list
    `/boards/${other.board.id}/lists/${lists.todo.id}/cards/${cards.A.id}/checklist`, // wrong board
  ]) {
    assert.equal((await call('GET', url, { cookie })).status, 404);
    assert.equal((await call('POST', url, { cookie, body: { text: 'x' } })).status, 404);
  }
  for (const url of [
    `${checklistPath(cards.A)}/999999`,
    `${checklistPath(cards.A)}/abc`,
    `${checklistPath(cards.B)}/${item.id}`, // wrong card
    `/boards/${board.id}/lists/${lists.done.id}/cards/${cards.A.id}/checklist/${item.id}`,
  ]) {
    assert.equal((await call('PATCH', url, { cookie, body: { text: 'x' } })).status, 404);
    assert.equal((await call('DELETE', url, { cookie })).status, 404);
  }
  assert.deepEqual(await getItems(alice, cards.A), [item]);
});

test("users cannot read or change details on another user's cards", async () => {
  const bobs = await setup(bob, { private: ['Secret'] });
  const alices = await setup(alice, { mine: ['Mine'] });
  const secret = bobs.cards.Secret;
  const item = await addItem(bob, secret, 'Hidden');
  const { cookie } = alice;

  for (const body of [{ due_date: '2027-01-05' }, { labels: ['red'] }]) {
    assert.equal((await call('PATCH', cardPath(secret), { cookie, body })).status, 404);
  }
  const url = checklistPath(secret);
  assert.equal((await call('GET', url, { cookie })).status, 404);
  assert.equal((await call('POST', url, { cookie, body: { text: 'Hacked' } })).status, 404);
  // Bob's item is unreachable through his card, and through a card Alice does own.
  for (const target of [`${url}/${item.id}`, `${checklistPath(alices.cards.Mine)}/${item.id}`]) {
    // Invalid input ({}) gets the same answer, so it can't reveal that the item exists.
    for (const body of [{ completed: true }, { text: 'Hacked' }, {}]) {
      assert.equal((await call('PATCH', target, { cookie, body })).status, 404);
    }
    assert.equal((await call('DELETE', target, { cookie })).status, 404);
  }

  assert.deepEqual(await getItems(bob, secret), [item]);
  const [card] = await getCards(bob, bobs.lists.private);
  assert.deepEqual(card, { ...secret, checklist_total: 1 });
});

test('deleting a card, list or board deletes its checklist items and no others', async () => {
  const { board, lists, cards } = await setup(alice, { one: ['A', 'B'], two: ['C'], three: ['D'] });
  for (const card of Object.values(cards)) await addItem(alice, card, 'Step');
  const left = () =>
    Object.values(cards).map((card) =>
      db.prepare('SELECT COUNT(*) FROM checklist_items WHERE card_id = ?').pluck().get(card.id),
    );
  const remove = async (url) =>
    assert.equal((await call('DELETE', url, { cookie: alice.cookie })).status, 204);

  await remove(cardPath(cards.A));
  assert.deepEqual(left(), [0, 1, 1, 1]);
  await remove(`/boards/${board.id}/lists/${lists.two.id}`);
  assert.deepEqual(left(), [0, 1, 0, 1]);
  await remove(`/boards/${board.id}`);
  assert.deepEqual(left(), [0, 0, 0, 0]);
});

test('the largest valid card fits in the 10 KB limit and anything over it gets 413', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A'] });
  const { cookie } = alice;
  // Three bytes per character is the most UTF-8 needs for the lengths validation allows.
  const card = await createCard(alice, lists.todo, {
    title: '€'.repeat(200),
    description: '€'.repeat(2000),
    due_date: '2027-01-05',
    labels: ['blue', 'teal', 'green', 'orange', 'red', 'pink', 'purple', 'gray'],
  });
  assert.equal(card.labels.length, 8);
  await addItem(alice, cards.A, '€'.repeat(500));

  const labels = Array(3000).fill('red');
  assert.equal((await call('PATCH', cardPath(card), { cookie, body: { labels } })).status, 413);
  const text = 'x'.repeat(11_000);
  const res = await call('POST', checklistPath(cards.A), { cookie, body: { text } });
  assert.equal(res.status, 413);
});

test('a database from before card details is upgraded in place', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-details-'));
  const file = path.join(dir, 'old.db');
  try {
    const old = new Database(file);
    old.exec(`
      CREATE TABLE cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL, list_id INTEGER NOT NULL,
        title TEXT NOT NULL, description TEXT, position INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO cards (board_id, list_id, title, position) VALUES (1, 1, 'Kept', 0);
    `);
    old.close();
    // Opening twice checks that the upgrade is skipped once it has been done.
    for (let i = 0; i < 2; i += 1) {
      const upgraded = openDb(file);
      const row = upgraded.prepare('SELECT title, due_date, labels FROM cards').get();
      upgraded.close();
      assert.deepEqual(row, { title: 'Kept', due_date: null, labels: '[]' });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
