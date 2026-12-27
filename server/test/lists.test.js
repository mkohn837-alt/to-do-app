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

async function getLists(user, boardId) {
  const res = await call('GET', `/boards/${boardId}/lists`, { cookie: user.cookie });
  assert.equal(res.status, 200);
  return (await res.json()).lists;
}

async function assertOrder(user, boardId, titles) {
  const lists = await getLists(user, boardId);
  assert.deepEqual(lists.map((l) => l.title), titles);
  assert.deepEqual(lists.map((l) => l.position), titles.map((_, i) => i));
}

test('every list route requires authentication', async () => {
  const board = await createBoard(alice);
  const list = await createList(alice, board.id, 'To do');
  const path = `/boards/${board.id}/lists`;
  const responses = await Promise.all([
    call('GET', path),
    call('POST', path, { body: { title: 'x' } }),
    call('PATCH', `${path}/${list.id}`, { body: { title: 'x' } }),
    call('DELETE', `${path}/${list.id}`),
  ]);
  assert.deepEqual(responses.map((r) => r.status), [401, 401, 401, 401]);
  assert.deepEqual(await getLists(alice, board.id), [list]);
});

test('create, rename and delete a list', async () => {
  const board = await createBoard(alice);
  assert.deepEqual(await getLists(alice, board.id), []);

  const list = await createList(alice, board.id, '  To do  ');
  assert.equal(list.title, 'To do');
  assert.equal(list.board_id, board.id);
  assert.equal(list.position, 0);
  assert.ok(list.created_at && list.updated_at);
  assert.deepEqual(await getLists(alice, board.id), [list]);

  // Let the clock advance so updated_at must differ.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const path = `/boards/${board.id}/lists/${list.id}`;
  const res = await call('PATCH', path, { cookie: alice.cookie, body: { title: ' Doing ' } });
  assert.equal(res.status, 200);
  const renamed = (await res.json()).list;
  assert.equal(renamed.title, 'Doing');
  assert.equal(renamed.position, 0);
  assert.equal(renamed.created_at, list.created_at);
  assert.ok(renamed.updated_at > list.updated_at);
  assert.deepEqual(await getLists(alice, board.id), [renamed]);

  assert.equal((await call('DELETE', path, { cookie: alice.cookie })).status, 204);
  assert.equal((await call('DELETE', path, { cookie: alice.cookie })).status, 404);
  assert.deepEqual(await getLists(alice, board.id), []);
});

test('lists keep a contiguous order when added, moved and deleted', async () => {
  const board = await createBoard(alice);
  const other = await createBoard(alice, 'Other');
  for (const title of ['X', 'Y', 'Z']) await createList(alice, other.id, title);
  const ids = {};
  for (const title of ['A', 'B', 'C', 'D']) {
    ids[title] = (await createList(alice, board.id, title)).id;
  }
  await assertOrder(alice, board.id, ['A', 'B', 'C', 'D']);

  const patch = async (title, body) => {
    const res = await call('PATCH', `/boards/${board.id}/lists/${ids[title]}`, {
      cookie: alice.cookie,
      body,
    });
    assert.equal(res.status, 200);
  };
  await patch('A', { position: 2 });
  await assertOrder(alice, board.id, ['B', 'C', 'A', 'D']);
  await patch('D', { position: 0 });
  await assertOrder(alice, board.id, ['D', 'B', 'C', 'A']);
  await patch('C', { position: 2 });
  await assertOrder(alice, board.id, ['D', 'B', 'C', 'A']);
  await patch('B', { title: 'B2', position: 3 });
  await assertOrder(alice, board.id, ['D', 'C', 'A', 'B2']);

  await call('DELETE', `/boards/${board.id}/lists/${ids.C}`, { cookie: alice.cookie });
  await assertOrder(alice, board.id, ['D', 'A', 'B2']);
  await createList(alice, board.id, 'E');
  await assertOrder(alice, board.id, ['D', 'A', 'B2', 'E']);

  await assertOrder(alice, other.id, ['X', 'Y', 'Z']);
});

test('invalid input is rejected and changes nothing', async () => {
  const board = await createBoard(alice);
  const first = await createList(alice, board.id, 'First');
  await createList(alice, board.id, 'x'.repeat(100));
  const before = await getLists(alice, board.id);
  const path = `/boards/${board.id}/lists`;
  const { cookie } = alice;

  for (const body of [{}, { title: '   ' }, { title: 42 }, { title: null }, { title: 'x'.repeat(101) }]) {
    const res = await call('POST', path, { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  for (const body of [
    {},
    { title: '' },
    { title: null },
    { title: 'x'.repeat(101) },
    { position: -1 },
    { position: 2 },
    { position: 0.5 },
    { position: '1' },
    { position: null },
    { title: 'ok', position: 99 },
  ]) {
    const res = await call('PATCH', `${path}/${first.id}`, { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(await getLists(alice, board.id), before);
});

test('missing or malformed board and list ids return 404', async () => {
  const board = await createBoard(alice);
  const { cookie } = alice;
  for (const id of ['999999', 'abc', '0']) {
    const lists = `/boards/${id}/lists`;
    assert.equal((await call('GET', lists, { cookie })).status, 404);
    assert.equal((await call('POST', lists, { cookie, body: { title: 'x' } })).status, 404);
    const list = `/boards/${board.id}/lists/${id}`;
    assert.equal((await call('PATCH', list, { cookie, body: { title: 'x' } })).status, 404);
    assert.equal((await call('DELETE', list, { cookie })).status, 404);
  }
});

test("users cannot list, create, rename or delete lists on another user's board", async () => {
  const bobs = await createBoard(bob, "Bob's board");
  const list = await createList(bob, bobs.id, 'Private');
  const alices = await createBoard(alice);
  const { cookie } = alice;

  const path = `/boards/${bobs.id}/lists`;
  assert.equal((await call('GET', path, { cookie })).status, 404);
  assert.equal((await call('POST', path, { cookie, body: { title: 'Hacked' } })).status, 404);

  // Bob's list is unreachable through his board and through a board Alice does own.
  for (const listPath of [`${path}/${list.id}`, `/boards/${alices.id}/lists/${list.id}`]) {
    assert.equal((await call('PATCH', listPath, { cookie, body: { title: 'Hacked' } })).status, 404);
    assert.equal((await call('PATCH', listPath, { cookie, body: { position: 0 } })).status, 404);
    // Invalid input gets the same answer, so it can't reveal that the list exists.
    assert.equal((await call('PATCH', listPath, { cookie, body: {} })).status, 404);
    assert.equal((await call('DELETE', listPath, { cookie })).status, 404);
  }

  assert.deepEqual(await getLists(bob, bobs.id), [list]);
  assert.deepEqual(await getLists(alice, alices.id), []);
});

test('ownership cannot be set or transferred through the request body', async () => {
  const board = await createBoard(alice);
  const other = await createBoard(alice, 'Other');
  const bobs = await createBoard(bob);
  const list = await createList(alice, board.id, 'Mine');
  const path = `/boards/${board.id}/lists`;

  for (const extra of [{ board_id: bobs.id }, { board_id: other.id }, { owner_id: bob.id }]) {
    const body = { title: 'Moved', ...extra };
    const { cookie } = alice;
    assert.equal((await call('POST', path, { cookie, body })).status, 400);
    assert.equal((await call('PATCH', `${path}/${list.id}`, { cookie, body })).status, 400);
  }
  assert.deepEqual(await getLists(alice, board.id), [list]);
  assert.deepEqual(await getLists(alice, other.id), []);
  assert.deepEqual(await getLists(bob, bobs.id), []);
});

test('deleting a board deletes its lists and no others', async () => {
  const board = await createBoard(alice);
  const other = await createBoard(alice, 'Other');
  await createList(alice, board.id, 'Gone');
  const kept = await createList(alice, other.id, 'Kept');

  const res = await call('DELETE', `/boards/${board.id}`, { cookie: alice.cookie });
  assert.equal(res.status, 204);
  assert.equal((await call('GET', `/boards/${board.id}/lists`, { cookie: alice.cookie })).status, 404);
  const count = db.prepare('SELECT COUNT(*) FROM lists WHERE board_id = ?').pluck();
  assert.equal(count.get(board.id), 0);
  assert.deepEqual(await getLists(alice, other.id), [kept]);
});
