import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';
import { workerApp, sessionCookie, sqliteTest } from './worker-fixture.mjs';

const { grammarTopics, topics, roundCount, roundSize, translationRound, matchesTranslation,
  feedbackFor, startPractice, recordTurn, preview } = await loadModule('tests/translation-fixture.tsx');
const round = (id, n = 1) => translationRound(topics.find(t => t.id === id), n);

test('1200 unique Russian sentences use the taught vocabulary and 10 cumulative sets revisit all twelve topics', () => {
  const seen = new Set();
  const patterns = new Set();
  assert.equal(grammarTopics.length, 12);
  for (const topic of topics) {
    for (let n = 1; n <= roundCount; n++) {
      const prompts = translationRound(topic, n);
      assert.equal(prompts.length, 10);
      assert.equal(new Set(prompts.map(p => p.vocabulary.ru)).size, 10);
      if (topic.id === 'mix') assert.equal(new Set(prompts.map(p => p.pattern)).size, 10);
      for (const p of prompts) {
        assert.ok(p.explanation && p.hint && p.vocabulary.ru && p.vocabulary.en);
        assert.match(p.ru, /^[А-ЯЁ][А-ЯЁа-яё -]+[.?]$/);
        assert.doesNotMatch(JSON.stringify(p), /undefined|\{my\}/);
        if (topic.id === 'mix') {
          assert.ok(seen.has(p.ru));
          patterns.add(p.pattern);
        } else {
          assert.ok(!seen.has(p.ru), p.ru);
          seen.add(p.ru);
        }
        assert.ok(p.answers.length);
        for (const value of p.answers) {
          assert.match(value, /^[A-Z][A-Za-z '-]+[.?]$/);
          assert.equal(value.endsWith('?'), p.ru.endsWith('?'));
          assert.ok(matchesTranslation(p, value.toUpperCase()), value);
        }
        assert.ok(!matchesTranslation(p, ''));
        assert.ok(!matchesTranslation(p, p.ru));
      }
    }
  }
  assert.equal(seen.size, 1200);
  assert.equal(patterns.size, 12);
});

test('translations tolerate contractions, allowed variants and adverb order but check the target construction', () => {
  const first = round('present')[0];
  assert.equal(first.ru, 'Я работаю дома.');
  assert.ok(matchesTranslation(first, '  i  WORK from home!  '));
  assert.ok(!matchesTranslation(first, 'I am working at home.'));
  const she = round('third')[0];
  assert.equal(she.answers[0], 'She works at home.');
  assert.ok(!matchesTranslation(she, 'She work at home'));
  assert.match(feedbackFor(she, 'She work at home'), /works/);
  const music = round('present')[3];
  assert.match(feedbackFor(music, 'They listen music'), /пропущено «to»/);
  assert.match(feedbackFor(music, 'They to listen music'), /порядок/);
  assert.ok(matchesTranslation(round('negative')[0], 'He doesn’t work from home.'));
  assert.ok(!matchesTranslation(round('negative')[0], 'He does not works at home'));
  assert.ok(matchesTranslation(round('now')[0], 'They’re working at home right now.'));
  assert.ok(matchesTranslation(round('future')[0], 'Tomorrow, we’ll work at home.'));
  assert.ok(matchesTranslation(round('past')[0], 'Yesterday he worked at home.'));
  assert.ok(matchesTranslation(round('questions')[2], 'Do you drink water?'));
  assert.ok(!matchesTranslation(round('questions')[2], 'You drink water?'));
  const watch = round('present', 3)[1];
  assert.ok(matchesTranslation(watch, watch.answers[0].replace('movies', 'films')));
  const dinner = round('past', 4)[0];
  assert.ok(matchesTranslation(dinner, dinner.answers[0].replace('cooked', 'made')));
  assert.ok(!matchesTranslation(dinner, dinner.answers[0].replace('cooked', 'make')));
  const vegetables = round('past', 4)[5];
  assert.ok(!matchesTranslation(vegetables, vegetables.answers[0].replace('cooked', 'made')));
  assert.equal(round('past', 8)[9].ru, 'Вчера я катался верхом.');
});

test('corrections come after intervening items without changing the first score or causing an endless loop', () => {
  let state = recordTurn(startPractice(), null);
  assert.deepEqual(state.queue.slice(0, 4).map(t => t.index), [1, 2, 3, 0]);
  while (!state.queue[0].retry) state = recordTurn(state, 'ok');
  state = recordTurn(state, 'ok');
  assert.deepEqual(state.corrected, [0]);
  assert.equal(state.first[0], null);
  let tries = 0;
  state = startPractice();
  while (state.queue.length && tries < 21) {
    state = recordTurn(state, null);
    tries++;
  }
  assert.equal(tries, 20);
  assert.equal(state.first.length, roundSize);
  assert.deepEqual(state.corrected, []);
});

test('the learning path shows the next series, a bilingual lesson and specific feedback', () => {
  const { index, intro, note } = preview();
  assert.match(index, /href="#\/learning-path\/translate\/present\/2"/);
  assert.match(index, /7\/10/);
  assert.match(index, /Смешанная практика/);
  assert.match(intro, /работать дома/);
  assert.match(intro, /work at home/);
  assert.match(intro, /К практике/);
  assert.match(note, /I work at home/);
  assert.match(note, /повторения/);
});

test('the Worker grades translations, records a single activity and best score per series, and scopes them to the account', sqliteTest, async t => {
  const { request, db } = await workerApp(t);
  const register = async name => sessionCookie(await request('/auth/register', { method: 'POST',
    body: { name, email: name + '@cardly.test', password: 'Длинная фраза в учебном примере' } }));
  const cookie = await register('learner');
  const other = await register('another');
  const read = async (path, user = cookie) => (await request(path, { cookie: user })).json();
  const save = (body, part = 'present/1', opts) => request('/translations/' + part, { cookie, method: 'POST', body, ...opts });
  const all = round('present').map(p => p.answers[0]);
  const body = { id: randomUUID(), answers: [null, 'wrong answer', ...all.slice(2)], known: 10 };
  assert.equal((await request('/translations')).status, 401);
  assert.equal((await save(body, undefined, { cookie: undefined })).status, 401);
  assert.equal((await save(body, undefined, { headers: { Origin: 'https://wrong.test' } })).status, 403);
  for (const path of ['unknown/1', 'present/0', 'be/11', 'past/01']) assert.equal((await save(body, path)).status, 404);
  for (const bad of [null, { ...body, id: 'x' }, { ...body, answers: all.slice(1) },
    { ...body, answers: Array(10).fill(true) }, { ...body, answers: Array(10).fill('a'.repeat(181)) }]) {
    assert.equal((await save(bad)).status, 400);
  }
  assert.deepEqual(await (await save(body)).json(), { known: 8, total: 10 });
  assert.equal((await save(body)).status, 200);
  assert.equal((await save({ ...body, answers: all })).status, 409);
  assert.equal((await save(body, 'third/1')).status, 409);
  assert.deepEqual((await read('/translations')).progress, [{ series: 'present/1', score: 8 }]);
  assert.deepEqual((await read('/translations', other)).progress, []);
  assert.deepEqual((await read('/progress/activity', other)).activity, []);
  const [activity] = (await read('/progress/activity')).activity;
  assert.deepEqual([activity.sessions, activity.total, activity.known], [1, 10, 8]);
  assert.deepEqual((await read('/progress')).sources, []);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM learning_path_word_progress').get().n, 0);
  assert.equal((await save({ id: randomUUID(), answers: all })).status, 200);
  assert.equal((await save({ ...body, id: randomUUID() })).status, 200);
  assert.deepEqual((await read('/translations')).progress, [{ series: 'present/1', score: 10 }]);
  assert.deepEqual(await (await save({ id: randomUUID(), answers: round('mix', 10).map(p => p.answers[0]) }, 'mix/10')).json(),
    { known: 10, total: 10 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM study_activity').get().n, 4);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM study_activity').all()), /wrong answer|work at home/);
});
