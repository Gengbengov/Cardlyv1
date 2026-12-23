import { useResource } from './data';
import { nextReview, reviewTime } from './progress-data';
import { reviewHref } from './review';
import type { SourceProgress } from './review';
import { useReviewClock } from './use-review-clock';

type LevelSchedule = { now: number; sources: Omit<SourceProgress, 'title' | 'size'>[] };

export function useLevelSchedule(level: string, byTopic = false) {
  const { result, refresh } = useResource<LevelSchedule>('/progress/level/' + level + (byTopic ? '?topics=1' : ''));
  const data = result && 'value' in result ? result.value : null;
  useReviewClock(data?.now, data && nextReview(data.sources), refresh);
  return { now: data?.now ?? Date.now(), sources: new Map(data?.sources.map(item => [item.source, item])) };
}

export function PathSchedule({ source, size }: { source: string; size: number }) {
  const byTopic = source.startsWith('topic:');
  const { now, sources } = useLevelSchedule(byTopic ? source.split(':')[1] : source, byTopic);
  const item = sources.get(source);
  if (!item) return null;
  return <div className="deck-schedule path-schedule">
    <span>Пройдено <strong>{item.seen} из {size}</strong></span>
    <span>Закреплено <strong>{item.mastered}</strong></span>
    {item.due ? <a href={reviewHref(source)}>Повторить сейчас · {item.due}</a>
      : item.nextDueAt && <span>Повторение {reviewTime(item.nextDueAt, now)}</span>}
    <a href="#/progress">Мой прогресс</a>
  </div>;
}
