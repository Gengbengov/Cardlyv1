import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { sessionCookie, sqliteTest, workerApp } from './worker-fixture.mjs';

const credentials = { name: 'Ученица', email: 'learner@cardly.test', password: 'Синий маяк возле тихого моря' };

test('email registration and sign-in rotate sessions and preserve the account identity', sqliteTest, async (t) => {
  const { db, request } = await workerApp(t);

  const legacyToken = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run('google-user', credentials.email, 'Вход через Google');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update(legacyToken).digest('hex'),
    'google-user', Date.now() + 60_000);

  const created = await request('/auth/register', { method: 'POST', body: { ...credentials, email: '  Learner@CARDLY.TEST  ' } });
  assert.equal(created.status, 201);
  assert.match(created.headers.get('Set-Cookie'), /;\s*Secure/i);
  assert.equal(created.headers.get('Cache-Control'), 'no-store');
  const first = sessionCookie(created);

  const account = db.prepare('SELECT id, email, password_hash AS hash FROM users WHERE password_hash IS NOT NULL').get();
  assert.match(account.id, /^password-/);
  assert.equal(account.email, credentials.email);
  assert.match(account.hash, /^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.ok(!account.hash.includes(credentials.password));
  const token = first.split('=')[1];
  assert.equal(db.prepare('SELECT token_hash FROM sessions WHERE user_id = ?').get(account.id).token_hash,
    createHash('sha256').update(token).digest('hex'));

  const session = await request('/session', { cookie: first });
  const profile = await session.json();
  assert.deepEqual(profile.user, { name: credentials.name, email: credentials.email });
  assert.match(profile.draftScope, /^[a-f0-9]{64}$/);
  const googleSession = await request('/session', { cookie: 'cardly_session=' + legacyToken });
  const googleProfile = await googleSession.json();
  assert.equal(googleProfile.user.name, 'Вход через Google');
  assert.notEqual(profile.draftScope, googleProfile.draftScope);
  assert.equal(db.prepare('SELECT password_hash FROM users WHERE id = ?').get('google-user').password_hash, null);

  const duplicate = await request('/auth/register', { method: 'POST', body: {
    ...credentials, email: credentials.email.toUpperCase(), password: 'Красивый фонарь освещает дорогу домой',
  } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.headers.get('Set-Cookie'), null);
  assert.equal(db.prepare('SELECT password_hash FROM users WHERE id = ?').get(account.id).password_hash, account.hash);

  const wrong = await request('/auth/login', { method: 'POST', body: { ...credentials, password: 'wrong password' } });
  const missing = await request('/auth/login', { method: 'POST', body: { ...credentials, email: 'missing@cardly.test' } });
  assert.equal(wrong.status, 401);
  assert.equal(missing.status, 401);
  assert.deepEqual(await wrong.json(), await missing.json());
  assert.equal(wrong.headers.get('Set-Cookie'), null);

  const login = await request('/auth/login', { method: 'POST', cookie: first, body: { ...credentials,
    email: credentials.email.toUpperCase(), password: credentials.password.normalize('NFD'),
  } });
  assert.equal(login.status, 200);
  const next = sessionCookie(login);
  assert.notEqual(next, first);
  assert.equal((await (await request('/session', { cookie: next })).json()).draftScope, profile.draftScope);
  assert.equal((await request('/decks', { cookie: first })).status, 401);
  assert.equal((await request('/decks', { cookie: next })).status, 200);

  assert.equal((await request('/auth/logout', { method: 'POST', body: {}, cookie: next })).status, 200);
  assert.equal((await request('/decks', { cookie: next })).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?').get(account.id).count, 0);
});

test('registered accounts have separate libraries and learning progress', sqliteTest, async (t) => {
  const { db, request } = await workerApp(t);
  const first = sessionCookie(await request('/auth/register', { method: 'POST', body: credentials }));
  const second = sessionCookie(await request('/auth/register', { method: 'POST', body: {
    ...credentials, email: 'second@cardly.test', name: 'Другой ученик',
  } }));
  const hashes = db.prepare('SELECT password_hash FROM users').all();
  assert.notEqual(hashes[0].password_hash, hashes[1].password_hash);

  const deck = { id: randomUUID(), title: 'Личный набор', description: '', cards: [{ term: 'family', definition: 'семья' }] };
  const created = await request('/decks', { method: 'POST', body: deck, cookie: first });
  assert.equal(created.status, 201);
  assert.deepEqual((await (await request('/decks', { cookie: first })).json()).decks.map(({ id }) => id), [deck.id]);
  assert.deepEqual((await (await request('/decks', { cookie: second })).json()).decks, []);
  assert.equal((await request('/decks/' + deck.id, { cookie: second })).status, 404);
  const update = await request('/decks/' + deck.id, { method: 'PUT', body: { ...deck, revision: 1 }, cookie: second });
  assert.equal(update.status, 404);

  const saved = await request('/learning-path/a1/family', { method: 'PUT', body: { known: 11, total: 20 }, cookie: first });
  assert.equal(saved.status, 200);
  const one = await request('/learning-path/a1', { cookie: first });
  const two = await request('/learning-path/a1', { cookie: second });
  assert.deepEqual((await one.json()).progress, [{ lessonId: 'family', bestScore: 11 }]);
  assert.deepEqual((await two.json()).progress, []);
  for (const path of ['/decks', '/groups', '/learning-path/a1', '/images/photos/' + randomUUID()]) {
    assert.equal((await request(path)).status, 401, path);
  }
});

test('password routes reject invalid input and limit repeated attempts', sqliteTest, async (t) => {
  const { db, request } = await workerApp(t);
  const badRegister = (body, options = {}) => request('/auth/register', { method: 'POST', body, ...options });
  assert.equal((await badRegister({ ...credentials, password: 'tiny' })).status, 400);
  assert.equal((await badRegister({ ...credentials, email: 'not-an-address' })).status, 400);
  assert.equal((await badRegister({ ...credentials, name: '' })).status, 400);
  assert.equal((await badRegister(credentials, { headers: { Origin: 'https://another.test' } })).status, 403);
  assert.equal((await badRegister(credentials, { site: 'http://cardly.test' })).status, 403);
  assert.equal((await badRegister({ ...credentials, extra: 'x'.repeat(4100) })).status, 413);

  const key = (kind, value) => createHash('sha256').update('login:' + kind + ':' + value).digest('hex');
  const window = Math.floor(Date.now() / (15 * 60 * 1000));
  const seed = db.prepare('INSERT INTO auth_attempts (key_hash, window, uses) VALUES (?, ?, ?)');
  seed.run(key('email', credentials.email), window, 8);
  seed.run(key('ip', '192.0.2.1'), window, 60);
  const throttled = await request('/auth/login', { method: 'POST', body: credentials, headers: { 'CF-Connecting-IP': '192.0.2.2' } });
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get('Retry-After')) > 0);
  const ipLimited = await request('/auth/login', { method: 'POST', body: { ...credentials, email: 'another@cardly.test' },
    headers: { 'CF-Connecting-IP': '192.0.2.1' },
  });
  assert.equal(ipLimited.status, 429);
  assert.equal(db.prepare('SELECT uses FROM auth_attempts WHERE key_hash = ?').get(key('email', 'another@cardly.test')), undefined);
});

test('the retired shared login and its existing sessions are unavailable on every host', sqliteTest, async (t) => {
  const { db, request } = await workerApp(t);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run('local-development', 'old@cardly.test', 'Old');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(createHash('sha256').update(token).digest('hex'), 'local-development', Date.now() + 60_000);
  const env = { CARDLY_LOCAL_MAIL: 'enabled', CARDLY_LOCAL_AUTH: 'enabled' };
  for (const site of ['http://127.0.0.1:8787', 'http://localhost:8787', 'https://cardly.test']) {
    const response = await request('/auth/local', { method: 'POST', body: {}, site, env });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Set-Cookie'), null);
    const options = { site, env, cookie: 'cardly_session=' + token };
    const session = await (await request('/session', options)).json();
    assert.equal('localAuth' in session, false);
    assert.equal(session.user, null);
    assert.equal(session.draftScope, null);
    assert.equal((await request('/decks', options)).status, 401);
  }
});

test('Google OAuth verifies the provider identity and keeps invitation and account boundaries', sqliteTest, async (t) => {
  const { request } = await workerApp(t);
  const env = { GOOGLE_CLIENT_ID: 'test.client', GOOGLE_CLIENT_SECRET: 'test-only' };
  const invite = randomBytes(32).toString('hex');
  const profile = { sub: 'google-identity', email: credentials.email, email_verified: true, name: 'Ученик Google' };
  const passwordCookie = sessionCookie(await request('/auth/register', { method: 'POST', body: credentials }));
  const exchanges = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      exchanges.push(init.body);
      return Response.json({ access_token: 'test-code-exchange' });
    }
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
    assert.equal(init.headers.Authorization, 'Bearer test-code-exchange');
    return Response.json(profile);
  });
  async function oauth(mode, cancel = false) {
    const begin = await request('/auth/google?mode=' + mode + '&invite=' + invite, { env });
    const redirect = new URL(begin.headers.get('Location'));
    assert.equal(redirect.origin, 'https://accounts.google.com');
    const params = redirect.searchParams;
    assert.equal(params.get('client_id'), env.GOOGLE_CLIENT_ID);
    assert.equal(params.get('code_challenge_method'), 'S256');
    const cookie = begin.headers.get('Set-Cookie').split(';')[0];
    const state = cancel ? 'invalid' : params.get('state');
    const result = await request('/auth/google/callback?state=' + state + '&code=test', { cookie, env });
    if (!cancel) {
      const exchange = exchanges.at(-1);
      assert.equal(exchange.get('redirect_uri'), params.get('redirect_uri'));
      assert.equal(createHash('sha256').update(exchange.get('code_verifier')).digest('base64url'), params.get('code_challenge'));
    }
    assert.equal(result.status, 302);
    const cookies = result.headers.getSetCookie();
    assert.ok(cookies.some(value => value.startsWith('cardly_oauth=') && value.includes('Max-Age=0')));
    return { redirect: result.headers.get('Location'), session: cookies.find(value => value.startsWith('cardly_session='))?.split(';')[0] };
  }
  const destination = '#/join/' + invite;
  assert.equal((await oauth('login', true)).redirect, '/?auth=cancelled' + destination);
  assert.equal(exchanges.length, 0);
  assert.equal((await oauth('login')).redirect, '/?auth=missing' + destination);
  profile.email_verified = false;
  const refused = await oauth('register');
  assert.equal(refused.redirect, '/?auth=provider' + destination);
  assert.equal(refused.session, undefined);
  profile.email_verified = true;
  const registered = await oauth('register');
  assert.equal(registered.redirect, '/' + destination);
  const session = async cookie => (await request('/session', { cookie })).json();
  assert.notEqual((await session(registered.session)).draftScope, (await session(passwordCookie)).draftScope);
  const info = await (await request('/account', { cookie: registered.session })).json();
  assert.equal(info.provider, 'google');
  assert.equal(info.emailVerified, true);
  assert.equal((await request('/account/password', { method: 'POST', cookie: registered.session, body: {} })).status, 403);
  profile.email = 'updated@cardly.test';
  const login = await oauth('login');
  assert.equal((await session(login.session)).user.email, profile.email);
  assert.equal((await session(login.session)).draftScope, (await session(registered.session)).draftScope);
  assert.equal((await session(passwordCookie)).user.email, credentials.email);
});
