import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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

async function patchCard(user, card, body) {
  const res = await call('PATCH', cardPath(card), { cookie: user.cookie, body });
  assert.equal(res.status, 200, JSON.stringify(body));
  return (await res.json()).card;
}

async function assertOrder(user, list, titles) {
  const cards = await getCards(user, list);
  assert.deepEqual(cards.map((c) => c.title), titles);
  assert.deepEqual(cards.map((c) => c.position), titles.map((_, i) => i));
}

test('every card route requires authentication', async () => {
  const { board, lists, cards } = await setup(alice, { todo: ['A'] });
  const responses = await Promise.all([
    call('GET', `/boards/${board.id}/cards`),
    call('GET', cardsPath(lists.todo)),
    call('POST', cardsPath(lists.todo), { body: { title: 'x' } }),
    call('PATCH', cardPath(cards.A), { body: { title: 'x' } }),
    call('DELETE', cardPath(cards.A)),
  ]);
  assert.deepEqual(responses.map((r) => r.status), [401, 401, 401, 401, 401]);
  assert.deepEqual(await getCards(alice, lists.todo), [cards.A]);
});

test('create, edit and delete a card', async () => {
  const { board, lists } = await setup(alice, { todo: [] });
  assert.deepEqual(await getCards(alice, lists.todo), []);

  const card = await createCard(alice, lists.todo, { title: '  Milk  ' });
  assert.equal(card.title, 'Milk');
  assert.equal(card.description, null);
  assert.equal(card.position, 0);
  assert.equal(card.list_id, lists.todo.id);
  assert.equal(card.board_id, board.id);
  assert.ok(card.created_at && card.updated_at);

  // Let the clock advance so updated_at must differ.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const described = await patchCard(alice, card, { description: ' Two\nlitres ' });
  assert.equal(described.title, 'Milk');
  assert.equal(described.description, 'Two\nlitres');
  assert.equal(described.created_at, card.created_at);
  assert.ok(described.updated_at > card.updated_at);

  const renamed = await patchCard(alice, card, { title: 'Oat milk' });
  assert.equal(renamed.title, 'Oat milk');
  assert.equal(renamed.description, 'Two\nlitres');
  assert.deepEqual(await getCards(alice, lists.todo), [renamed]);

  assert.equal((await patchCard(alice, card, { description: '  ' })).description, null);
  await patchCard(alice, card, { description: 'Again' });
  assert.equal((await patchCard(alice, card, { description: null })).description, null);

  assert.equal((await call('DELETE', cardPath(card), { cookie: alice.cookie })).status, 204);
  assert.equal((await call('DELETE', cardPath(card), { cookie: alice.cookie })).status, 404);
  assert.deepEqual(await getCards(alice, lists.todo), []);

  const full = await createCard(alice, lists.todo, { title: 'Eggs', description: ' Six ' });
  assert.equal(full.description, 'Six');
});

test('cards keep a contiguous order when moved within a list and deleted', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A', 'B', 'C', 'D'], other: ['X', 'Y'] });
  await assertOrder(alice, lists.todo, ['A', 'B', 'C', 'D']);

  await patchCard(alice, cards.A, { position: 2 });
  await assertOrder(alice, lists.todo, ['B', 'C', 'A', 'D']);
  await patchCard(alice, cards.D, { position: 0 });
  await assertOrder(alice, lists.todo, ['D', 'B', 'C', 'A']);
  await patchCard(alice, cards.C, { position: 2 });
  await assertOrder(alice, lists.todo, ['D', 'B', 'C', 'A']);
  await patchCard(alice, cards.D, { position: 3, list_id: lists.todo.id });
  await assertOrder(alice, lists.todo, ['B', 'C', 'A', 'D']);
  // Naming the current list without a position is not a move.
  await patchCard(alice, cards.B, { list_id: lists.todo.id });
  await assertOrder(alice, lists.todo, ['B', 'C', 'A', 'D']);

  await call('DELETE', cardPath(cards.C), { cookie: alice.cookie });
  await assertOrder(alice, lists.todo, ['B', 'A', 'D']);
  await createCard(alice, lists.todo, { title: 'E' });
  await assertOrder(alice, lists.todo, ['B', 'A', 'D', 'E']);
  await assertOrder(alice, lists.other, ['X', 'Y']);
});

test('moving a card across lists leaves both lists contiguous', async () => {
  const { board, lists, cards } = await setup(alice, {
    todo: ['A', 'B', 'C'],
    doing: ['X', 'Y'],
    done: [],
  });

  let b = await patchCard(alice, cards.B, { list_id: lists.doing.id, position: 1 });
  assert.equal(b.list_id, lists.doing.id);
  assert.equal(b.board_id, board.id);
  await assertOrder(alice, lists.todo, ['A', 'C']);
  await assertOrder(alice, lists.doing, ['X', 'B', 'Y']);

  // The card is now only reachable through its new list.
  const stale = await call('PATCH', cardPath(cards.B), { cookie: alice.cookie, body: { title: 'x' } });
  assert.equal(stale.status, 404);

  await patchCard(alice, cards.A, { list_id: lists.doing.id, position: 0 });
  await assertOrder(alice, lists.todo, ['C']);
  await assertOrder(alice, lists.doing, ['A', 'X', 'B', 'Y']);

  // Without a position the card goes to the end; edits can be combined with a move.
  await patchCard(alice, cards.C, { list_id: lists.doing.id, title: 'C2' });
  await assertOrder(alice, lists.todo, []);
  await assertOrder(alice, lists.doing, ['A', 'X', 'B', 'Y', 'C2']);

  b = await patchCard(alice, b, { list_id: lists.done.id, position: 0 });
  await assertOrder(alice, lists.done, ['B']);
  await assertOrder(alice, lists.doing, ['A', 'X', 'Y', 'C2']);

  // The board-wide view agrees with the lists.
  const res = await call('GET', `/boards/${board.id}/cards`, { cookie: alice.cookie });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).cards, [
    ...(await getCards(alice, lists.doing)),
    ...(await getCards(alice, lists.done)),
  ]);
});

test('invalid input is rejected and changes nothing', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A', 'B'], doing: ['X'] });
  const { cookie } = alice;

  for (const body of [
    {},
    { title: '   ' },
    { title: 42 },
    { title: null },
    { title: 'x'.repeat(201) },
    { title: 'ok', description: 42 },
    { title: 'ok', description: 'x'.repeat(2001) },
    { title: 'ok', list_id: lists.doing.id },
  ]) {
    const res = await call('POST', cardsPath(lists.todo), { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  for (const body of [
    {},
    { title: '' },
    { title: null },
    { title: 'x'.repeat(201) },
    { description: {} },
    { description: 'x'.repeat(2001) },
    { position: -1 },
    { position: 2 },
    { position: 0.5 },
    { position: '1' },
    { position: null },
    { list_id: null },
    { list_id: String(lists.doing.id) },
    { list_id: lists.doing.id, position: 2 },
    { title: 'ok', position: 99 },
  ]) {
    const res = await call('PATCH', cardPath(cards.A), { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const huge = { title: 'ok', description: 'x'.repeat(20_000) };
  assert.equal((await call('POST', cardsPath(lists.todo), { cookie, body: huge })).status, 413);

  assert.deepEqual(await getCards(alice, lists.todo), [cards.A, cards.B]);
  assert.deepEqual(await getCards(alice, lists.doing), [cards.X]);
});

test('missing, malformed or mismatched ids return 404', async () => {
  const { board, lists, cards } = await setup(alice, { todo: ['A'], doing: [] });
  const { board: other, lists: otherLists } = await setup(alice, { elsewhere: [] });
  const { cookie } = alice;
  const body = { title: 'x' };

  for (const id of ['999999', 'abc', '0']) {
    assert.equal((await call('GET', `/boards/${id}/cards`, { cookie })).status, 404);
    for (const path of [
      `/boards/${id}/lists/${lists.todo.id}/cards`,
      `/boards/${board.id}/lists/${id}/cards`,
    ]) {
      assert.equal((await call('GET', path, { cookie })).status, 404);
      assert.equal((await call('POST', path, { cookie, body })).status, 404);
    }
  }
  for (const path of [
    `${cardsPath(lists.todo)}/999999`,
    `${cardsPath(lists.todo)}/abc`,
    `${cardsPath(lists.doing)}/${cards.A.id}`, // wrong list
    `/boards/${other.id}/lists/${lists.todo.id}/cards/${cards.A.id}`, // wrong board
  ]) {
    assert.equal((await call('PATCH', path, { cookie, body })).status, 404);
    assert.equal((await call('DELETE', path, { cookie })).status, 404);
  }
  // A move can only target a list on the same board, even when the user owns both boards.
  for (const listId of [999999, otherLists.elsewhere.id]) {
    const res = await call('PATCH', cardPath(cards.A), { cookie, body: { list_id: listId } });
    assert.equal(res.status, 404);
  }
  assert.deepEqual(await getCards(alice, lists.todo), [cards.A]);
  assert.deepEqual(await getCards(alice, otherLists.elsewhere), []);
});

test("users cannot list, create, edit, move or delete cards on another user's board", async () => {
  const bobs = await setup(bob, { private: ['Secret'] });
  const alices = await setup(alice, { mine: ['Mine'] });
  const secret = bobs.cards.Secret;
  const { cookie } = alice;

  assert.equal((await call('GET', `/boards/${bobs.board.id}/cards`, { cookie })).status, 404);
  const path = cardsPath(bobs.lists.private);
  assert.equal((await call('GET', path, { cookie })).status, 404);
  assert.equal((await call('POST', path, { cookie, body: { title: 'Hacked' } })).status, 404);

  // Bob's card is unreachable through his board, and through a board and list Alice does own.
  for (const target of [
    cardPath(secret),
    `/boards/${alices.board.id}/lists/${bobs.lists.private.id}/cards/${secret.id}`,
    `${cardsPath(alices.lists.mine)}/${secret.id}`,
  ]) {
    // Invalid input ({}) gets the same answer, so it can't reveal that the card exists.
    for (const body of [{ title: 'Hacked' }, { list_id: alices.lists.mine.id }, {}]) {
      assert.equal((await call('PATCH', target, { cookie, body })).status, 404);
    }
    assert.equal((await call('DELETE', target, { cookie })).status, 404);
  }
  // Nor can Alice push her own card onto Bob's board.
  const push = { list_id: bobs.lists.private.id };
  const res = await call('PATCH', cardPath(alices.cards.Mine), { cookie, body: push });
  assert.equal(res.status, 404);

  assert.deepEqual(await getCards(bob, bobs.lists.private), [secret]);
  assert.deepEqual(await getCards(alice, alices.lists.mine), [alices.cards.Mine]);
});

test('ownership cannot be set or transferred through the request body', async () => {
  const { lists, cards } = await setup(alice, { todo: ['A'] });
  const other = await createBoard(alice, 'Other');
  const { cookie } = alice;
  for (const extra of [{ board_id: other.id }, { owner_id: bob.id }]) {
    const body = { title: 'Moved', ...extra };
    assert.equal((await call('POST', cardsPath(lists.todo), { cookie, body })).status, 400);
    assert.equal((await call('PATCH', cardPath(cards.A), { cookie, body })).status, 400);
  }
  assert.deepEqual(await getCards(alice, lists.todo), [cards.A]);
});

test('deleting a list or board deletes its cards and no others', async () => {
  const { board, lists, cards } = await setup(alice, { gone: ['A', 'B'], kept: ['C'] });
  const other = await setup(alice, { safe: ['D'] });
  const count = db.prepare('SELECT COUNT(*) FROM cards WHERE board_id = ?').pluck();
  const { cookie } = alice;

  const list = `/boards/${board.id}/lists/${lists.gone.id}`;
  assert.equal((await call('DELETE', list, { cookie })).status, 204);
  assert.equal(count.get(board.id), 1);
  assert.deepEqual(await getCards(alice, lists.kept), [cards.C]);

  assert.equal((await call('DELETE', `/boards/${board.id}`, { cookie })).status, 204);
  assert.equal(count.get(board.id), 0);
  assert.deepEqual(await getCards(alice, other.lists.safe), [other.cards.D]);
});
