import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { sessionCookie, sqliteTest, workerApp } from './worker-fixture.mjs';

const profile = { name: 'Полина', email: 'student@cardly.test', password: 'Семь летних дней в горах' };
const newPassword = 'Снова учу иностранные слова';
const env = { CARDLY_EMAIL_FROM: 'Cardly <test@cardly.test>', RESEND_API_KEY: 'test-only' };

async function fixture(t) {
  const { db, request } = await workerApp(t);
  const outbox = [];
  const mail = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init.headers.Authorization, 'Bearer test-only');
    const letter = JSON.parse(init.body);
    assert.equal(letter.from, env.CARDLY_EMAIL_FROM);
    const code = letter.text.match(/\b\d{8}\b/)?.[0];
    assert.ok(code);
    outbox.push({ ...letter, code });
    return Response.json({ id: 'test' });
  });
  const call = (path, body, cookie, method = 'POST', extra = {}) => request(path, { env, method, body, cookie, ...extra });
  const account = async cookie => (await call('/account', undefined, cookie, 'GET')).json();
  async function challenge(path, email = profile.email, cookie) {
    const response = await call(path, { email }, cookie);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(Object.keys(result).sort(), ['challenge', 'retryAfter']);
    assert.match(result.challenge, /^[a-f0-9]{64}$/);
    assert.equal(result.retryAfter, 60);
    return { challenge: result.challenge, code: outbox.at(-1)?.code };
  }
  async function register(fields = profile) {
    const proof = await challenge('/auth/registration-code', fields.email);
    const result = await call('/auth/register', { ...fields, ...proof });
    assert.equal(result.status, 201);
    return sessionCookie(result);
  }
  return { db, request, outbox, mail, call, account, challenge, register };
}

test('registration requires a code bound to the email, challenge and purpose', sqliteTest, async (t) => {
  const { call, db, outbox, account, challenge } = await fixture(t);
  const register = (data = {}) => call('/auth/register', { ...profile, ...data });
  assert.equal((await register()).status, 400);
  const proof = await challenge('/auth/registration-code', '  Student@Cardly.Test  ');
  assert.deepEqual(outbox[0].to, [profile.email]);
  const stored = db.prepare('SELECT * FROM auth_codes').get();
  assert.equal(stored.challenge_hash, createHash('sha256').update(proof.challenge).digest('hex'));
  assert.equal(stored.code_hash, createHash('sha256').update(proof.challenge + ':' + proof.code).digest('hex'));
  assert.equal(stored.expires_at - stored.issued_at, 600_000);
  db.exec('UPDATE auth_codes SET issued_at = issued_at - 35000');
  const resend = await call('/auth/registration-code', { email: profile.email });
  assert.equal(resend.status, 429);
  const seconds = Number(resend.headers.get('Retry-After'));
  assert.ok(seconds > 0 && seconds <= 25);
  assert.ok((await resend.json()).error.includes(seconds + ' с'));
  assert.equal(outbox.length, 1);
  assert.equal((await register({ ...proof, email: 'someone@cardly.test' })).status, 400);
  assert.equal((await register({ ...proof, challenge: 'a'.repeat(64) })).status, 400);
  assert.equal((await call('/auth/reset-password', { ...proof, email: profile.email, newPassword })).status, 400);
  assert.equal((await register({ ...proof, password: 'tiny' })).status, 400);
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 0);
  const created = await register(proof);
  assert.equal(created.status, 201);
  const session = await account(sessionCookie(created));
  assert.equal(session.provider, 'password');
  assert.equal(session.emailVerified, true);
  assert.equal(session.sessions.length, 1);
  assert.equal(session.sessions[0].current, true);
  assert.equal(db.prepare('SELECT count(*) n FROM auth_codes').get().n, 0);
  assert.equal((await register(proof)).status, 400);
});

test('replacement, expiry and five failed entries invalidate a code', sqliteTest, async (t) => {
  const { db, call, challenge } = await fixture(t);
  const path = '/auth/registration-code';
  const first = await challenge(path);
  db.exec('UPDATE auth_codes SET issued_at = issued_at - 61000');
  const fresh = await challenge(path);
  const submit = proof => call('/auth/register', { ...profile, ...proof });
  assert.equal((await submit(first)).status, 400);
  assert.equal(db.prepare('SELECT attempts FROM auth_codes').get().attempts, 0);
  const wrong = { ...fresh, code: fresh.code === '11111111' ? '00000000' : '11111111' };
  for (let i = 0; i < 5; i++) assert.equal((await submit(wrong)).status, 400);
  assert.equal((await submit(fresh)).status, 400);
  db.exec('UPDATE auth_codes SET issued_at = issued_at - 61000');
  const last = await challenge(path);
  db.exec('UPDATE auth_codes SET expires_at = 0');
  assert.equal((await submit(last)).status, 400);
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 0);
});

test('recovery responds uniformly and resets only verified password accounts, once', sqliteTest, async (t) => {
  const { db, request, call, outbox, register, challenge } = await fixture(t);
  const first = await register();
  const second = sessionCookie(await call('/auth/login', profile));
  const other = sessionCookie(await request('/auth/register', { method: 'POST', body: { ...profile, email: 'old@cardly.test' } }));
  const forgot = '/auth/forgot-password';
  db.prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)').run('google', 'Олеся', 'oauth@cardly.test');
  for (const email of ['missing@cardly.test', 'oauth@cardly.test', 'old@cardly.test']) {
    await challenge(forgot, email);
    assert.equal(outbox.length, 1);
  }
  const code = await challenge(forgot);
  assert.equal(outbox.length, 2);
  assert.deepEqual(outbox.at(-1).to, [profile.email]);
  const loginKey = value => createHash('sha256').update('login:' + value).digest('hex');
  const emailKey = loginKey('email:' + profile.email);
  const ipKey = loginKey('ip:unknown');
  db.prepare('UPDATE auth_attempts SET window = ?, uses = 8 WHERE key_hash = ?')
    .run(Math.floor(Date.now() / 900_000), emailKey);
  assert.equal((await call('/auth/login', profile)).status, 429);
  const attempts = key => db.prepare('SELECT uses FROM auth_attempts WHERE key_hash = ?').get(key)?.uses;
  const ipAttempts = attempts(ipKey);
  const reset = (data = {}) => call('/auth/reset-password', { ...code, email: profile.email, newPassword, ...data });
  assert.equal((await reset({ newPassword: 'tiny' })).status, 400);
  assert.equal((await reset({ email: 'old@cardly.test' })).status, 400);
  assert.equal(attempts(emailKey), 8);
  const decks = cookie => request('/decks', { cookie });
  assert.equal((await decks(first)).status, 200);
  const responses = await Promise.all([reset(), reset()]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400]);
  assert.equal(attempts(emailKey), undefined);
  assert.equal(attempts(ipKey), ipAttempts);
  for (const response of responses) assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal((await reset()).status, 400);
  assert.equal((await decks(first)).status, 401);
  assert.equal((await decks(second)).status, 401);
  assert.equal((await decks(other)).status, 200);
  assert.equal((await call('/auth/login', profile)).status, 401);
  assert.equal((await call('/auth/login', { ...profile, password: newPassword })).status, 200);
});

test('legacy accounts can confirm only their own email and then recover it', sqliteTest, async (t) => {
  const { request, account, challenge, outbox, call } = await fixture(t);
  const cookie = sessionCookie(await request('/auth/register', { method: 'POST', body: profile }));
  const status = async () => (await call('/session', undefined, cookie, 'GET')).json();
  assert.equal((await status()).verificationPending, true);
  assert.equal((await (await request('/session', { cookie })).json()).verificationPending, false);
  assert.equal((await account(cookie)).emailVerified, false);
  const proof = await challenge('/account/verification-code', 'other@cardly.test', cookie);
  assert.deepEqual(outbox[0].to, [profile.email]);
  assert.equal((await call('/account/verify-email', proof)).status, 401);
  assert.equal((await call('/account/verify-email', proof, cookie)).status, 200);
  assert.equal((await account(cookie)).emailVerified, true);
  assert.equal((await status()).verificationPending, false);
  assert.equal((await call('/account/verify-email', proof, cookie)).status, 409);
  assert.equal((await call('/account/verification-code', {}, cookie)).status, 409);
  await challenge('/auth/forgot-password');
  assert.equal(outbox.length, 2);
});

test('changing the password rotates the current session and cancels other sessions and pending resets', sqliteTest, async (t) => {
  const { call, account, challenge, register } = await fixture(t);
  const first = await register();
  const second = sessionCookie(await call('/auth/login', profile));
  const proof = await challenge('/auth/forgot-password');
  const change = (body, cookie = first) => call('/account/password', body, cookie);
  const update = { currentPassword: profile.password, newPassword };
  assert.equal((await change({ ...update, currentPassword: 'ошибка' })).status, 400);
  assert.equal((await change({ ...update, newPassword: profile.password })).status, 400);
  assert.equal((await change({ ...update, newPassword: 'tiny' })).status, 400);
  assert.equal((await account(second)).sessions.length, 2);
  const next = sessionCookie(await change(update));
  assert.notEqual(next, first);
  assert.equal((await account(next)).sessions.length, 1);
  for (const cookie of [first, second]) assert.equal((await call('/account', undefined, cookie, 'GET')).status, 401);
  assert.equal((await call('/auth/reset-password', { ...proof, email: profile.email, newPassword: profile.password })).status, 400);
  assert.equal((await call('/auth/login', profile)).status, 401);
  assert.equal((await call('/auth/login', { ...profile, password: newPassword })).status, 200);
});

test('a user can manage only their own other sessions and stale tabs cannot save across accounts', sqliteTest, async (t) => {
  const { request, call, db, account, register } = await fixture(t);
  const first = await register();
  const browser = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0';
  const second = sessionCookie(await call('/auth/login', profile, undefined, 'POST', { headers: { 'User-Agent': browser } }));
  const third = sessionCookie(await call('/auth/login', profile));
  const another = await register({ ...profile, email: 'teacher@cardly.test' });
  const { sessions } = await account(first);
  assert.equal(sessions.length, 3);
  assert.equal(sessions[0].current, true);
  const windows = sessions.find(s => s.device === 'Chrome · Windows');
  assert.ok(windows);
  const secrets = db.prepare('SELECT token_hash FROM sessions').all();
  for (const row of secrets) assert.ok(!JSON.stringify(sessions).includes(row.token_hash));
  const revoke = id => call('/account/sessions/' + id, {}, first, 'DELETE');
  assert.equal((await revoke(sessions[0].id)).status, 404);
  assert.equal((await revoke((await account(another)).sessions[0].id)).status, 404);
  assert.equal((await revoke(windows.id)).status, 200);
  assert.equal((await call('/account', undefined, second, 'GET')).status, 401);
  assert.equal((await account(third)).sessions.length, 2);
  assert.equal((await revoke('others')).status, 200);
  assert.equal((await call('/account', undefined, third, 'GET')).status, 401);
  assert.equal((await account(first)).sessions.length, 1);
  const { draftScope } = await (await request('/session', { cookie: first })).json();
  const headers = { 'X-Cardly-Account': draftScope };
  const body = { id: randomUUID(), name: 'Группа' };
  assert.equal((await call('/groups', body, another, 'POST', { headers })).status, 401);
  assert.equal((await call('/auth/logout', {}, another, 'POST', { headers })).status, 401);
  assert.equal((await account(another)).sessions.length, 1);
  assert.equal((await call('/groups', body, first, 'POST', { headers })).status, 201);
});

test('email configuration, delivery failures and daily cap never silently bypass verification', sqliteTest, async (t) => {
  const { call, request, db, outbox, mail } = await fixture(t);
  const settings = async options => (await request('/session', options)).json();
  assert.equal((await settings()).mail, 'off');
  assert.equal((await settings({ env })).mail, 'email');
  const partial = { RESEND_API_KEY: 'test-only' };
  assert.equal((await settings({ env: partial })).mail, 'unavailable');
  const path = '/auth/registration-code';
  const email = profile.email;
  assert.equal((await request(path, { method: 'POST', body: { email } })).status, 503);
  assert.equal((await call('/auth/register', profile, undefined, 'POST', { env: partial })).status, 503);
  assert.equal((await call(path, { email }, undefined, 'POST', { site: 'http://cardly.test' })).status, 403);
  assert.equal((await call(path, { email }, undefined, 'POST', { headers: { Origin: 'https://other.test' } })).status, 403);
  assert.equal((await call(path, { email: 'bad' })).status, 400);
  assert.equal((await call(path, { email, extra: 'x'.repeat(4200) })).status, 413);
  assert.equal(mail.mock.callCount(), 0);
  const logs = t.mock.method(console, 'warn', () => {});
  mail.mock.mockImplementationOnce(async () => new Response('unavailable', { status: 503 }));
  assert.equal((await call(path, { email })).status, 502);
  assert.equal(logs.mock.callCount(), 1);
  assert.equal(db.prepare('SELECT count(*) n FROM auth_codes').get().n, 0);
  assert.equal((await call(path, { email })).status, 200);
  assert.equal(outbox.length, 1);
  db.exec('UPDATE auth_mail_quota SET uses = 80');
  const address = 'other@cardly.test';
  assert.equal((await call(path, { email: address })).status, 429);
  assert.equal(mail.mock.callCount(), 2);
  assert.equal((await call('/auth/register', { ...profile, email: address })).status, 400);
  db.exec('UPDATE auth_mail_quota SET day = day - 1');
  assert.equal((await call(path, { email: address })).status, 200);
  assert.equal(db.prepare('SELECT uses FROM auth_mail_quota').get().uses, 1);
  assert.equal(outbox.length, 2);
});

test('console delivery only enables email verification on loopback with the local mail flag', sqliteTest, async (t) => {
  const { request } = await workerApp(t);
  const local = 'http://127.0.0.1:8787';
  const localMail = { CARDLY_LOCAL_MAIL: 'enabled' };
  const info = t.mock.method(console, 'info', () => {});
  const code = (site, env) => request('/auth/registration-code', { site, env, method: 'POST', body: { email: profile.email } });
  assert.equal((await code('https://cardly.test', localMail)).status, 503);
  assert.equal((await code(local)).status, 503);
  assert.equal(info.mock.callCount(), 0);
  const result = await code(local, localMail);
  const { challenge } = await result.json();
  assert.equal(info.mock.callCount(), 1);
  const otp = info.mock.calls[0].arguments.at(-1);
  assert.match(otp, /^\d{8}$/);
  const registered = await request('/auth/register', { method: 'POST', site: local, env: localMail, body: { ...profile, challenge, code: otp } });
  assert.equal(registered.status, 201);
  assert.doesNotMatch(registered.headers.get('Set-Cookie'), /;\s*Secure/i);
  const infoLocal = await (await request('/account', { site: local, env: localMail, cookie: sessionCookie(registered) })).json();
  assert.equal(infoLocal.provider, 'password');
  assert.equal(infoLocal.emailVerified, true);
});

test('migration preserves active sessions, memberships and access for existing users', sqliteTest, async (t) => {
  const token = 'b'.repeat(64);
  const cookie = 'cardly_session=' + token;
  const { db, request } = await workerApp(t, (db, file) => {
    if (file !== '0012_account_security.sql') return;
    db.exec(`INSERT INTO users (id,email,name) VALUES
      ('first','one@cardly.test','First'), ('second','two@cardly.test','Second');
      INSERT INTO study_groups (id,owner_id,name,invite_token) VALUES ('group','first','Group','old');
      INSERT INTO group_members (group_id,user_id) VALUES ('group','second');`);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(createHash('sha256').update(token).digest('hex'), 'first', Date.now() + 300_000);
  });
  const { sessions } = await (await request('/account', { cookie })).json();
  assert.match(sessions[0].id, /^[a-f0-9]{32}$/);
  assert.equal(sessions[0].current, true);
  const { members } = await (await request('/groups/group', { cookie })).json();
  assert.match(members[1].membershipId, /^[a-f0-9]{32}$/);
  assert.equal((await request('/groups/group/members/' + members[1].membershipId, { method: 'DELETE', cookie, body: {} })).status, 200);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('a password revision changed during login cannot issue a session for the old revision', sqliteTest, async (t) => {
  const { db, request } = await workerApp(t);
  const cookie = sessionCookie(await request('/auth/register', { method: 'POST', body: profile }));
  // Interleave a committed password change after credential verification and before session creation.
  const prepare = db.prepare.bind(db);
  let changed = false;
  t.mock.method(db, 'prepare', sql => {
    if (!changed && sql.startsWith('INSERT INTO sessions')) {
      changed = true;
      prepare('UPDATE users SET password_hash = ? WHERE email = ?').run('changed-revision', profile.email);
    }
    return prepare(sql);
  });
  const pending = await request('/auth/login', { method: 'POST', body: profile });
  assert.equal(changed, true);
  assert.equal(pending.status, 401);
  assert.equal(pending.headers.get('Set-Cookie'), null);
  assert.equal((await request('/decks', { cookie })).status, 401);
  assert.equal(prepare('SELECT count(*) n FROM sessions').get().n, 0);
});
