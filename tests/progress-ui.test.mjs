import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';

const { renderProgress, renderBatch, nextInterval, studyWeek, sourceHref, reviewTime, midnight,
  summarize, withAlternativeTerms, reviewAnswers, dictationCards } = await loadModule('tests/progress-fixture.tsx');
const now = new Date(2026, 11, 18, 12, 12).getTime();
const empty = { now, sources: [], activity: [], upcoming: [] };
const source = {
  source: 'oxford:a1:people', title: 'Люди', seen: 30, size: 48, mastered: 15, due: 21, nextDueAt: midnight(now, 2),
};

test('dashboard separates the current queue, future deadlines and actual answers across local midnights', () => {
  const data = {
    now, sources: [source],
    activity: [
      { at: midnight(now, -6) - 1, total: 100, known: 99 },
      { at: midnight(now, -6), total: 2, known: 0 },
      { at: midnight(now, 0) - 1, total: 5, known: 4 },
      { at: midnight(now, 0), total: 3, known: 2 },
      { at: now, total: 10, known: 9 },
    ],
    upcoming: [
      { at: now + 1000, count: 1 }, { at: midnight(now, 1), count: 4 },
      { at: midnight(now, 7) - 1, count: 2 }, { at: midnight(now, 7), count: 500 },
    ],
  };
  const week = studyWeek(data);
  assert.deepEqual(week.past.map(day => day.total), [2, 0, 0, 0, 0, 5, 13]);
  assert.deepEqual(week.future.map(day => day.total), [22, 4, 0, 0, 0, 0, 2]);
  assert.deepEqual([week.total, week.known, week.activeDays, week.due, week.seen, week.mastered], [20, 15, 3, 21, 30, 15]);
  assert.equal(reviewTime(now, now), 'сейчас');
  assert.match(reviewTime(now + 1000, now), /^сегодня/);
  assert.match(reviewTime(midnight(now, 1), now), /^завтра/);
  const html = renderProgress(data);
  assert.match(html, /href="#\/review"/);
  assert.match(html, /href="#\/review\?source=oxford%3Aa1%3Apeople"/);
  assert.match(html, /21 карточка/);
  assert.match(html, /75%/);
  assert.match(html, /План повторений/);
  assert.match(html, /Пройдено 30 из 48/);
  assert.match(html, /Закреплено 15/);
  assert.equal((html.match(/aria-current="date"/g) ?? []).length, 1);
});

test('calendar grouping respects the short and long daylight-saving days', t => {
  const old = process.env.TZ;
  t.after(() => { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; });
  process.env.TZ = 'America/New_York';
  for (const [month, day, hours] of [[2, 8, 23], [10, 1, 25]]) {
    const when = new Date(2026, month, day, 12).getTime();
    const next = midnight(when, 1);
    assert.equal(next - midnight(when, 0), hours * 3600000);
    const result = studyWeek({ ...empty, now: when, upcoming: [{ at: next - 1, count: 1 }, { at: next, count: 2 }] });
    assert.deepEqual(result.future.map(item => item.total), [1, 2, 0, 0, 0, 0, 0]);
  }
});

test('empty and up-to-date states provide working paths without a bogus score or review action', () => {
  const intro = renderProgress(empty);
  assert.match(intro, /href="#\/study-today"/);
  assert.doesNotMatch(intro, /href="#\/review|NaN|0%/);
  const done = renderProgress({ ...empty, sources: [{ ...source, due: 0, nextDueAt: now + 300000 }] });
  assert.match(done, /Следующее повторение сегодня/);
  assert.doesNotMatch(done, /href="#\/review/);
  assert.match(renderBatch({ now, cards: [], hasMore: false }), /href="#\/progress"/);
  assert.equal(sourceHref('deck:123'), '#/decks/123');
  assert.equal(sourceHref('oxford:a1:people'), '#/learning-path/a1/oxford/people');
  assert.equal(sourceHref('c2'), '#/learning-path/c2/lessons');
});

test('review cards show the original source, translated front and actual next interval with grading locked until reveal', t => {
  const previous = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(nextInterval), [3, 7, 14, 30, 60, 60]);
  const page = { now, hasMore: false, cards: [{ ...source, stage: 2, key: 'aunt', revision: null, dueAt: now,
    card: { term: 'aunt', definition: 'тётя' } }] };
  const html = renderBatch(page);
  assert.match(html, /Oxford A1 · Люди/);
  assert.match(html, /<strong>тётя<\/strong>/);
  assert.doesNotMatch(html, /speech-button/);
  assert.match(html, /через 14 дней/);
  assert.match(html, /через день/);
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
  assert.deepEqual(reviewAnswers(page, [{ term: 'aunt', index: 0, correct: true }]),
    [{ source: source.source, key: 'aunt', revision: null, dueAt: now, correct: true }]);
  assert.throws(() => reviewAnswers(page, [{ term: 'aunt', correct: true }]), /карточку/);
});

test('a reversed dictation, skipped item, alternatives and shuffled duplicate terms keep their original indices', () => {
  const cards = [
    { index: 0, term: 'слово', definition: 'ошибка' },
    { index: 1, term: 'банк', definition: 'bank' },
    { index: 2, term: 'bank', definition: 'берег' },
    { index: 3, term: 'shore', definition: 'берег' },
  ];
  const ready = withAlternativeTerms(dictationCards(cards, 'heart-course-1234567890abcdef'));
  assert.deepEqual(ready.map(c => c.index), [1, 2, 3]);
  const graded = summarize([{ card: ready[1], correct: true }, null, { card: ready[0], correct: false }]);
  assert.deepEqual(graded.wordAnswers, [
    { term: 'bank', correct: true, index: 2 },
    { term: 'bank', correct: false, index: 1 },
  ]);
});
