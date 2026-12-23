import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { loadModule } from './load-module.mjs';
import { sessionCookie, sqliteTest, workerApp } from './worker-fixture.mjs';

const { practiceForWord } = await loadModule('worker/word-sentences.ts');
const { courses } = await loadModule('src/learning-path-data.ts');
const { findTerm, sentenceLevels, partSize, sentenceCount, sentencesPath, maxSentenceLength, sentenceTiles } = await loadModule('src/word-practice.ts');
const { matchesTranslation, startPractice, recordTurn } = await loadModule('src/translations.ts');
const { a2Overview } = await loadModule('src/a2-overview.ts');

test('A2 grammar guide opens the correct word and highlights the series with that exact example', () => {
  assert.equal(new Set(a2Overview.map(([title]) => title)).size, a2Overview.length);
  for (const [title, sample, term, part] of a2Overview) {
    const lesson = practiceForWord('a2', term);
    const series = lesson.prompts.slice((part - 1) * partSize, part * partSize);
    assert.ok(series.some(p => p.answers[0] === sample), title + ' → ' + term + ' ' + part);
  }
});

for (const level of sentenceLevels) {
  test(level + ' has two translated sets with at least five distinct contexts for every course word', async () => {
    const { cards } = courses.find(c => c.id === level);
    const { scenes, words } = JSON.parse(await readFile(new URL('../worker/word-scenes/' + level + '.json', import.meta.url)));
    assert.equal(partSize, 5);
    assert.equal(sentenceCount, 2 * partSize);
    assert.equal(cards.size, { a2: 1098, b1: 1786 }[level]);
    assert.equal(Object.keys(words).length, cards.size);
    for (const [term, card] of cards) {
      const ids = words[term];
      assert.ok(ids?.length >= partSize, term);
      if (level === 'a2') assert.equal(ids.length, sentenceCount, term);
      assert.equal(ids.length, new Set(ids).size, term);
      for (const index of ids) {
        const [tag, en, ru] = scenes[index];
        assert.match(tag, level === 'a2' ? /^[a-z]+$/ : /^[vpsf]$/, term);
        assert.ok(findTerm(en, term), term + ' in ' + en);
        assert.doesNotMatch(en, /[а-яё]/i);
        assert.match(ru, /[а-яё]/i);
      }
      const info = practiceForWord(level, term);
      assert.equal(info?.term, term, term);
      assert.equal(info.definition, card.definition, term);
      assert.equal(info.prompts.length, sentenceCount, term);
      assert.equal(new Set(info.prompts.map(p => p.ru.toLowerCase())).size, sentenceCount, term);
      assert.equal(new Set(info.prompts.map(p => p.answers[0].toLowerCase())).size, sentenceCount, term);
      assert.equal(new Set(ids.slice(0, partSize).map(id => scenes[id][1])).size, partSize, term);
      assert.equal(new Set(ids.slice(0, partSize).map(id => scenes[id][2])).size, partSize, term);
      assert.equal(new Set(info.prompts.slice(partSize).map(p => p.pattern)).size, partSize, term);
      if (level === 'a2') assert.ok(info.prompts.some(p => p.ru.endsWith('?')), term);
      for (const [i, p] of info.prompts.entries()) {
        const [, en, ru] = scenes[ids[i % ids.length]];
        assert.ok(p.ru.toLowerCase().includes(ru.toLowerCase()), p.ru);
        assert.match(p.ru, /[.?!]$/);
        assert.ok(p.pattern && p.explanation && p.hint && p.vocabulary.en === term, term);
        assert.doesNotMatch(JSON.stringify(p), /undefined|~|\{\w+\}/);
        assert.ok(matchesTranslation(p, sentenceTiles(p.answers[0]).join(' ')), p.answers[0]);
        for (const accept of p.answers) {
          assert.ok(accept.length <= maxSentenceLength, accept);
          assert.ok(accept.toLowerCase().includes(en.toLowerCase()), accept);
          assert.ok(findTerm(accept, term), term + ' in ' + accept);
          assert.equal(accept.endsWith('?'), p.ru.endsWith('?'), accept);
          assert.ok(matchesTranslation(p, accept), accept);
        }
        assert.ok(!matchesTranslation(p, term));
      }
    }
  });
}

test('B1 examples keep the word sense and explain the construction being practised', () => {
  const first = term => practiceForWord('b1', term).prompts.slice(0, partSize);
  for (const prompt of first('unless')) {
    assert.match(prompt.explanation, /unless.*Present Simple/);
    assert.doesNotMatch(prompt.answers[0], /unless .*?\bwill\b/);
  }
  for (const term of ['provided', 'providing']) for (const prompt of first(term)) {
    assert.match(prompt.explanation, /при условии/);
  }
  for (const prompt of first('ought')) assert.match(prompt.pattern, /ought to/);
  for (const prompt of first('used')) assert.doesNotMatch(prompt.answers[0], /\bused to /);
  for (const prompt of first('saw')) assert.match(prompt.ru, /пил/);
  for (const prompt of first('tube')) assert.doesNotMatch(prompt.ru, /метро/);
  for (const prompt of first('customs')) assert.match(prompt.ru, /тамож/i);
  const tag = practiceForWord('b1', 'cheer someone up').prompts.find(p => p.pattern === 'Разделительный вопрос');
  assert.match(tag.answers[0], /, didn't she\?$/);
  assert.ok(matchesTranslation(tag, tag.answers[0].replace("didn't", 'didn’t')));
  assert.ok(!matchesTranslation(tag, tag.answers[0].replace("didn't", "doesn't")));
});

test('word sets highlight the complete expression, even with a person or object in it', () => {
  assert.equal(findTerm('The cart is by the art school.', 'art')[0], 'art');
  assert.equal(findTerm('How can I cheer the children up?', 'cheer someone up')[0], 'cheer the children up');
  assert.equal(findTerm('We should nip the problem in the bud.', 'nip something in the bud')[0], 'nip the problem in the bud');
  assert.equal(findTerm('You ought to take her at her word.', 'take someone at their word')[0], 'take her at her word');
  assert.equal(findTerm('We need more time.', 'me'), null);
});

test('B1 accepts standard written variants and keeps the grammar and the target word', () => {
  const accepts = (answer, text) => matchesTranslation({ answers: [answer] }, text);
  assert.ok(accepts('They will organise a programme.', 'They’ll organize a programme!'));
  assert.ok(accepts('We will not be late.', "we won't be late"));
  assert.ok(accepts('We have travelled to the theatre.', "We've traveled to the theater"));
  assert.ok(accepts('The team is focussed on a goal.', 'The team is focused on a goal.'));
  assert.ok(accepts('He has not recognised his neighbour.', "He hasn't recognized his neighbor"));
  assert.ok(!accepts('They will organise a meeting.', "They'll organised a meeting."));
  assert.ok(!accepts('They will not arrive.', 'They will arrive.'));
  const series = practiceForWord('b1', 'forgive');
  const conditional = series.prompts.find(p => p.answers[0].includes('forgive you if'));
  assert.match(conditional.explanation, /if.*Present Simple/);
  assert.ok(!matchesTranslation(conditional, 'Your friends will forgive you if you will be honest.'));
});

test('a five-item drill repeats an assisted or missed prompt once, keeping its original score', () => {
  let state = startPractice(partSize);
  const attempts = [null, 'correct', null, 'correct', 'retry', 'correct', 'retry'];
  assert.equal(state.queue.length, partSize);
  for (const answer of attempts) state = recordTurn(state, answer);
  assert.equal(state.queue.length, 0);
  assert.deepEqual(state.first, [null, 'correct', null, 'correct', 'correct']);
  assert.deepEqual(state.corrected, [0, 2]);
});

test('account-specific word series preserve old scores, grade on the server and safely handle retries', sqliteTest, async t => {
  const { request, db } = await workerApp(t);
  const register = async name => sessionCookie(await request('/auth/register', { method: 'POST',
    body: { name, email: name + '@cardly.test', password: 'Пример длинной парольной фразы' } }));
  const cookie = await register('first');
  const other = await register('second');
  const term = 'cheer someone up';
  const page = sentencesPath('b1', term);
  const path = part => sentencesPath('b1', term, part);
  const fetchJSON = async (url, user = cookie) => (await request(url, { cookie: user })).json();
  const progress = '/word-translations/b1/progress';
  const save = (body, part = 1) => request(path(part), { cookie, method: 'POST', body });
  const original = db.prepare("INSERT INTO learning_path_progress SELECT id, ?, ?, ? FROM users WHERE name = 'first'");
  original.run('b1', 'previous-lesson', 14);
  original.run('translations', 'past/2', 7);
  assert.equal((await request(page)).status, 401);
  assert.equal((await request(progress)).status, 401);
  const lesson = await fetchJSON(page);
  assert.equal(lesson.term, term);
  assert.deepEqual(lesson.scores, [null, null]);
  assert.equal(lesson.prompts.length, 10);
  const answers = lesson.prompts.map(p => p.answers[0]);
  const attempt = { id: randomUUID(), answers: ['wrong', null, ...answers.slice(2, 5)], known: 5 };
  assert.equal((await request(path(1), { method: 'POST', body: attempt })).status, 401);
  for (const url of ['/word-translations/b1', sentencesPath('b1', '__proto__'), sentencesPath('a2', term),
    sentencesPath('c2', term), '/word-translations/a1/progress']) assert.equal((await request(url, { cookie })).status, 404);
  for (const part of ['0', '01', '3', 'x']) assert.equal((await save(attempt, part)).status, 404);
  for (const body of [null, { ...attempt, id: 'x' }, { ...attempt, answers }, { ...attempt, answers: Array(5).fill(true) },
    { ...attempt, answers: Array(5).fill('a'.repeat(maxSentenceLength + 1)) }]) assert.equal((await save(body)).status, 400);
  assert.deepEqual(await (await save(attempt)).json(), { known: 3, total: 5 });
  assert.equal((await save(attempt)).status, 200);
  assert.equal((await save(attempt, 2)).status, 409);
  assert.equal((await save({ ...attempt, answers: answers.slice(0, 5) })).status, 409);
  const [activity] = (await fetchJSON('/progress/activity')).activity;
  assert.deepEqual([activity.sessions, activity.known, activity.total], [1, 3, 5]);
  assert.deepEqual(await fetchJSON(progress), { progress: [{ term, parts: 1, score: 3 }] });
  assert.equal((await save({ id: randomUUID(), answers: answers.slice(0, 5) })).status, 200);
  assert.equal((await save({ ...attempt, id: randomUUID() })).status, 200);
  assert.equal((await save({ id: randomUUID(), answers: [null, ...answers.slice(6)] }, 2)).status, 200);
  assert.deepEqual((await fetchJSON(page)).scores, [5, 4]);
  assert.deepEqual(await fetchJSON(progress), { progress: [{ term, parts: 2, score: 9 }] });
  assert.deepEqual(await fetchJSON(progress, other), { progress: [] });
  assert.deepEqual((await fetchJSON(page, other)).scores, [null, null]);
  assert.deepEqual(await fetchJSON('/translations'), { progress: [{ series: 'past/2', score: 7 }] });
  assert.equal(db.prepare("SELECT best_score FROM learning_path_progress WHERE course_id = 'b1'").get().best_score, 14);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM learning_path_word_progress').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM study_activity').get().n, 4);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM study_activity').all()), /cheer|wrong/);

  const a2 = 'do the washing-up';
  const a2Page = sentencesPath('a2', a2);
  const a2Progress = '/word-translations/a2/progress';
  assert.equal((await request(a2Page)).status, 401);
  assert.equal((await request(a2Progress)).status, 401);
  assert.deepEqual(await fetchJSON(a2Progress), { progress: [] });
  const a2Lesson = await fetchJSON(a2Page);
  assert.equal(a2Lesson.term, a2);
  assert.deepEqual(a2Lesson.scores, [null, null]);
  for (const part of [1, 2]) {
    const url = sentencesPath('a2', a2, part);
    const answers = a2Lesson.prompts.slice((part - 1) * partSize, part * partSize).map(p => p.answers[0]);
    if (part === 2) answers[2] = null;
    const body = { id: randomUUID(), answers };
    const submit = () => request(url, { cookie, method: 'POST', body });
    assert.deepEqual(await (await submit()).json(), { known: part === 1 ? 5 : 4, total: 5 });
    assert.equal((await submit()).status, 200);
    assert.equal((await save(body, part)).status, 409);
  }
  assert.deepEqual((await fetchJSON(a2Page)).scores, [5, 4]);
  assert.deepEqual(await fetchJSON(a2Progress), { progress: [{ term: a2, parts: 2, score: 9 }] });
  assert.deepEqual(await fetchJSON(a2Progress, other), { progress: [] });
  assert.deepEqual((await fetchJSON(a2Page, other)).scores, [null, null]);
  assert.deepEqual(await fetchJSON(progress), { progress: [{ term, parts: 2, score: 9 }] });
  assert.deepEqual(await fetchJSON('/translations'), { progress: [{ series: 'past/2', score: 7 }] });
  const [after] = (await fetchJSON('/progress/activity')).activity;
  assert.deepEqual([after.sessions, after.known, after.total], [6, 24, 30]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM study_activity').get().n, 6);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM learning_path_word_progress').get().n, 0);
});
