import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';
import { sessionCookie, sqliteTest, workerApp } from './worker-fixture.mjs';

const hour = 3600000;
const credentials = { email: 'owner@cardly.test', name: 'Owner', password: 'Длинный пароль для теста' };
const post = body => ({ method: 'POST', body });
const all = post({ email: '', page: 1 });

function login(db, id, at = Date.now()) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, authenticated_at) VALUES (?, ?, ?, ?)')
    .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 24 * hour, at);
  return 'cardly_session=' + token;
}

async function setup(t) {
  const { request, db } = await workerApp(t);
  db.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run('owner', credentials.email, 'Owner');
  db.prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)')
    .run('other', credentials.email, '<Test>', 'private-hash');
  const owner = login(db, 'owner');
  const other = login(db, 'other');
  const { draftScope } = await (await request('/session', { cookie: owner })).json();
  const env = { CARDLY_ADMIN_ACCOUNT: draftScope };
  const admin = (path, options) => request('/admin/' + path, { cookie: owner, env, ...options });
  return { request, db, owner, other, env, admin };
}

test('admin access is opt-in, tied to the server account and checked on every request', sqliteTest, async t => {
  const { request, env, owner, other, admin } = await setup(t);
  const session = async (cookie, env) => (await request('/session', { cookie, env })).json();
  assert.equal((await session(owner, env)).isAdmin, true);
  assert.equal((await session(owner)).isAdmin, undefined);
  assert.equal((await session(other, env)).isAdmin, undefined);
  assert.equal((await session(undefined, env)).isAdmin, undefined);
  for (const [path, options] of [['overview', {}], ['users', all], ['revoke-sessions', post({ id: 'other' })]]) {
    const call = overrides => admin(path, { ...options, ...overrides });
    assert.equal((await call({ cookie: undefined })).status, 401);
    assert.equal((await call({ env: {} })).status, 404);
    assert.equal((await call({ env: { CARDLY_ADMIN_ACCOUNT: credentials.email } })).status, 404);
    assert.equal((await call({ cookie: other })).status, 404);
    assert.equal((await call({ cookie: other, headers: { 'X-Cardly-Account': env.CARDLY_ADMIN_ACCOUNT } })).status, 401);
    assert.equal((await call({ site: 'http://cardly.test' })).status, 403);
    assert.equal((await call({})).status, 200);
    assert.equal((await call({ env: {} })).status, 404);
  }
});

test('existing sessions survive the migration, but admin actions need a new login and expire in one hour', sqliteTest, async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let legacy;
  const { request, db } = await workerApp(t, (db, file) => {
    if (file !== '0016_admin.sql') return;
    db.exec("INSERT INTO users (id, name, email) VALUES ('prior', 'Prior', 'prior@cardly.test')");
    const token = randomBytes(32).toString('hex');
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, 'prior', ?)")
      .run(createHash('sha256').update(token).digest('hex'), now + 24 * hour);
    legacy = 'cardly_session=' + token;
  });
  const envFor = async cookie => ({ CARDLY_ADMIN_ACCOUNT: (await (await request('/session', { cookie })).json()).draftScope });
  assert.equal((await request('/account', { cookie: legacy })).status, 200);
  assert.equal((await request('/admin/overview', { cookie: legacy, env: await envFor(legacy) })).status, 403);
  const cookie = sessionCookie(await request('/auth/register', post(credentials)));
  const env = await envFor(cookie);
  const read = () => request('/admin/users', { cookie, env, ...all });
  const { users } = await (await read()).json();
  assert.equal(users[0].registeredAt, now);
  assert.equal(users[1].registeredAt, null);
  now += hour - 1;
  assert.equal((await read()).status, 200);
  now++;
  assert.equal((await read()).status, 403);
  assert.equal((await request('/admin/revoke-sessions', { cookie, env, ...post({ id: 'prior' }) })).status, 403);
  assert.equal((await request('/decks', { cookie })).status, 200);
  const fresh = sessionCookie(await request('/auth/login', post(credentials)));
  assert.equal((await request('/admin/overview', { cookie: fresh, env })).status, 200);
  db.prepare('DELETE FROM sessions WHERE user_id <> ?').run('prior');
  assert.equal((await request('/admin/overview', { cookie: fresh, env })).status, 401);
});

test('the admin directory is paged, excludes the retired account and searches email literally', sqliteTest, async t => {
  const { db, admin } = await setup(t);
  const insert = db.prepare('INSERT INTO users (id, email, name, registered_at) VALUES (?, ?, ?, ?)');
  insert.run('local-development', 'old@cardly.test', 'Old', Date.now());
  for (let i = 0; i < 19; i++) insert.run('id' + i, 'test_' + i + '@cardly.test', 'User', 100);
  const first = await admin('users', all);
  assert.equal(first.headers.get('Cache-Control'), 'no-store');
  const one = await first.json();
  const two = await (await admin('users', post({ email: '', page: 2 }))).json();
  assert.equal(one.hasMore, true);
  assert.equal(one.users.length, 20);
  assert.equal(two.hasMore, false);
  assert.equal(two.users.length, 1);
  assert.equal(new Set([...one.users, ...two.users].map(user => user.id)).size, 21);
  const lookup = async email => (await (await admin('users', post({ email, page: 1 }))).json()).users;
  assert.deepEqual(await lookup('old@'), []);
  assert.deepEqual(await lookup('%'), []);
  assert.equal((await lookup('TEST_1@'))[0].id, 'id1');
  for (const body of [{}, null, { page: 1, email: 1 }, { email: 'a'.repeat(255), page: 1 },
    ...[0, -1, 1.2, '1', 100001].map(page => ({ email: '', page }))]) {
    assert.equal((await admin('users', post(body))).status, 400);
  }
});

test('owner sees weekly activity and a limited directory with no card content or authentication data', sqliteTest, async t => {
  const { env, db, admin } = await setup(t);
  const now = Date.now();
  db.exec(`INSERT INTO decks (id,owner_id,title,description,cards_json,card_count,updated_at)
    VALUES ('deck','other','Private deck','','[{"term":"private term"}]',1,123);
    INSERT INTO study_groups VALUES ('group','other','Private group','private token')`);
  const activity = db.prepare('INSERT INTO study_activity VALUES (?, ?, ?, ?, ?, 1, 1)');
  activity.run('owner', randomUUID(), 'receipt', 'hash', now);
  activity.run('other', randomUUID(), 'receipt', 'hash', now - 8 * 24 * hour);
  db.prepare("INSERT INTO study_runs (id, deck_id, revision, known, total, completed_at, learner_id) VALUES (?, 'deck', 1, 1, 1, ?, 'owner')")
    .run(randomUUID(), now - hour);
  const response = await admin('overview');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const { remainingMs, ...stats } = await response.json();
  assert.deepEqual(stats, { users: 2, groups: 1, decks: 1, learners: 1, workouts: 2 });
  assert.ok(remainingMs > 0 && remainingMs <= hour);
  const list = await (await admin('users', all)).json();
  assert.deepEqual(list.users[0], {
    id: 'other', self: false, email: credentials.email, name: '<Test>', verified: false,
    decks: 1, sessions: 1, provider: 'password', registeredAt: null,
  });
  assert.equal(list.users[1].self, true);
  assert.equal(list.users[1].provider, 'google');
  assert.equal(list.users[1].verified, true);
  const { renderAccount, renderPanel } = await loadModule('tests/admin-fixture.tsx');
  assert.doesNotMatch(renderAccount(false, env.CARDLY_ADMIN_ACCOUNT), /#\/admin/);
  const account = renderAccount(true, env.CARDLY_ADMIN_ACCOUNT);
  assert.match(account, /#\/admin/);
  assert.ok(account.includes(env.CARDLY_ADMIN_ACCOUNT));
  const panel = renderPanel(stats, list);
  assert.match(panel, /&lt;Test&gt;/);
  assert.match(panel, /Мои сеансы/);
  assert.equal(panel.match(/<dialog/g)?.length, 1);
  assert.match(renderPanel(stats, { users: [] }), /Пользователи не найдены/);
});

test('session revocation requires same origin, only affects another account and preserves its work', sqliteTest, async t => {
  const { db, owner, other, request, admin } = await setup(t);
  const second = login(db, 'other');
  const revoke = (id, headers) => admin('revoke-sessions', { ...post({ id }), headers });
  db.exec("INSERT INTO study_groups VALUES ('group','other','Work','invite')");
  assert.equal((await revoke('other', { Origin: 'https://other.test' })).status, 403);
  for (const id of ['owner', '', 'local-development', null]) assert.equal((await revoke(id)).status, 400);
  assert.equal((await request('/account', { cookie: other })).status, 200);
  assert.deepEqual(await (await revoke('other')).json(), { revoked: 2 });
  assert.equal((await revoke('other')).status, 409);
  for (const cookie of [other, second]) assert.equal((await request('/account', { cookie })).status, 401);
  assert.equal((await request('/account', { cookie: owner })).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM study_groups').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
});
