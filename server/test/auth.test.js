import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let server;
let base;

before(async () => {
  const app = createApp({ db: openDb(':memory:'), jwtSecret: 'test-secret', rateLimitMax: 1000 });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://localhost:${server.address().port}/api/auth`;
});

after(() => server.close());

function post(path, body, cookie) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body ?? {}),
  });
}

const cookieOf = (res) => res.headers.get('set-cookie')?.split(';')[0];

test('signup validates input', async () => {
  assert.equal((await post('/signup', { email: 'bad', password: 'password123' })).status, 400);
  assert.equal((await post('/signup', { email: 'a@b.co', password: 'short' })).status, 400);
});

test('full signup / me / logout / login flow', async () => {
  const signup = await post('/signup', { email: '  Alice@Example.com ', password: 'password123' });
  assert.equal(signup.status, 201);
  const { user } = await signup.json();
  assert.equal(user.email, 'alice@example.com');
  assert.ok(!('password_hash' in user));
  const cookie = cookieOf(signup);
  assert.match(cookie, /^token=/);

  const me = await fetch(base + '/me', { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, 'alice@example.com');

  const dup = await post('/signup', { email: 'ALICE@example.com', password: 'password123' });
  assert.equal(dup.status, 409);

  const logout = await post('/logout', {}, cookie);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /token=;/);

  const wrong = await post('/login', { email: 'alice@example.com', password: 'nope-nope' });
  assert.equal(wrong.status, 401);
  const unknown = await post('/login', { email: 'bob@example.com', password: 'password123' });
  assert.equal(unknown.status, 401);

  const login = await post('/login', { email: 'alice@example.com', password: 'password123' });
  assert.equal(login.status, 200);
  assert.match(cookieOf(login), /^token=/);
});

test('/me rejects missing or forged tokens', async () => {
  assert.equal((await fetch(base + '/me')).status, 401);
  const forged = await fetch(base + '/me', { headers: { Cookie: 'token=abc.def.ghi' } });
  assert.equal(forged.status, 401);
});

test('non-JSON POST is rejected', async () => {
  const res = await fetch(base + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'email=a@b.co&password=x',
  });
  assert.equal(res.status, 415);
});
