import { createContext, useContext, useMemo } from 'react';
import { studyStats } from './activity';
import type { ActivityHistory, StudyStats } from './activity';
import { useResource } from './data';
import { useReviewClock } from './use-review-clock';

type Activity = { stats: StudyStats | null; error?: string; goal: number; refresh: () => void };
export const ActivityContext = createContext<Activity>({ stats: null, goal: 10, refresh: () => {} });

export function useActivity() {
  return useContext(ActivityContext);
}

// Share one snapshot between navigation, the library and study results.
// The word list is only requested when the learner opens their dictionary.
export function useActivityHistory(goal: number) {
  const { result, refresh } = useResource<ActivityHistory>('/progress/activity');
  const history = result && 'value' in result ? result.value : null;
  useReviewClock(history?.now, null, refresh);
  const stats = useMemo(() => history && studyStats(history), [history]);
  const error = result && 'error' in result ? result.error : undefined;
  return useMemo(() => ({ stats, refresh, error, goal }), [stats, refresh, error, goal]);
}
