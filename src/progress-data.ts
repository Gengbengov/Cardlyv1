import type { Progress, SourceProgress } from './review';

const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });

// Calendar days follow the device time zone, including 23/25-hour days.
export function midnight(now: number, offset: number) {
  const local = new Date(now);
  return new Date(local.getFullYear(), local.getMonth(), local.getDate() + offset).getTime();
}

export function reviewTime(at: number, now: number) {
  if (at <= now) return 'сейчас';
  const label = at < midnight(now, 1) ? 'сегодня' : at < midnight(now, 2) ? 'завтра' : date.format(at);
  return label + ' в ' + time.format(at);
}

export function sourceLabel(source: string) {
  if (source.startsWith('deck:')) return 'Набор';
  if (source.startsWith('oxford:')) return 'Oxford ' + source.split(':')[1].toUpperCase();
  return 'Курс английского';
}

export function sourceHref(source: string) {
  if (source.startsWith('deck:')) return '#/decks/' + source.slice(5);
  if (source.startsWith('oxford:')) {
    const [, level, topic] = source.split(':');
    return '#/learning-path/' + level + '/oxford/' + topic;
  }
  return '#/learning-path/' + source + '/lessons';
}

export function nextReview(sources: Pick<SourceProgress, 'nextDueAt'>[]) {
  let next: number | null = null;
  for (const { nextDueAt } of sources) {
    if (nextDueAt !== null && (next === null || nextDueAt < next)) next = nextDueAt;
  }
  return next;
}

function days(now: number, first: number) {
  return Array.from({ length: 7 }, (_, index) => {
    const at = midnight(now, index + first);
    return { at, date: date.format(at), weekday: weekday.format(at), total: 0, known: 0 };
  });
}

export function studyWeek({ now, activity, upcoming, sources }: Progress) {
  const past = days(now, -6);
  const future = days(now, 0);
  const pastDays = new Map(past.map(day => [day.at, day]));
  const futureDays = new Map(future.map(day => [day.at, day]));
  for (const { at, total, known } of activity) {
    const day = pastDays.get(midnight(at, 0));
    if (day) {
      day.total += total;
      day.known += known;
    }
  }
  for (const { at, count } of upcoming) {
    const day = futureDays.get(midnight(at, 0));
    if (day) day.total += count;
  }
  const due = sources.reduce((sum, item) => sum + item.due, 0);
  future[0].total += due;
  return {
    past, future, due, next: nextReview(sources),
    seen: sources.reduce((sum, item) => sum + item.seen, 0),
    mastered: sources.reduce((sum, item) => sum + item.mastered, 0),
    total: past.reduce((sum, day) => sum + day.total, 0),
    known: past.reduce((sum, day) => sum + day.known, 0),
    activeDays: past.filter(day => day.total > 0).length,
  };
}
