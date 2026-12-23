import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';

const { achievements, calendarRange, dayCount, midnight, rankAt, ranks, recentAccuracy, renderProfile, renderRewards, studyStats } =
  await loadModule('tests/profile-fixture.tsx');
const now = new Date(2027, 0, 1, 18).getTime();
const run = (at, total = 5, known = total) => ({
  at, sessions: 1, total, known, reviews: 0, perfect: +(total >= 5 && total === known),
});
const stats = (...activity) => studyStats({ now, activity });

test('an empty profile starts at zero, offers a first lesson and never invents a join date or accuracy', () => {
  const empty = stats();
  assert.deepEqual([empty.xp, empty.todayTotal, empty.longest, empty.current, empty.accuracy], [0, 0, 0, 0, null]);
  assert.equal(empty.index, 0);
  assert.equal(empty.fraction, 0);
  assert.equal(achievements(empty).length, 12);
  assert.ok(achievements(empty).every(item => item.value === 0 && item.goal > 0));
  const html = renderProfile(empty);
  assert.match(html, /&lt;Лера&gt;/);
  assert.match(html, /src="\/avatars\/owl.svg"/);
  assert.match(html, /Новичок/);
  assert.match(html, /Ещё 50 XP/);
  assert.match(html, /href="#\/study-today"/);
  assert.equal((html.match(/data-locked="true"/g) ?? []).length, 6);
  assert.equal((html.match(/aria-current="date"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /NaN|undefined|В Cardly с |<Лера>|>0%<|href="#\/review"/);
});

test('multiple sessions per day, a new year, a missed day and future data do not inflate streaks', () => {
  const daily = Array.from({ length: 7 }, (_, i) => run(midnight(now, i - 10)));
  const yesterday = run(midnight(now, 0) - 1, 3, 1);
  const lastWeek = stats(...daily);
  assert.equal(lastWeek.longest, 7);
  assert.equal(lastWeek.current, 0);
  assert.ok(achievements(lastWeek).some(a => a.id === 'week' && a.value >= a.goal));
  const waiting = stats(yesterday, ...daily);
  assert.equal(waiting.current, 1);
  assert.equal(waiting.todayTotal, 0);
  const result = stats(run(now + 1), run(now, 0), run(now, 2, 0), yesterday,
    { ...run(midnight(now, 0), 6, 4), reviews: 6 }, ...daily.reverse());
  assert.deepEqual([result.total, result.known, result.sessions, result.todayTotal, result.xp], [46, 40, 10, 8, 86]);
  assert.deepEqual([result.accuracy, result.perfect, result.reviews], [87, 7, 6]);
  assert.deepEqual([result.longest, result.current, result.days.size], [7, 2, 9]);
  assert.deepEqual(result.days.get(result.today), { total: 8, known: 4, sessions: 2 });
  assert.deepEqual(recentAccuracy(result, 7), { known: 20, total: 26, accuracy: 77 });
  assert.deepEqual(recentAccuracy(result, 30), { known: 40, total: 46, accuracy: 87 });
  assert.equal(result.rank.name, 'Искатель');
  assert.deepEqual([1, 2, 5, 11, 14, 21, 122].map(dayCount),
    ['1 день', '2 дня', '5 дней', '11 дней', '14 дней', '21 день', '122 дня']);
});

test('midnight follows the learner timezone across DST changes and quarter-hour UTC offsets', t => {
  const old = process.env.TZ;
  t.after(() => { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; });
  for (const [zone, month, day] of [['America/New_York', 2, 8], ['America/New_York', 10, 1],
    ['Asia/Kathmandu', 9, 7], ['Australia/Adelaide', 3, 5]]) {
    process.env.TZ = zone;
    const when = new Date(2026, month, day + 1, 2).getTime();
    const today = midnight(when, 0);
    const result = studyStats({ now: when, activity: [
      run(midnight(today, -2)), run(today), run(Math.floor((today - 1) / 900000) * 900000),
    ] });
    assert.deepEqual([result.current, result.longest, result.todayTotal], [3, 3, 5], zone);
  }
});

test('calendar pages start on Monday, handle leap years and cover consecutive dates even at month end', () => {
  for (const end of [new Date(2024, 1, 29), new Date(2024, 4, 31), new Date(2026, 11, 31)]) {
    for (const period of [3, 6, 12]) {
      let bound = +end;
      for (let page = 0; page < 5; page++) {
        const { first, last, weeks } = calendarRange(+end, period, page);
        assert.equal(last, bound);
        assert.ok(weeks.every(w => w.dates.length === 7 && new Date(w.at).getDay() === 1));
        const visible = weeks.flatMap(w => w.dates).filter(at => at >= first && at <= last);
        assert.equal(visible[0], first);
        assert.equal(visible.at(-1), last);
        assert.ok(visible.every((date, i) => date === midnight(first, i)));
        if (period === 12) assert.ok([365, 366].includes(visible.length));
        bound = midnight(first, -1);
      }
    }
  }
});

test('rank thresholds, last rank and all twelve achievement requirements are reachable', () => {
  assert.equal(ranks.length, 9);
  for (const [i, rank] of ranks.entries()) {
    if (i) assert.equal(rankAt(rank.xp - 1).rank.name, ranks[i - 1].name);
    assert.equal(rankAt(rank.xp).rank.name, rank.name);
    assert.equal(rankAt(rank.xp).fraction, i === ranks.length - 1 ? 1 : 0);
  }
  const veteran = stats(...Array.from({ length: 130 }, (_, i) => ({ ...run(midnight(now, -i), 100), reviews: 10 })));
  assert.equal(veteran.target, undefined);
  assert.equal(veteran.fraction, 1);
  assert.equal(new Set(achievements(veteran).map(a => a.id)).size, 12);
  assert.ok(achievements(veteran).every(a => a.value >= a.goal));
  assert.match(renderProfile(veteran, 0, 0, false), /Высшее звание Cardly/);
  assert.match(renderProfile(veteran, 0, 0, false), /href="#\/learning-path"/);
});

test('the profile shows the familiar word count and prioritizes due reviews', () => {
  const html = renderProfile(stats(run(now)), 2, 12);
  assert.match(html, /<strong>2<\/strong><span>Слова в запасе/);
  assert.match(html, /href="#\/review"/);
  assert.match(html, /Повторить · 12/);
  assert.match(html, /Верно 5 из 5/);
  assert.match(html, /2 из 12/);
});

test('study rewards celebrate only verified new milestones and never repeat them on a stale refresh', () => {
  const first = stats(run(now));
  const html = renderRewards(stats(), first, 5, 5);
  for (const label of ['+10 XP', '1 день подряд', 'Цель на сегодня выполнена', 'Первый шаг', 'В яблочко']) {
    assert.ok(html.includes(label), label);
  }
  const before = stats(run(now, 20));
  const after = stats(run(now, 20), run(now));
  assert.match(renderRewards(before, after, 5, 5), /Новое звание «Искатель»/);
  for (const old of [after, null, stats()]) {
    assert.doesNotMatch(renderRewards(old, after, 5, 5), /Новое достижение|Новое звание/);
  }
});
