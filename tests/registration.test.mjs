import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';
import { sessionCookie, sqliteTest, workerApp } from './worker-fixture.mjs';

const { passwordKey } = await loadModule('src/password-key.ts');
const { api } = await loadModule('src/data.ts');
const email = 'new@cardly.test';
const password = 'Тёплый вечер у реки';
const profile = { email, password, name: 'admin' };
const post = (body, cookie) => ({ method: 'POST', body, cookie });

test('browser password preparation is stable across devices, letter case and Unicode normalization', async () => {
  const key = await passwordKey('  NEW@Cardly.Test ', password.normalize('NFD'));
  assert.equal(key, pbkdf2Sync(password, 'cardly:password:v2:' + email, 600000, 32, 'sha256').toString('hex'));
  assert.notEqual(key, await passwordKey('another@cardly.test', password));
});

test('a v2 registration issues a session, requires both credentials, and keeps password changes and admin status separate', sqliteTest, async t => {
  const { request, db } = await workerApp(t);
  const key = await passwordKey(email, password);
  const credentials = { ...profile, passwordKey: key };
  for (const invalid of ['', 'bad', null, [], 4]) {
    assert.equal((await request('/auth/register', post({ ...profile, passwordKey: invalid }))).status, 400);
  }
  assert.equal((await request('/auth/register', post({ ...credentials, password: 'short' }))).status, 400);
  const created = await request('/auth/register', post(credentials));
  assert.equal(created.status, 201);
  const first = sessionCookie(created);
  const session = await (await request('/session', { cookie: first })).json();
  assert.equal(session.user.name, 'admin');
  assert.equal(session.isAdmin, undefined);
  const stored = db.prepare('SELECT password_hash FROM users').get().password_hash;
  assert.match(stored, /^pbkdf2-scrypt-v2\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.ok(!stored.includes(key) && !stored.includes(password));
  assert.equal((await request('/auth/register', post(credentials))).status, 409);
  const login = fields => request('/auth/login', post(fields));
  for (const invalid of [profile, { ...credentials, password: 'wrong' }, { ...credentials, passwordKey: '0'.repeat(64) },
    { ...credentials, email: 'missing@cardly.test' }]) {
    const denied = await login(invalid);
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get('set-cookie'), null);
    assert.deepEqual(await denied.json(), { error: 'Неверная почта или пароль.' });
  }
  const second = sessionCookie(await login({ ...credentials, email: email.toUpperCase(), password: password.normalize('NFD') }));
  const next = 'Вновь учу иностранные слова';
  const nextKey = await passwordKey(email, next);
  const change = { currentPassword: password, newPassword: next, currentPasswordKey: key, passwordKey: nextKey };
  assert.equal((await request('/account/password', post({ ...change, passwordKey: null }, second))).status, 400);
  const updated = await request('/account/password', post(change, second));
  assert.equal(updated.status, 200);
  assert.equal((await request('/account', { cookie: first })).status, 401);
  assert.equal((await login(credentials)).status, 401);
  assert.equal((await login({ email, password: next, passwordKey: nextKey })).status, 200);
});

test('an existing password still works with the updated form and a verified reset switches to v2', sqliteTest, async t => {
  const { request, db } = await workerApp(t);
  const old = sessionCookie(await request('/auth/register', post(profile)));
  const login = async value => request('/auth/login', post({ email, password: value, passwordKey: await passwordKey(email, value) }));
  assert.equal((await login(password)).status, 200);
  db.prepare('UPDATE users SET email_verified_at = ?').run(Date.now());
  let code;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    code = JSON.parse(init.body).text.match(/\b\d{8}\b/)[0];
    return Response.json({ ok: true });
  });
  const env = { RESEND_API_KEY: 'test', CARDLY_EMAIL_FROM: 'test@cardly.test' };
  const { challenge } = await (await request('/auth/forgot-password', { ...post({ email }), env })).json();
  const newPassword = 'Снова за окном зима';
  const reset = { email, challenge, code, newPassword, passwordKey: await passwordKey(email, newPassword) };
  assert.equal((await request('/auth/reset-password', { ...post(reset), env })).status, 200);
  assert.equal((await request('/account', { cookie: old })).status, 401);
  assert.equal((await login(newPassword)).status, 200);
  assert.match(db.prepare('SELECT password_hash FROM users').get().password_hash, /^pbkdf2-scrypt-v2/);
});

test('a failed session insert rolls back registration and leaves the email available', sqliteTest, async t => {
  const { request, db } = await workerApp(t);
  const body = { ...profile, passwordKey: await passwordKey(email, password) };
  t.mock.method(console, 'error', () => {});
  db.exec("CREATE TRIGGER interrupt_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT, 'test failure'); END;");
  assert.equal((await request('/auth/register', post(body))).status, 500);
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 0);
  db.exec('DROP TRIGGER interrupt_session');
  assert.equal((await request('/auth/register', post(body))).status, 201);
});

test('failed registration reports Cloudflare limits, HTTP errors and API messages without displaying response HTML', async t => {
  const { mock } = t.mock.method(globalThis, 'fetch');
  const send = () => api('/auth/register', 'POST', {});
  for (const [status, text, expected] of [
    [503, '<html>Worker exceeded resource limits</html>', /1102.*HTTP 503/],
    [500, 'error code: 1102', /1102.*HTTP 500/],
    [502, '<html>Bad Gateway</html>', /HTTP 502/],
    [403, '<html>Denied</html>', /HTTP 403/],
    [429, '', /HTTP 429/],
    [200, '<html>Not an API</html>', /HTTP 200/],
  ]) {
    mock.mockImplementationOnce(async () => new Response(text, { status, headers: { 'CF-Ray': '1234567890abcdef-ALA' } }));
    await assert.rejects(send(), error => error.status === status && expected.test(error.message) &&
      error.message.includes('1234567890abcdef-ALA') && !error.message.includes('<html>'));
  }
  mock.mockImplementationOnce(async () => Response.json({ error: 'Проверьте почту.' }, { status: 400 }));
  await assert.rejects(send(), /Проверьте почту/);
});
