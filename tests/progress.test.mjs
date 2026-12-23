import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';
import { workerApp, sqliteTest } from './worker-fixture.mjs';

const day = 86400000;
const start = Date.UTC(2026, 11, 18, 5, 23, 12);
const cards = [
  { term: 'bank', definition: 'берег' },
  { term: 'bank', definition: 'банк' },
  { term: 'утро', definition: 'morning' },
];
const topic = 'oxford:a1:people';
const makeOxford = (term = 'aunt', correct = true) => ({ id: randomUUID(), source: topic, answers: [{ term, correct }] });
const study = (...grades) => ({
  id: randomUUID(), revision: 1, total: grades.length, known: grades.filter(Boolean).length,
  answers: grades.map((correct, index) => ({ correct, index })),
});
const review = (cards, correct = true) => ({
  id: randomUUID(),
  answers: cards.map(({ source, key, dueAt, revision }) => ({ source, key, dueAt, revision, correct })),
});

function account(db, user) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run(user, user + '@cardly.test', user);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(createHash('sha256').update(token).digest('hex'), user, start + 1000 * day);
  return 'cardly_session=' + token;
}

async function setup(t, beforeMigration) {
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const { request, db } = await workerApp(t, beforeMigration);
  const owner = account(db, 'owner');
  const other = account(db, 'other');
  const call = (path, body, cookie = owner, method = body ? 'POST' : 'GET') => request(path, { cookie, method, body });
  const get = async (path, cookie) => {
    const response = await call(path, undefined, cookie);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const deck = { id: randomUUID(), title: 'Значения', description: '', cards };
  const path = '/decks/' + deck.id;
  return { db, request, owner, other, call, get, deck, path, advance: (days) => { now += days * day; } };
}

test('intervals advance only on due answers, cap at 60 days and reset after a lapse', sqliteTest, async t => {
  const { call, get, advance } = await setup(t);
  const first = makeOxford();
  assert.deepEqual(await (await call('/oxford-study', first)).json(), { ok: true, now: start, nextDueAt: start + 3 * day });
  const peek = async () => (await get('/progress/cards?source=a1')).cards[0];
  const item = await peek();
  assert.deepEqual([item.card.term, item.stage, item.attempts, item.dueAt], ['aunt', 1, 1, start + 3 * day]);
  assert.equal((await call('/oxford-study', first)).status, 200);
  assert.deepEqual(await peek(), item);
  assert.equal((await call('/oxford-study', { ...first, answers: [{ term: 'aunt', correct: false }] })).status, 409);
  assert.equal((await call('/reviews', review([item]))).status, 409);
  advance(2);
  assert.equal((await call('/oxford-study', makeOxford())).status, 200);
  assert.equal((await peek()).dueAt, item.dueAt);
  assert.deepEqual((await get('/reviews')).cards, []);
  assert.equal((await get('/progress/summary')).nextDueAt, item.dueAt);
  advance(1);
  for (const [stage, days] of [[2, 7], [3, 14], [4, 30], [5, 60], [5, 60]]) {
    const queue = await get('/reviews');
    assert.equal(queue.cards.length, 1);
    const attempt = review(queue.cards);
    assert.equal((await call('/reviews', attempt)).status, 200);
    assert.equal((await call('/reviews', attempt)).status, 200);
    assert.equal((await call('/reviews', { ...attempt, id: randomUUID() })).status, 409);
    const updated = await peek();
    assert.deepEqual([updated.stage, updated.dueAt], [stage, Date.now() + days * day]);
    const progress = await get('/progress');
    assert.equal(progress.sources[0].mastered, stage >= 3 ? 1 : 0);
    assert.equal(progress.sources[0].due, 0);
    advance(days);
  }
  assert.equal((await peek()).attempts, 7);
  assert.equal((await call('/reviews', review([await peek()], false))).status, 200);
  const lapse = await peek();
  assert.deepEqual([lapse.stage, lapse.attempts, lapse.successes, lapse.dueAt], [0, 8, 7, Date.now() + day]);
  assert.equal((await get('/progress')).sources[0].mastered, 0);
  advance(1);
  assert.equal((await call('/reviews', review([await peek()]))).status, 200);
  assert.equal((await peek()).dueAt, Date.now() + 3 * day);
});

test('mixed review combines all levels, Oxford, daily and exact deck cards without duplicating results', sqliteTest, async t => {
  const { db, get, call, path, deck, advance, other, owner } = await setup(t);
  await call('/decks', deck);
  const scored = study(false, true);
  scored.answers[1].index = 2;
  assert.deepEqual(await (await call(path + '/study', scored)).json(), { ok: true, now: start, nextDueAt: start + day });
  assert.equal((await call(path + '/study', scored)).status, 200);
  const { schedule } = await get(path);
  assert.deepEqual(Object.keys(schedule), ['0', '2']);
  assert.equal(schedule[0].attempts, 1);
  assert.equal(schedule[2].dueAt, start + 3 * day);
  const daily = '/learning-path/a1/daily';
  const { term } = (await get(daily)).cards[0];
  const dailyPost = { id: randomUUID(), answers: [{ term, correct: false }] };
  await call(daily, dailyPost);
  await call(daily, dailyPost);
  const oxford = makeOxford('aunt', false);
  await call('/oxford-study', oxford);
  for (const level of ['a2', 'b1', 'b2', 'c1', 'c2']) {
    const [first, second] = JSON.parse(readFileSync('src/learning-path-' + level + '.json'))[0].lessons;
    const submit = async (lesson, id) => call('/learning-path/' + level + '/' + lesson.id, {
      known: 19, total: 20, test: { id, answers: lesson.words.map(([word], index) =>
        ({ term: word.replace(/ \((?:n|v|adj)\)$/, ''), correct: index !== 0 })) },
    }, owner, 'PUT');
    if (['b2', 'c1', 'c2'].includes(level)) assert.equal((await submit(second, randomUUID())).status, 409);
    const id = randomUUID();
    assert.equal((await submit(first, id)).status, 200);
    assert.equal((await submit(first, id)).status, 200);
    assert.deepEqual((await get('/learning-path/' + level)).progress, [{ lessonId: first.id, bestScore: 19 }]);
  }
  const progress = await get('/progress');
  assert.equal(progress.sources.length, 7);
  assert.equal(progress.sources.reduce((n, s) => n + s.seen, 0), 104);
  assert.equal(progress.activity.reduce((n, a) => n + a.total, 0), 104);
  assert.equal(progress.activity.reduce((n, a) => n + a.known, 0), 96);
  assert.deepEqual(progress.upcoming.map(p => p.count), [8, 96]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM study_activity').get().n, 7);
  advance(1);
  const summary = await get('/progress/summary');
  assert.equal(summary.due, 8);
  assert.deepEqual(summary.byDeck, { [deck.id]: 1 });
  const queue = (await get('/reviews')).cards;
  assert.equal(queue.length, 8);
  assert.deepEqual(queue.find(c => c.source === 'deck:' + deck.id).card, cards[0]);
  assert.deepEqual((await get('/reviews?source=deck:' + deck.id)).cards.map(x => x.card), [cards[0]]);
  assert.deepEqual((await get('/reviews', other)).cards, []);
  assert.deepEqual((await get('/progress', other)).sources, []);
  assert.equal((await call('/reviews', review(queue), other)).status, 409);
  assert.equal((await call('/reviews', review(queue.slice(0, 1)))).status, 200);
  assert.equal((await call('/reviews', review(queue))).status, 409);
  const stillDue = (await get('/reviews')).cards;
  assert.equal(stillDue.length, 7);
  assert.ok(stillDue.every(item => item.attempts === 1));
  assert.equal((await call('/reviews', review(stillDue))).status, 200);
  assert.equal((await get('/progress/summary')).due, 0);
  assert.deepEqual((await get(path + '/study')).runs.map(r => r.total), [2]);
  assert.equal((await get('/progress')).activity.reduce((n, a) => n + a.total, 0), 112);
});

test('card moves preserve identical occurrences, edits invalidate stale answers, deletes cascade', sqliteTest, async t => {
  const { db, get, call, path, deck, advance, owner } = await setup(t);
  deck.cards = [cards[0], cards[1], cards[0], cards[2]];
  await call('/decks', deck);
  await call(path + '/study', study(false, true, true, false));
  advance(3);
  const initial = (await get('/reviews')).cards;
  const put = (revision, cards, title) => call(path, { ...deck, cards, title, revision }, owner, 'PUT');
  assert.equal((await put(1, deck.cards, 'Новое название')).status, 200);
  assert.equal((await get('/reviews')).cards[0].title, 'Новое название');
  const reordered = [cards[2], cards[0], cards[1], cards[0]];
  assert.equal((await put(2, reordered, 'Порядок')).status, 200);
  assert.equal((await call('/reviews', review(initial))).status, 409);
  assert.deepEqual((await get('/reviews')).cards.map(x => [x.key, x.card, x.stage]), [
    ['0', cards[2], 0], ['1', cards[0], 0], ['2', cards[1], 1], ['3', cards[0], 1],
  ]);
  const changed = [cards[0], { ...cards[1], definition: 'новый перевод' }, cards[2]];
  assert.equal((await put(3, changed, 'Изменения')).status, 200);
  assert.deepEqual((await get('/reviews')).cards.map(x => [x.key, x.card]), [['0', cards[0]], ['2', cards[2]]]);
  assert.equal((await call(path, { revision: 4 }, owner, 'DELETE')).status, 200);
  assert.equal((await get('/progress')).sources.length, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM learning_path_word_progress').get().n, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('migration preserves due dates, best scores, old submission keys and legacy aggregate history', sqliteTest, async t => {
  let legacy;
  const fromDaily = randomUUID();
  const fromLesson = randomUUID();
  const first = JSON.parse(readFileSync('src/learning-path-a1.json'))[0].lessons[0];
  const terms = first.words.map(([term]) => term.replace(/ \((?:n|v|adj)\)$/, ''));
  const { get, call, db } = await setup(t, (db, file) => {
    if (file !== '0015_spaced_repetition.sql') return;
    legacy = account(db, 'prior');
    db.exec(`
      INSERT INTO learning_path_progress VALUES ('prior', 'a1', 'family', 11);
      INSERT INTO decks (id, owner_id, title, description, cards_json, card_count, updated_at)
        VALUES ('legacy', 'prior', 'Старый набор', '', '[{"term":"cat","definition":"кот"}]', 1, ${start});
      INSERT INTO study_runs (id, deck_id, learner_id, known, total, revision, completed_at)
        VALUES ('saved', 'legacy', 'prior', 1, 1, 1, ${start - day});
    `);
    db.prepare("INSERT INTO learning_path_daily_submissions VALUES ('prior', 'a1', ?)").run(fromDaily);
    db.prepare("INSERT INTO learning_path_test_submissions VALUES ('prior', 'a1', 'family', ?)").run(fromLesson);
    const oldWord = db.prepare("INSERT INTO learning_path_word_progress VALUES ('prior', 'a1', ?, ?, ?)");
    oldWord.run(terms[0], 0, start - 1);
    oldWord.run(terms[1], 1, start + 2 * day);
  });
  const old = (await get('/progress/cards?source=a1', legacy)).cards;
  assert.deepEqual(old.map(card => [card.dueAt, card.stage, card.attempts, card.successes]),
    [[start - 1, 0, 1, 0], [start + 2 * day, 1, 1, 1]]);
  assert.equal((await call('/learning-path/a1/daily',
    { id: fromDaily, answers: [{ term: terms[0], correct: true }] }, legacy)).status, 200);
  assert.equal((await call('/learning-path/a1/family', {
    known: 20, total: 20, test: { id: fromLesson, answers: terms.map(term => ({ term, correct: true })) },
  }, legacy, 'PUT')).status, 200);
  assert.deepEqual((await get('/progress/cards?source=a1', legacy)).cards, old);
  assert.equal((await get('/learning-path/a1', legacy)).progress[0].bestScore, 11);
  assert.equal(db.prepare('SELECT count(*) AS n FROM study_activity').get().n, 0);
  assert.equal((await get('/decks/legacy/study', legacy)).runs[0].known, 1);
  const progress = await get('/progress', legacy);
  assert.deepEqual(progress.sources.map(row => row.source), ['a1']);
  assert.deepEqual(progress.activity.map(row => [row.total, row.known]), [[1, 1]]);
  assert.equal((await get('/reviews', legacy)).cards[0].key, terms[0]);
});

test('a shared deck remains personal and disappears from review immediately upon leaving a group', sqliteTest, async t => {
  const { get, call, deck, path, advance, other } = await setup(t);
  const id = randomUUID();
  const group = '/groups/' + id;
  const source = 'deck:' + deck.id;
  await call('/decks', deck);
  await call('/groups', { id, name: 'Семинар' });
  await call(group + '/decks', { deckId: deck.id });
  const { inviteToken } = await get(group);
  await call('/groups/join', { token: inviteToken }, other);
  const attempt = study(false, true);
  assert.equal((await call(path + '/study', attempt, other)).status, 200);
  advance(1);
  const queue = (await get('/reviews', other)).cards;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].source, source);
  assert.deepEqual((await get(path)).schedule, {});
  assert.equal((await get('/progress/summary')).due, 0);
  assert.deepEqual((await get('/progress/vocabulary', other)).words.map(w => w.term), ['bank']);
  assert.deepEqual((await get('/progress/vocabulary')).words, []);
  assert.equal((await call(group + '/membership', {}, other, 'DELETE')).status, 200);
  assert.equal((await get('/progress/summary', other)).due, 0);
  assert.deepEqual((await get('/progress', other)).sources, []);
  assert.deepEqual((await get('/progress/vocabulary', other)).words, []);
  assert.deepEqual((await get('/progress/cards?source=' + source, other)).cards, []);
  assert.deepEqual((await get('/reviews?source=' + source, other)).cards, []);
  assert.equal((await call(path + '/study', attempt, other)).status, 404);
  assert.equal((await call('/reviews', review(queue), other)).status, 409);
  await call('/groups/join', { token: inviteToken }, other);
  assert.deepEqual((await get('/reviews', other)).cards, queue);
  assert.equal((await call('/reviews', review(queue), other)).status, 200);
  const before = await get('/progress/activity', other);
  assert.equal((await call(path, { revision: 1 }, undefined, 'DELETE')).status, 200);
  assert.deepEqual(await get('/progress/activity', other), before);
  assert.deepEqual((await get('/progress/vocabulary', other)).words, []);
  assert.deepEqual((await get('/progress/activity')).activity, []);
});

test('deleting decks keeps earned activity totals without retaining cards or references to a deleted deck', sqliteTest, async t => {
  const { db, get, call, owner, deck } = await setup(t);
  for (let i = 0; i < 2; i++) {
    const id = randomUUID();
    const path = '/decks/' + id;
    await call('/decks', { ...deck, id, cards: [...cards, ...cards] });
    await call(path + '/study', study(true, true, true, true, true));
    await call(path + '/study', study(false, true));
    const before = await get('/progress/activity');
    assert.equal((await call(path, { revision: 2 }, owner, 'DELETE')).status, 409);
    assert.equal((await call(path, { revision: 1 }, owner, 'DELETE')).status, 200);
    assert.deepEqual(await get('/progress/activity'), before);
  }
  assert.deepEqual((await get('/progress/activity')).activity, [{
    at: Math.floor(start / 900000) * 900000, sessions: 4, total: 14, known: 12, perfect: 2, reviews: 0,
  }]);
  assert.deepEqual((await get('/progress')).activity.map(row => [row.total, row.known]), [[14, 12]]);
  for (const table of ['decks', 'learning_path_word_progress', 'study_runs']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
  }
  db.exec("DELETE FROM users WHERE id = 'owner'");
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM archived_study_totals').get().n, 0);
});

test('profile settings are private, validated, independent across tabs and kept on the account', sqliteTest, async t => {
  const { db, get, call, owner, other, request } = await setup(t);
  const update = body => call('/account/profile', body, owner, 'PATCH');
  const first = await get('/session');
  assert.deepEqual(first.profile, { avatar: 'fox', dailyGoal: 10, registeredAt: null });
  assert.equal((await request('/account/profile', { method: 'PATCH', body: { dailyGoal: 5 } })).status, 401);
  assert.equal((await request('/account/profile', { method: 'PATCH', cookie: other, body: { avatar: 'cat' },
    headers: { 'X-Cardly-Account': first.draftScope } })).status, 401);
  for (const body of [null, {}, { name: '  ' }, { name: 'x'.repeat(81) }, { name: 'x\ny' }, { avatar: 'constructor' },
    { avatar: '../fox' }, { dailyGoal: '20' }, { dailyGoal: 4 }, { name: 'Bob', avatar: null }, { xp: 100 }]) {
    assert.equal((await update(body)).status, 400);
  }
  assert.deepEqual(await (await update({ avatar: 'cat', name: '  Алиса  ' })).json(),
    { ...first.profile, avatar: 'cat', name: 'Алиса' });
  assert.equal((await update({ dailyGoal: 30 })).status, 200);
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run('Name from provider', 'owner');
  const next = await get('/session');
  assert.equal(next.user.name, 'Алиса');
  assert.deepEqual(next.profile, { avatar: 'cat', dailyGoal: 30, registeredAt: null });
  assert.deepEqual((await get('/session', other)).profile, first.profile);
  const group = { id: randomUUID(), name: 'Клуб' };
  await call('/groups', group);
  assert.equal((await get('/groups/' + group.id)).members[0].name, 'Алиса');
});

test('profile counts one English spelling across courses and both deck sides, tracking its strongest recall', sqliteTest, async t => {
  const { call, get, request, other, deck, path, advance } = await setup(t);
  for (const route of ['/progress/vocabulary', '/progress/vocabulary?summary=1', '/progress/activity']) {
    assert.equal((await request(route)).status, 401);
  }
  assert.deepEqual(await get('/progress/vocabulary'), { now: start, words: [], due: 0, nextDueAt: null, hasNewDaily: true });
  const extra = [{ term: 'Aunt', definition: 'тётя' }, { term: 'кот', definition: 'кошка' },
    { term: 'good morning', definition: 'доброе утро' }, { term: 'BANK', definition: 'банк' }];
  await call('/decks', { ...deck, cards: [...deck.cards, ...extra] });
  const run = study(false, true, true, false, true, true, false);
  await call(path + '/study', run);
  await call(path + '/study', run);
  await call('/oxford-study', makeOxford());
  assert.equal((await call('/learning-path/a1/daily', { id: randomUUID(), answers: [{ term: 'bank', correct: false }] })).status, 200);
  const read = () => get('/progress/vocabulary');
  const counts = () => get('/progress/vocabulary?summary=1');
  const vocabulary = await read();
  assert.deepEqual(await counts(), { now: start, due: 0, nextDueAt: start + day, hasNewDaily: true, familiar: 3, missed: 0 });
  assert.deepEqual(vocabulary.words.map(w => [w.term, w.state]).sort(), [
    ['aunt', 'known'], ['bank', 'known'], ['morning', 'known'],
  ]);
  assert.equal(vocabulary.words.find(w => w.term === 'morning').definition, 'утро');
  assert.equal(vocabulary.nextDueAt, start + day);
  assert.deepEqual((await get('/progress/activity', other)).activity, []);
  assert.deepEqual((await get('/progress/activity')).activity,
    [{ at: Math.floor(start / 900000) * 900000, sessions: 3, total: 9, known: 5, perfect: 0, reviews: 0 }]);
  advance(3);
  assert.equal((await read()).due, 9);
  await call('/reviews', review((await get('/reviews')).cards));
  advance(7);
  const repeated = review((await get('/reviews')).cards);
  await call('/reviews', repeated);
  await call('/reviews', repeated);
  assert.ok((await read()).words.every(w => w.state === 'mastered'));
  assert.equal((await counts()).familiar, 3);
  assert.deepEqual((await get('/progress/activity')).activity.map(day => [day.sessions, day.reviews, day.perfect]),
    [[3, 0, 0], [1, 9, 1], [1, 9, 1]]);
  advance(400);
  assert.equal((await get('/progress/activity')).activity.length, 3);
  assert.equal((await get('/progress')).activity.length, 0);
  await call('/reviews', review((await get('/reviews')).cards, false));
  assert.ok((await read()).words.every(w => w.state === 'learning'));
  assert.equal((await counts()).familiar, 0);
  assert.equal((await counts()).missed, 3);
});

test('review and study inputs require valid unique cards, a matching score, a session and a current version', sqliteTest, async t => {
  const { get, request, call, deck, path, advance, db, owner } = await setup(t);
  for (const route of ['/reviews', '/progress', '/progress/summary', '/progress/level/a1', '/progress/cards?source=a1']) {
    assert.equal((await request(route)).status, 401);
  }
  assert.equal((await request('/oxford-study', { cookie: owner, method: 'POST', body: makeOxford(),
    headers: { Origin: 'https://not-cardly.test' } })).status, 403);
  await call('/decks', deck);
  for (const changes of [
    { known: 1 }, { total: 3 }, { answers: null }, { answers: [{ index: 0, correct: 1 }] },
    { answers: [{ index: 0, correct: true }, { index: 0, correct: true }] },
    { answers: [{ index: -1, correct: true }, { index: 1, correct: true }] },
  ]) {
    assert.equal((await call(path + '/study', { ...study(true, true), ...changes })).status, 400);
  }
  const extra = study(true);
  extra.answers[0].index = deck.cards.length;
  assert.equal((await call(path + '/study', extra)).status, 409);
  assert.equal((await call(path + '/study', { ...study(true), revision: 2 })).status, 409);
  assert.equal((await call('/oxford-study', makeOxford('banana'))).status, 400);
  assert.equal((await call('/oxford-study', { ...makeOxford(), source: 'oxford:a1:missing' })).status, 404);
  assert.equal((await call('/oxford-study', { ...makeOxford(), answers: Array(2).fill(makeOxford().answers[0]) })).status, 400);
  assert.equal((await call('/reviews?source=invalid')).status, 404);
  assert.equal((await call('/progress/cards?source=a1&offset=-1')).status, 400);
  assert.equal((await call('/progress/cards?source=a1&state=constructor')).status, 400);
  assert.equal((await call('/progress/level/x1')).status, 404);
  assert.equal(db.prepare('SELECT count(*) AS n FROM learning_path_word_progress').get().n, 0);
  const saved = study(true, false);
  await call(path + '/study', saved);
  assert.equal((await call(path + '/study', { ...saved, answers: study(false, true).answers })).status, 409);
  advance(1);
  const [due] = (await get('/reviews')).cards;
  assert.equal((await call('/reviews', review([due, due]))).status, 400);
  assert.equal((await call('/reviews', review([]))).status, 400);
  assert.equal((await call('/reviews', review([due], 'yes'))).status, 400);
  assert.equal((await call('/reviews', review([{ ...due, dueAt: due.dueAt - 1 }]))).status, 409);
  assert.equal((await call('/reviews', review([{ ...due, revision: null }]))).status, 400);
  assert.equal((await call('/reviews', review([{ ...due, key: '0' }]))).status, 409);
  assert.deepEqual((await get('/reviews')).cards, [due]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM study_activity').get().n, 0);
});

test('large decks page deterministically, include only due items, and maintain the original study history', sqliteTest, async t => {
  const { get, call, deck, path, advance } = await setup(t);
  deck.cards = Array.from({ length: 100 }, (_, index) => ({ term: 'term ' + index, definition: 'перевод ' + index }));
  await call('/decks', deck);
  const src = 'deck:' + deck.id;
  const grades = Array.from({ length: 100 }, (_, i) => i >= 41);
  assert.equal((await call(path + '/study', study(...grades))).status, 200);
  advance(1);
  const page = offset => get('/progress/cards?source=' + src + '&offset=' + offset);
  const filtered = (state, offset = 0) => get('/progress/cards?source=' + src + '&state=' + state + '&offset=' + offset);
  assert.equal((await get('/progress')).sources[0].missed, 41);
  assert.equal((await filtered('missed', 40)).cards.length, 1);
  assert.equal((await filtered('missed', 40)).hasMore, false);
  assert.ok((await filtered('missed')).cards.every(card => !card.correct));
  assert.equal((await filtered('due', 40)).cards.length, 1);
  assert.equal((await filtered('mastered')).cards.length, 0);
  assert.equal((await filtered('learning', 80)).cards.length, 20);
  const all = (await Promise.all([0, 20, 40, 60, 80].map(page))).flatMap(part => part.cards);
  assert.equal(new Set(all.map(card => card.key)).size, 100);
  assert.ok(all.every(item => item.card.term === 'term ' + item.key));
  assert.equal((await page(80)).hasMore, false);
  const seen = new Set();
  for (const expected of [20, 20, 1]) {
    const batch = await get('/reviews?source=' + src);
    assert.equal(batch.cards.length, expected);
    assert.equal(batch.hasMore, expected === 20);
    for (const card of batch.cards) {
      assert.ok(Number(card.key) < 41 && !seen.has(card.key));
      seen.add(card.key);
    }
    assert.equal((await call('/reviews', review(batch.cards))).status, 200);
  }
  assert.equal(seen.size, 41);
  assert.equal((await filtered('missed')).cards.length, 0);
  assert.equal((await filtered('due')).cards.length, 0);
  assert.equal((await get('/progress')).sources[0].missed, 0);
  assert.equal((await get('/reviews')).cards.length, 0);
  assert.equal((await get('/progress')).sources[0].seen, 100);
  assert.deepEqual((await get(path + '/study')).runs.map(row => row.total), [100]);
});

test('topic practice, Cardly lessons and filtered reviews share the same Longman schedule', sqliteTest, async t => {
  const { get, call, advance, other } = await setup(t);
  const source = 'topic:b1:people';
  const query = '?source=' + encodeURIComponent(source);
  const summary = () => get('/progress/level/b1?topics=1');
  const content = await get('/learning-path/b1/content');
  const lesson = content.units.flatMap(u => u.lessons).find(l => l.words.some(([term]) => term === 'admirer'));
  const topicRun = { ...makeOxford('admirer', false), source };
  assert.deepEqual((await summary()).sources, []);
  for (const activity of [topicRun, topicRun]) assert.equal((await call('/oxford-study', activity)).status, 200);
  assert.deepEqual((await summary()).sources, [
    { source, seen: 1, due: 0, mastered: 0, missed: 1, nextDueAt: start + day },
  ]);
  assert.deepEqual((await get('/learning-path/b1')).progress, []);
  const practice = { id: randomUUID(), answers: [{ term: 'admirer', correct: true }] };
  assert.equal((await call('/learning-path/b1/' + lesson.id + '/practice', practice)).status, 200);
  assert.equal((await call('/oxford-study', { ...makeOxford('adviser', false), source: 'topic:b1:work' })).status, 200);
  assert.deepEqual((await get('/progress/level/b1?topics=1', other)).sources, []);
  assert.deepEqual((await get('/progress/cards' + query, other)).cards, []);
  const page = await get('/progress/cards' + query);
  assert.deepEqual(page.cards.map(c => [c.source, c.key, c.attempts, c.successes]), [['b1', 'admirer', 2, 1]]);
  assert.deepEqual((await get('/reviews' + query)).cards, []);
  advance(1);
  const overview = await summary();
  assert.equal(overview.sources.length, 2);
  assert.equal(overview.sources.find(t => t.source === source).due, 1);
  const due = (await get('/reviews' + query)).cards;
  assert.deepEqual(due.map(c => [c.source, c.key]), [['b1', 'admirer']]);
  assert.equal((await call('/reviews', review(due))).status, 200);
  assert.deepEqual((await get('/reviews' + query)).cards, []);
  assert.deepEqual((await get('/reviews?source=b1')).cards.map(c => c.key), ['adviser']);
  assert.equal((await get('/progress')).sources.length, 1);
  assert.equal((await call('/oxford-study', { ...makeOxford('adviser'), source })).status, 400);
  assert.equal((await call('/oxford-study', { ...makeOxford(), source: 'topic:a1:unknown' })).status, 404);
  assert.equal((await call('/reviews?source=topic:b2:missing')).status, 404);
});

test('old Oxford clients update a single schedule per word across topics, levels and parts of speech', sqliteTest, async t => {
  const { get, call, advance } = await setup(t);
  const a1 = JSON.parse(readFileSync('src/oxford-words/a1.json'));
  const iTopic = a1.find(group => group.words.some(word => word.term === 'i'));
  const oxford = [
    { ...makeOxford('cook', true), source: 'oxford:a1:food' },
    { ...makeOxford('cook', false), source: 'oxford:a2:food' },
    { ...makeOxford('I', false), source: 'oxford:a1:' + iTopic.id },
    { ...makeOxford('cleaning', true), source: 'oxford:a1:ungraded' },
  ];
  for (const payload of oxford) assert.equal((await call('/oxford-study', payload)).status, 200);
  advance(1);
  const a1Progress = await get('/progress/level/a1');
  assert.equal(a1Progress.sources.length, 1);
  assert.equal(a1Progress.sources[0].seen, 3);
  assert.equal(a1Progress.sources[0].due, 2);
  assert.deepEqual((await get('/progress/level/a2')).sources, []);
  const queue = (await get('/reviews')).cards;
  assert.deepEqual(queue.map(card => card.card.term).sort(), ['I', 'cook']);
  const cook = queue.find(item => item.key === 'cook');
  assert.equal(cook.card.definition, 'готовить еду; повар');
  assert.deepEqual([cook.source, cook.attempts, cook.successes], ['a1', 2, 1]);
});

test('old spellings and the current answer share one review and preserve the original receipt', sqliteTest, async t => {
  const { get, call, advance } = await setup(t);
  const source = 'oxford:b2:communication';
  const prior = { id: randomUUID(), source, answers: [{ term: 'enquiry', correct: true }, { term: 'inquiry', correct: false }] };
  for (const request of [prior, prior]) assert.equal((await call('/oxford-study', request)).status, 200);
  const topic = await get('/learning-path/b2/oxford/communication');
  assert.deepEqual(topic.words.filter(w => /^(inquiry|enquiry)$/.test(w.term)).map(w => w.term), ['enquiry']);
  const oldUS = { ...makeOxford('apologize'), source: 'oxford:b1:feelings' };
  const current = { ...makeOxford('apologise'), source: oldUS.source };
  for (const request of [oldUS, current]) assert.equal((await call('/oxford-study', request)).status, 200);
  const duplicate = { ...current, id: randomUUID(), answers: [...current.answers, ...oldUS.answers] };
  assert.equal((await call('/oxford-study', duplicate)).status, 400);
  advance(1);
  const due = (await get('/reviews?source=' + encodeURIComponent(source))).cards;
  assert.deepEqual(due.map(c => [c.key, c.correct, c.attempts]), [['enquiry', false, 1]]);
  const b1 = (await get('/progress/cards?source=b1')).cards;
  assert.deepEqual(b1.map(c => [c.key, c.attempts, c.card.acceptedTerms]), [['apologise', 2, ['apologize']]]);
});

test('bookmarked Oxford review queues filter canonical words across levels and respect the signed-in learner', sqliteTest, async t => {
  const { get, call, advance, other } = await setup(t);
  const source = 'oxford:a2:food';
  const query = '?source=' + encodeURIComponent(source);
  for (const activity of [makeOxford('aunt', false), { ...makeOxford('cook', false), source },
    { ...makeOxford('chef'), source }]) {
    assert.equal((await call('/oxford-study', activity)).status, 200);
  }
  advance(1);
  const page = await get('/progress/cards' + query);
  assert.deepEqual(page.cards.map(c => [c.source, c.key]), [['a1', 'cook'], ['a2', 'chef']]);
  assert.deepEqual((await get('/progress/cards' + query + '&offset=1')).cards, page.cards.slice(1));
  assert.deepEqual((await get('/progress/cards' + query + '&state=missed')).cards, page.cards.slice(0, 1));
  assert.deepEqual((await get('/progress/cards' + query, other)).cards, []);
  const due = (await get('/reviews' + query)).cards;
  assert.deepEqual(due, page.cards.slice(0, 1));
  assert.equal((await call('/reviews', review(due))).status, 200);
  assert.deepEqual((await get('/reviews' + query)).cards, []);
  assert.deepEqual((await get('/reviews?source=a1')).cards.map(c => c.key), ['aunt']);
  assert.equal((await call('/reviews?source=oxford:a1:missing')).status, 404);
});

test('an early miss shortens the wait and repeated practice cannot postpone a near deadline', sqliteTest, async t => {
  const { call, get, advance } = await setup(t);
  await call('/oxford-study', makeOxford());
  advance(1);
  const firstMiss = await (await call('/oxford-study', makeOxford('aunt', false))).json();
  assert.equal(firstMiss.nextDueAt, start + 2 * day);
  advance(0.5);
  for (const correct of [false, true]) {
    const receipt = await (await call('/oxford-study', makeOxford('aunt', correct))).json();
    assert.equal(receipt.nextDueAt, firstMiss.nextDueAt);
  }
  assert.equal((await get('/reviews')).cards.length, 0);
  advance(0.5);
  const [due] = (await get('/reviews')).cards;
  assert.deepEqual([due.stage, due.attempts, due.successes], [0, 4, 2]);
  const result = await (await call('/reviews', review([due]))).json();
  assert.equal(result.nextDueAt, start + 5 * day);
});

test('a failed schedule update rolls back the whole run and the same submission can be saved again', sqliteTest, async t => {
  const { call, get, db, deck, path } = await setup(t);
  await call('/decks', deck);
  const attempt = study(true, false);
  db.exec(`CREATE TRIGGER simulate_storage_error BEFORE INSERT ON learning_path_word_progress
    WHEN NEW.term IN ('1', 'aunt') BEGIN SELECT RAISE(ABORT, 'test'); END`);
  const oxford = makeOxford();
  assert.equal((await call(path + '/study', attempt)).status, 500);
  assert.equal((await call('/oxford-study', oxford)).status, 500);
  assert.deepEqual((await get(path + '/study')).runs, []);
  assert.deepEqual((await get('/progress')).activity, []);
  assert.deepEqual((await get('/progress')).sources, []);
  db.exec('DROP TRIGGER simulate_storage_error');
  assert.equal((await call(path + '/study', attempt)).status, 200);
  assert.equal((await call('/oxford-study', oxford)).status, 200);
  assert.deepEqual((await get('/progress')).activity.map(row => row.total), [3]);
});

test('the entire curriculum round-trips through the queue with the right term, translation and due date', sqliteTest, async t => {
  const { courses } = await loadModule('src/learning-path-data.ts');
  const { get, call, advance, owner } = await setup(t);
  const pending = new Map();
  const remember = (source, term, definition) => {
    const key = source + '/' + term;
    assert.ok(!pending.has(key), key);
    pending.set(key, { term, definition });
    return { term, correct: true };
  };
  for (const course of courses) {
    for (const lesson of course.lessons) {
      const answers = lesson.words.map(([term, definition]) => remember(course.id, term, definition));
      const response = await call('/learning-path/' + course.id + '/' + lesson.id, {
        known: answers.length, total: answers.length, test: { id: randomUUID(), answers },
      }, owner, 'PUT');
      assert.equal(response.status, 200, course.id + '/' + lesson.id);
    }
  }
  assert.equal((await get('/progress')).sources.reduce((total, row) => total + row.seen, 0), pending.size);
  for (const course of courses) {
    const { sources } = await get('/progress/level/' + course.id + '?topics=1');
    assert.deepEqual(sources.map(s => [s.source, s.seen, s.nextDueAt]), course.topics.map(topic =>
      ['topic:' + course.id + ':' + topic.id, topic.terms.length, start + 3 * day]));
  }
  const recordings = JSON.parse(readFileSync('src/recording-keys.json'));
  const spellings = new Set([...pending.values()].map(({ term }) => term.toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑]/g, '-'))
    .map(term => recordings[term] ?? term).filter(term => /^[a-z]+(?:[-'][a-z]+)*$/.test(term)));
  assert.equal(spellings.size, 7957);
  const overview = await get('/progress/vocabulary?summary=1');
  assert.equal(overview.familiar, spellings.size);
  assert.equal(overview.missed, 0);
  assert.equal(overview.hasNewDaily, false);
  assert.ok(!('words' in overview));
  const vocabulary = await get('/progress/vocabulary');
  assert.equal(vocabulary.words.length, spellings.size);
  for (const form of Object.keys(recordings)) assert.ok(vocabulary.words.some(word => word.term === form), form);
  assert.ok(vocabulary.words.every(word => word.state === 'known' && word.definition));
  assert.equal((await get('/progress/summary')).due, 0);
  advance(3);
  assert.equal((await get('/progress/summary')).due, pending.size);
  while (pending.size) {
    const page = await get('/reviews');
    assert.equal(page.cards.length, Math.min(pending.size, 20));
    for (const { source, key, card, dueAt } of page.cards) {
      const id = source + '/' + key;
      assert.deepEqual({ term: card.term, definition: card.definition }, pending.get(id), id);
      assert.equal(dueAt, start + 3 * day);
      pending.delete(id);
    }
    assert.equal(page.hasMore, pending.size > 0);
    const result = await (await call('/reviews', review(page.cards))).json();
    assert.equal(result.nextDueAt, start + 10 * day);
  }
  assert.equal((await get('/progress/summary')).due, 0);
});

test('migration 0018 keeps all original schedules, the earliest date, strongest stage and every attempt', sqliteTest, async t => {
  const { legacyTopics, courseEntry } = await loadModule('src/learning-path-data.ts');
  const { displayOxfordTerm } = await loadModule('src/oxford-data.ts');
  const expected = new Map();
  let original;
  const { db } = await setup(t, (db, migration) => {
    if (!migration.startsWith('0018')) return;
    account(db, 'prior');
    account(db, 'separate');
    const insert = db.prepare(`INSERT INTO learning_path_word_progress
      (learner_id, course_id, term, correct, due_at, stage, attempts, successes)
      VALUES ('prior', ?, ?, 1, ?, 2, 3, 2)`);
    for (const [source, topic] of legacyTopics) {
      for (const word of topic.words) {
        const term = displayOxfordTerm(word.term);
        insert.run(source, term, start + day);
        const canonical = courseEntry(term).term;
        expected.set(canonical, (expected.get(canonical) ?? 0) + 1);
      }
    }
    insert.run('a1', 'cook', start + 5 * day);
    expected.set('cook', expected.get('cook') + 1);
    insert.run('b1', 'apologise', start + 5 * day);
    expected.set('apologise', expected.get('apologise') + 1);
    db.prepare(`UPDATE learning_path_word_progress SET correct = 0, stage = 0, due_at = ?
      WHERE term = 'cook' AND course_id = 'oxford:a2:food'`).run(start);
    db.prepare(`UPDATE learning_path_word_progress SET stage = 3, attempts = 4, successes = 3
      WHERE term = 'apologise' AND course_id = 'b1'`).run();
    db.exec(`INSERT INTO learning_path_progress VALUES ('prior','a1','family',18);
      INSERT INTO learning_path_word_progress (learner_id,course_id,term,correct,due_at)
        VALUES ('separate','oxford:a2:food','cook',0,99);
      INSERT INTO decks (id, owner_id, title, description, cards_json, card_count, updated_at)
        VALUES ('my-deck','prior','Words','','[{"term":"cook","definition":"повар"}]',1,1);
      INSERT INTO learning_path_word_progress (learner_id,course_id,term,correct,due_at,deck_id)
        VALUES ('prior','deck:my-deck','0',0,123,'my-deck');`);
    original = db.prepare('SELECT * FROM learning_path_word_progress ORDER BY learner_id, course_id, term').all();
  });
  const archive = () => db.prepare('SELECT * FROM word_progress_before_0018 ORDER BY learner_id, course_id, term').all();
  assert.deepEqual(archive(), original);
  const rows = db.prepare("SELECT * FROM learning_path_word_progress WHERE learner_id = 'prior' AND deck_id IS NULL").all();
  assert.equal(rows.length, 4957);
  for (const { term, course_id, attempts, successes, due_at, correct, stage } of rows) {
    const n = expected.get(term);
    assert.equal(course_id, courseEntry(term).level, term);
    const extraAttempt = term === 'apologise' ? 1 : 0;
    assert.deepEqual([attempts, successes], [n * 3 + extraAttempt, n * 2 + extraAttempt], term);
    assert.deepEqual([due_at, correct, stage], [term === 'cook' ? start : start + day, 1, 2 + extraAttempt], term);
    expected.delete(term);
  }
  assert.equal(expected.size, 0);
  assert.equal(db.prepare("SELECT best_score FROM learning_path_progress WHERE learner_id='prior'").get().best_score, 18);
  assert.equal(db.prepare("SELECT due_at FROM learning_path_word_progress WHERE deck_id='my-deck'").get().due_at, 123);
  assert.equal(db.prepare("SELECT due_at FROM learning_path_word_progress WHERE learner_id='separate' AND course_id='a1'").get().due_at, 99);
  db.exec(`UPDATE decks SET cards_json = '[{"term":"new","definition":"новый"},{"term":"cook","definition":"повар"}]',
    card_count = 2 WHERE id = 'my-deck'`);
  assert.equal(db.prepare("SELECT term FROM learning_path_word_progress WHERE deck_id='my-deck'").get().term, '1');
  assert.deepEqual(archive(), original);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('course consolidation retains XP, streaks, all awards and translation scores for the original learner', sqliteTest, async t => {
  const { achievements, studyStats } = await loadModule('src/activity.ts');
  let cookie, original;
  const { get, other } = await setup(t, (db, migration) => {
    if (!migration.startsWith('0018')) return;
    cookie = account(db, 'returning');
    const add = db.prepare(`INSERT INTO study_activity
      (learner_id, id, receipt, answer_hash, completed_at, known, total)
      VALUES ('returning', ?, ?, 'test', ?, 20, 20)`);
    for (let i = 0; i < 250; i++) add.run('review:' + i, String(i), start - (i % 50) * day);
    db.exec(`INSERT INTO learning_path_progress VALUES ('returning', 'translations', 'present/1', 9);
      INSERT INTO learning_path_word_progress (learner_id, course_id, term, correct, due_at, stage, attempts, successes)
        VALUES ('returning', 'a1', 'cook', 1, 123, 1, 1, 1),
               ('returning', 'oxford:a2:food', 'cook', 1, 456, 2, 2, 2);`);
    original = studyStats({ now: start, activity: db.prepare(`SELECT completed_at / 900000 * 900000 AS at,
      sessions, total, known, perfect, reviews FROM learner_activity WHERE learner_id = 'returning'`).all() });
  });
  const stats = studyStats(await get('/progress/activity', cookie));
  assert.deepEqual(stats, original);
  assert.equal(stats.xp, 10000);
  assert.equal(stats.current, 50);
  assert.equal(achievements(stats).filter(a => a.value >= a.goal).length, 12);
  assert.deepEqual((await get('/translations', cookie)).progress, [{ series: 'present/1', score: 9 }]);
  const [word] = (await get('/progress/cards?source=a1', cookie)).cards;
  assert.deepEqual([word.stage, word.dueAt, word.attempts, word.successes], [2, 123, 3, 3]);
  assert.deepEqual((await get('/progress/activity', other)).activity, []);
  assert.deepEqual((await get('/translations', other)).progress, []);
});

test('A1 through B1 allow any lesson without awarding earlier scores, while later levels remain sequential', sqliteTest, async t => {
  const { get, call, owner } = await setup(t);
  for (const level of ['a1','a2','b1','b2','c1','c2']) {
    const base = '/learning-path/' + level;
    const { units, id, wordCount } = await get(base + '/content');
    const lessons = units.flatMap(unit => unit.lessons);
    assert.equal(id, level);
    assert.equal(wordCount, lessons.reduce((n, lesson) => n + lesson.words.length, 0));
    assert.deepEqual((await get(base)).progress, []);
    const last = lessons.at(-1);
    const path = base + '/' + last.id;
    const answers = last.words.map(([term]) => ({ term, correct: true }));
    const payload = { id: randomUUID(), answers };
    const unlocked = ['a1','a2','b1'].includes(level);
    const status = unlocked ? 200 : 409;
    assert.equal((await call(path + '/practice', { ...payload, answers: [answers[0], answers[0]] })).status, 400);
    assert.equal((await call(path + '/practice', payload)).status, status);
    assert.equal((await call(path + '/practice', payload)).status, status);
    assert.deepEqual((await get(base)).progress, []);
    assert.equal((await call(path, { known: 0, total: answers.length }, owner, 'PUT')).status, status);
    assert.equal((await call(path, { known: answers.length, total: answers.length, test: payload }, owner, 'PUT')).status, status);
    assert.deepEqual((await get(base)).progress, unlocked ? [{ lessonId: last.id, bestScore: answers.length }] : []);
    const { cards } = await get(base + '/daily');
    assert.deepEqual(cards.map(card => card.term), lessons[0].words.slice(0, 5).map(([term]) => term));
    const daily = { id: randomUUID(), answers: cards.map(({ term }) => ({ term, correct: true })) };
    assert.equal((await call(base + '/daily', daily)).status, 200);
    assert.equal((await call(base + '/daily', daily)).status, 200);
  }
  assert.equal((await call('/learning-path/x1/content')).status, 404);
  assert.equal((await call('/learning-path/x1/daily')).status, 404);
  assert.equal((await call('/learning-path/b2/daily', { id: randomUUID(), answers: [{ term: 'family', correct: true }] })).status, 400);
});
