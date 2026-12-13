import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { workerApp, sessionCookie, sqliteTest } from './worker-fixture.mjs';

const cards = [{ term: 'recall', definition: 'вспоминать' }, { term: 'notice', definition: 'замечать' }];

async function library(t) {
  const { db, request } = await workerApp(t);
  const cookie = sessionCookie(await request('/auth/register', { method: 'POST', body: {
    name: 'Владелец', email: 'owner@cardly.test', password: 'Знакомые слова для тренировки',
  } }));
  function call(path, method = 'GET', body) {
    return request(path, { method, body, cookie });
  }
  const deck = { id: randomUUID(), title: 'Глаголы', description: '', cards };
  const path = '/decks/' + deck.id;
  return { db, request, call, deck, path };
}

test('existing scores are preserved when migrating decks with multiple revisions', sqliteTest, async (t) => {
  const token = randomBytes(32).toString('hex');
  const { request } = await workerApp(t, (db, file) => {
    if (file !== '0011_deck_card_revisions.sql') return;
    db.exec(`
      INSERT INTO users (id, email, name) VALUES ('prior-owner', 'prior@cardly.test', 'Ученик');
      INSERT INTO decks (id, owner_id, title, description, cards_json, card_count, revision, updated_at)
        VALUES ('prior', 'prior-owner', 'Мой первый набор', '', '[{"term":"a","definition":"б"}]', 1, 8, 10);
      INSERT INTO study_runs (id, learner_id, deck_id, revision, known, total, completed_at)
        VALUES ('past', 'prior-owner', 'prior', 8, 1, 1, 11);
    `);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(createHash('sha256').update(token).digest('hex'), 'prior-owner', Date.now() + 60_000);
  });
  const current = await (await request('/decks/prior', { cookie: 'cardly_session=' + token })).json();
  assert.deepEqual([current.revision, current.cardsRevision, current.known], [8, 8, 1]);
});

test('repeated saves and renames preserve scores, card changes start a new revision', sqliteTest, async (t) => {
  const { call, deck, path } = await library(t);
  const get = async () => (await call(path)).json();
  const put = (changes) => call(path, 'PUT', { ...deck, revision: 1, ...changes });
  const study = (changes) => call(path + '/study', 'POST', { id: randomUUID(), known: 1, total: 2, revision: 1, ...changes });
  assert.equal((await call('/decks', 'POST', deck)).status, 201);
  assert.equal((await study()).status, 200);
  assert.equal((await put({})).status, 200);
  assert.equal((await get()).revision, 1);
  assert.equal((await put({ title: 'Полезные глаголы' })).status, 200);
  const renamed = await get();
  assert.deepEqual([renamed.known, renamed.cardsRevision, renamed.revision], [1, 1, 2]);
  assert.equal((await put({ description: 'Старый черновик' })).status, 409);
  assert.equal((await study()).status, 200);
  const run = { revision: 2, id: randomUUID() };
  assert.equal((await study(run)).status, 200);
  assert.equal((await study(run)).status, 200);
  assert.equal((await put({ revision: 2, cards: cards.slice(1) })).status, 200);
  const changed = await get();
  assert.deepEqual([changed.known, changed.cardsRevision, changed.revision], [null, 3, 3]);
  assert.equal((await study({ revision: 2, total: 1 })).status, 409);
  const { runs } = await (await call(path + '/study')).json();
  assert.equal(runs.length, 3);
  assert.ok(runs.every(({ revision }) => revision === 1));
  assert.equal((await study({ revision: 3, total: 1 })).status, 200);
  assert.equal((await get()).known, 1);
});

test('only the owner can delete the current revision, including group links and scores', sqliteTest, async (t) => {
  const { call, db, request, deck, path } = await library(t);
  const groupId = randomUUID();
  assert.equal((await call('/decks', 'POST', deck)).status, 201);
  assert.equal((await call('/groups', 'POST', { id: groupId, name: 'Наша группа' })).status, 201);
  const groupPath = '/groups/' + groupId;
  assert.equal((await call(groupPath + '/decks', 'POST', { deckId: deck.id })).status, 200);
  const { inviteToken } = await (await call(groupPath)).json();
  const cookie = sessionCookie(await request('/auth/register', { method: 'POST', body: {
    name: 'Участник', email: 'member@cardly.test', password: 'Вспоминаем слова на уроке',
  } }));
  const member = (path, method, body) => request(path, { method, body, cookie });
  assert.equal((await member('/groups/join', 'POST', { token: inviteToken })).status, 200);
  assert.equal((await (await member(path)).json()).canEdit, false);
  assert.equal((await member(path + '/study', 'POST', { revision: 1, known: 1, id: randomUUID() })).status, 200);
  assert.equal((await member(path, 'DELETE', { revision: 1 })).status, 404);
  assert.equal((await call(path, 'DELETE', {})).status, 400);
  assert.equal((await call(path, 'DELETE', { revision: 2 })).status, 409);
  assert.equal((await call(path)).status, 200);
  assert.equal((await call(path, 'DELETE', { revision: 1 })).status, 200);
  assert.equal((await call(path)).status, 404);
  assert.deepEqual((await (await call(groupPath)).json()).decks, []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM study_runs').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM group_members').get().n, 1);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('pagination is stable when timestamps tie and preview only contains the newest pair', sqliteTest, async (t) => {
  const { call, db, deck } = await library(t);
  const ids = Array.from({ length: 62 }, () => randomUUID()).sort().reverse();
  for (const [index, id] of ids.entries()) {
    const updated = { ...deck, id, cards: [{ term: 'Слово ' + index, definition: 'Перевод ' + index }, ...cards] };
    assert.equal((await call('/decks', 'POST', updated)).status, 201);
  }
  db.exec('UPDATE decks SET updated_at = 1800000000000');
  const plain = await (await call('/decks')).json();
  assert.ok(!plain.preview);
  const first = await (await call('/decks?preview=1')).json();
  assert.deepEqual(first.decks, plain.decks);
  assert.deepEqual(first.preview, { term: 'Слово 0', definition: 'Перевод 0' });
  assert.ok(first.decks.every((deck) => !('preview' in deck) && !('cards' in deck)));
  const next = async (cursor) => (await call('/decks?preview=1&cursor=' + encodeURIComponent(cursor))).json();
  const second = await next(first.cursor);
  const last = await next(second.cursor);
  assert.ok(!second.preview && !last.preview);
  assert.deepEqual([first.decks.length, second.decks.length, last.decks.length], [30, 30, 2]);
  assert.deepEqual([...first.decks, ...second.decks, ...last.decks].map((deck) => deck.id), ids);
  assert.equal(last.cursor, null);
  assert.equal((await call('/decks?cursor=broken')).status, 400);
});

test('daily review and lesson submissions schedule incorrect answers once, even on retry', sqliteTest, async (t) => {
  const { call, db } = await library(t);
  const daily = '/learning-path/a1/daily';
  const initial = await (await call(daily)).json();
  assert.equal(initial.cards.length, 5);
  assert.ok(initial.cards.every(({ isNew }) => isNew));
  const answers = initial.cards.map(({ term }, index) => ({ term, correct: index > 0 }));
  const day = 86_400_000;
  const test = { answers, id: randomUUID() };
  const start = Date.now();
  assert.equal((await call('/learning-path/a1/family', 'PUT', { known: 4, total: 20, test })).status, 200);
  const end = Date.now();
  const progress = () => db.prepare('SELECT term, correct, due_at FROM learning_path_word_progress ORDER BY term').all();
  const saved = progress();
  assert.equal(saved.length, 20);
  assert.equal(saved.filter(({ correct }) => !correct).length, 16);
  for (const { correct, due_at } of saved) {
    const delay = (correct ? 3 : 1) * day;
    assert.ok(due_at >= start + delay && due_at <= end + delay);
  }
  assert.equal((await call('/learning-path/a1/family', 'PUT', { known: 4, total: 20, test })).status, 200);
  assert.deepEqual(progress(), saved);
  db.prepare('UPDATE learning_path_word_progress SET due_at = 0 WHERE term = ?').run(initial.cards[0].term);
  const next = await (await call(daily)).json();
  assert.deepEqual(next.cards[0], { ...initial.cards[0], isNew: false });
  assert.equal(next.cards.filter(({ isNew }) => isNew).length, 4);
  const update = { id: randomUUID(), answers: next.cards.map(({ term }) => ({ term, correct: true })) };
  assert.equal((await call(daily, 'POST', update)).status, 200);
  const reviewed = progress();
  assert.equal(reviewed.length, 24);
  assert.equal(reviewed.filter(({ correct }) => correct).length, 9);
  assert.equal((await call(daily, 'POST', update)).status, 200);
  assert.deepEqual(progress(), reviewed);
  assert.equal((await call(daily, 'POST', { id: randomUUID(), answers: [...answers, ...answers] })).status, 400);
});

test('leaving or deleting a group keeps the original deck and per-learner history', sqliteTest, async (t) => {
  const { call, db, request, deck, path } = await library(t);
  const groupId = randomUUID();
  const groupPath = '/groups/' + groupId;
  await call('/decks', 'POST', deck);
  await call('/groups', 'POST', { id: groupId, name: 'Семинар' });
  await call(groupPath + '/decks', 'POST', { deckId: deck.id });
  const { inviteToken } = await (await call(groupPath)).json();
  const cookie = sessionCookie(await request('/auth/register', { method: 'POST', body: {
    name: 'Ученик', email: 'student@cardly.test', password: 'Пять слов по дороге в школу',
  } }));
  const member = (path, method, body) => request(path, { method, body, cookie });
  const join = () => member('/groups/join', 'POST', { token: inviteToken });
  assert.equal((await join()).status, 200);
  assert.equal((await member(groupPath, 'DELETE', {})).status, 404);
  assert.equal((await call(groupPath + '/membership', 'DELETE', {})).status, 404);
  assert.equal((await member(path + '/study', 'POST', { id: randomUUID(), known: 1, revision: 1 })).status, 200);
  assert.equal((await member(groupPath + '/membership', 'DELETE', {})).status, 200);
  assert.equal((await member(groupPath)).status, 404);
  assert.equal((await member(path)).status, 404);
  assert.equal((await join()).status, 200);
  assert.equal((await (await member(path)).json()).known, 1);
  assert.equal((await call(groupPath, 'DELETE', {})).status, 200);
  assert.equal((await member(path)).status, 404);
  assert.equal((await join()).status, 404);
  assert.equal((await call(path)).status, 200);
  assert.equal((await (await call(path)).json()).known, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM study_runs').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM group_decks').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM group_members').get().n, 0);
});

test('only the owner can revoke membership and removal replaces the group invitation', sqliteTest, async (t) => {
  const { call, request, deck, path } = await library(t);
  const groupId = randomUUID();
  const group = '/groups/' + groupId;
  await call('/decks', 'POST', deck);
  await call('/groups', 'POST', { id: groupId, name: 'Класс' });
  await call(group + '/decks', 'POST', { deckId: deck.id });
  const ownerView = async () => (await call(group)).json();
  const { inviteToken: token } = await ownerView();
  const cookie = sessionCookie(await request('/auth/register', { method: 'POST', body: {
    name: 'Мария', email: 'mary@cardly.test', password: 'Учиться всегда интересно',
  } }));
  const member = (path, method, body) => request(path, { method, body, cookie });
  assert.equal((await member('/groups/join', 'POST', { token })).status, 200);
  const view = await (await member(group)).json();
  assert.equal(view.inviteToken, null);
  assert.deepEqual(view.members.map(m => m.membershipId), [undefined, undefined]);
  const { members } = await ownerView();
  assert.equal(members[0].membershipId, undefined);
  assert.ok(members[1].membershipId);
  const revoke = group + '/members/' + members[1].membershipId;
  assert.equal((await member(revoke, 'DELETE', {})).status, 404);
  assert.equal((await member(group + '/invite', 'POST', {})).status, 404);
  assert.equal((await ownerView()).inviteToken, token);
  assert.equal((await member(path)).status, 200);
  const removed = await call(revoke, 'DELETE', {});
  assert.equal(removed.status, 200);
  const { inviteToken } = await removed.json();
  assert.notEqual(inviteToken, token);
  assert.equal((await member(group)).status, 404);
  assert.equal((await member(path)).status, 404);
  assert.equal((await member('/groups/join', 'POST', { token })).status, 404);
  assert.equal((await member('/groups/join', 'POST', { token: inviteToken })).status, 200);
  assert.equal((await call(revoke, 'DELETE', {})).status, 404);
  assert.equal((await ownerView()).inviteToken, inviteToken);
  assert.equal((await member(path)).status, 200);
});
