import { plural } from './plural';
import { midnight } from './progress-data';

export type ActivityBucket = {
  at: number;
  sessions: number;
  total: number;
  known: number;
  perfect: number;
  reviews: number;
};
export type ActivityHistory = { now: number; activity: ActivityBucket[] };

export const ranks = [
  { name: 'Новичок', xp: 0 },
  { name: 'Искатель', xp: 50 },
  { name: 'Знаток слов', xp: 200 },
  { name: 'Исследователь', xp: 500 },
  { name: 'Книголюб', xp: 1_000 },
  { name: 'Переводчик', xp: 2_000 },
  { name: 'Лингвист', xp: 5_000 },
  { name: 'Мастер слов', xp: 10_000 },
  { name: 'Легенда Cardly', xp: 25_000 },
];

export function experience(total: number, known: number) {
  return total + known;
}

export function rankAt(xp: number) {
  const next = ranks.findIndex(rank => rank.xp > xp);
  const index = next < 0 ? ranks.length - 1 : next - 1;
  const rank = ranks[index];
  const target = ranks[index + 1];
  return { rank, index, target, fraction: target ? (xp - rank.xp) / (target.xp - rank.xp) : 1 };
}

export type StudyDay = { total: number; known: number; sessions: number };

// A day counts once even when the learner practices several different ways.
// Compare local calendar dates, since two midnights can be 23 or 25 hours apart.
export function studyStats({ now, activity }: ActivityHistory) {
  const today = midnight(now, 0);
  const days = new Map<number, StudyDay>();
  let total = 0, known = 0, sessions = 0, perfect = 0, reviews = 0;
  for (const row of activity) {
    if (row.at > now || !row.total) continue;
    const at = midnight(row.at, 0);
    const day = days.get(at) ?? { total: 0, known: 0, sessions: 0 };
    day.total += row.total;
    day.known += row.known;
    day.sessions += row.sessions;
    days.set(at, day);
    total += row.total;
    known += row.known;
    sessions += row.sessions;
    perfect += row.perfect;
    reviews += row.reviews;
  }
  let longest = 0, current = 0, previous: number | undefined;
  for (const at of [...days.keys()].sort((a, b) => a - b)) {
    current = previous === midnight(at, -1) ? current + 1 : 1;
    longest = Math.max(longest, current);
    previous = at;
  }
  // A learner who practiced yesterday still has today to keep their streak.
  if (previous !== today && previous !== midnight(today, -1)) current = 0;
  const xp = experience(total, known);
  return {
    today, days, current, longest, sessions, known, total, perfect, reviews, xp,
    todayTotal: days.get(today)?.total ?? 0,
    accuracy: total ? Math.round(100 * known / total) : null,
    ...rankAt(xp),
  };
}
export type StudyStats = ReturnType<typeof studyStats>;

export function recentAccuracy({ today, days }: StudyStats, length: number) {
  const first = midnight(today, 1 - length);
  let known = 0, total = 0;
  for (const [at, day] of days) {
    if (at < first || at > today) continue;
    known += day.known;
    total += day.total;
  }
  return { known, total, accuracy: total ? Math.round(100 * known / total) : null };
}

export function achievements({ sessions, longest, known, perfect, reviews, days, xp }: StudyStats) {
  return [
    { id: 'start', title: 'Первый шаг', task: 'Завершить первую тренировку', value: sessions, goal: 1 },
    { id: 'aim', title: 'В яблочко', task: 'Пройти без ошибок тренировку из 5 или более карточек', value: perfect, goal: 1 },
    { id: 'fire', title: 'В ударе', task: 'Заниматься 3 дня подряд', value: longest, goal: 3 },
    { id: 'book', title: 'Первая сотня', task: 'Дать 100 верных ответов', value: known, goal: 100 },
    { id: 'repeat', title: 'Второй круг', task: 'Повторить 20 карточек по расписанию', value: reviews, goal: 20 },
    { id: 'week', title: 'Без пауз', task: 'Заниматься 7 дней подряд', value: longest, goal: 7 },
    { id: 'bolt', title: 'Полный заряд', task: 'Заработать 1 000 XP', value: xp, goal: 1_000 },
    { id: 'gem', title: 'Точно в цель', task: 'Пройти без ошибок 20 тренировок по 5 или более карточек', value: perfect, goal: 20 },
    { id: 'map', title: 'Вокруг света', task: 'Заниматься в 50 разных дней', value: days.size, goal: 50 },
    { id: 'cup', title: 'Чемпион', task: 'Завершить 100 тренировок', value: sessions, goal: 100 },
    { id: 'sun', title: 'Марафон', task: 'Заниматься 30 дней подряд', value: longest, goal: 30 },
    { id: 'crown', title: 'Корона знаний', task: 'Дать 5 000 верных ответов', value: known, goal: 5_000 },
  ] as const;
}
export type Achievement = ReturnType<typeof achievements>[number];

export function dayCount(n: number) {
  return n + ' ' + plural(n, 'день', 'дня', 'дней');
}

export type VocabularyWord = { term: string; definition: string; state: 'known' | 'mastered' | 'learning' };
export type Vocabulary = {
  now: number;
  due: number;
  nextDueAt: number | null;
  hasNewDaily: boolean;
  words: VocabularyWord[];
};
export type VocabularySummary = Omit<Vocabulary, 'words'> & { familiar: number; missed: number };
