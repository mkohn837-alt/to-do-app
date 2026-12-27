import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let server;
let base;
let alice;
let bob;

before(async () => {
  const app = createApp({ db: openDb(':memory:'), jwtSecret: 'test-secret', rateLimitMax: 1000 });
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

async function createBoard(user, body) {
  const res = await call('POST', '/boards', { cookie: user.cookie, body });
  assert.equal(res.status, 201);
  return (await res.json()).board;
}

async function getBoard(user, id) {
  const res = await call('GET', `/boards/${id}`, { cookie: user.cookie });
  assert.equal(res.status, 200);
  return (await res.json()).board;
}

async function listBoards(user) {
  const res = await call('GET', '/boards', { cookie: user.cookie });
  assert.equal(res.status, 200);
  return (await res.json()).boards;
}

test('every board route requires authentication', async () => {
  const { id } = await createBoard(alice, { title: 'Auth check' });
  const responses = await Promise.all([
    call('GET', '/boards'),
    call('POST', '/boards', { body: { title: 'x' } }),
    call('GET', `/boards/${id}`),
    call('PATCH', `/boards/${id}`, { body: { title: 'x' } }),
    call('DELETE', `/boards/${id}`),
  ]);
  assert.deepEqual(responses.map((r) => r.status), [401, 401, 401, 401, 401]);
  assert.equal((await getBoard(alice, id)).title, 'Auth check');
});

test('create, read, rename and delete a board', async () => {
  const board = await createBoard(alice, { title: '  Groceries  ' });
  assert.equal(board.title, 'Groceries');
  assert.equal(board.owner_id, alice.id);
  assert.equal(board.cover_color, 'blue');
  assert.ok(board.created_at && board.updated_at);
  assert.deepEqual(await getBoard(alice, board.id), board);

  // Let the clock advance so updated_at must differ.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const res = await call('PATCH', `/boards/${board.id}`, {
    cookie: alice.cookie,
    body: { title: 'Weekly shop' },
  });
  assert.equal(res.status, 200);
  const renamed = await getBoard(alice, board.id);
  assert.equal(renamed.title, 'Weekly shop');
  assert.equal(renamed.created_at, board.created_at);
  assert.ok(renamed.updated_at > board.updated_at);

  const del = await call('DELETE', `/boards/${board.id}`, { cookie: alice.cookie });
  assert.equal(del.status, 204);
  assert.equal((await call('GET', `/boards/${board.id}`, { cookie: alice.cookie })).status, 404);
  assert.equal((await call('DELETE', `/boards/${board.id}`, { cookie: alice.cookie })).status, 404);
  assert.ok(!(await listBoards(alice)).some((b) => b.id === board.id));
});

test('cover swatch persists and updates independently of the title', async () => {
  const { id } = await createBoard(alice, { title: 'Holiday', cover_color: 'purple' });
  assert.equal((await getBoard(alice, id)).cover_color, 'purple');

  await call('PATCH', `/boards/${id}`, { cookie: alice.cookie, body: { cover_color: 'green' } });
  let board = await getBoard(alice, id);
  assert.equal(board.cover_color, 'green');
  assert.equal(board.title, 'Holiday');

  await call('PATCH', `/boards/${id}`, { cookie: alice.cookie, body: { title: 'Trip' } });
  board = await getBoard(alice, id);
  assert.equal(board.cover_color, 'green');
  assert.equal(board.title, 'Trip');
  assert.equal((await listBoards(alice)).find((b) => b.id === id).cover_color, 'green');
});

test('invalid input is rejected and changes nothing', async () => {
  const before = await listBoards(alice);
  for (const body of [
    {},
    { title: '   ' },
    { title: 42 },
    { title: 'x'.repeat(101) },
    { title: 'ok', cover_color: 'url(evil)' },
    { title: 'ok', cover_color: null },
  ]) {
    const res = await call('POST', '/boards', { cookie: alice.cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const { id } = before[0];
  for (const body of [{}, { title: '' }, { title: null }, { cover_color: 'nope' }]) {
    const res = await call('PATCH', `/boards/${id}`, { cookie: alice.cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal((await call('GET', '/boards/abc', { cookie: alice.cookie })).status, 404);
  assert.deepEqual(await listBoards(alice), before);
});

test("users cannot list, view, edit or delete another user's boards", async () => {
  const bobs = await createBoard(bob, { title: "Bob's board", cover_color: 'red' });
  const path = `/boards/${bobs.id}`;

  assert.ok(!(await listBoards(alice)).some((b) => b.id === bobs.id));
  assert.deepEqual(await listBoards(bob), [bobs]);

  const { cookie } = alice;
  assert.equal((await call('GET', path, { cookie })).status, 404);
  assert.equal((await call('PATCH', path, { cookie, body: { title: 'Hacked' } })).status, 404);
  assert.equal((await call('PATCH', path, { cookie, body: { cover_color: 'pink' } })).status, 404);
  assert.equal((await call('DELETE', path, { cookie })).status, 404);

  assert.deepEqual(await getBoard(bob, bobs.id), bobs);
});

test('ownership cannot be set or transferred through the request body', async () => {
  const board = await createBoard(alice, { title: 'Mine', owner_id: bob.id });
  assert.equal(board.owner_id, alice.id);
  await call('PATCH', `/boards/${board.id}`, {
    cookie: alice.cookie,
    body: { title: 'Still mine', owner_id: bob.id },
  });
  assert.equal((await getBoard(alice, board.id)).owner_id, alice.id);
});
