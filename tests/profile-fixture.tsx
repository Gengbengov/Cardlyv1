import { renderToStaticMarkup } from 'react-dom/server.edge';
import { ActivityContext } from '../src/activity-context';
import type { StudyStats } from '../src/activity';
import { ProfileView } from '../src/profile';
import { StudyRewards } from '../src/study-rewards';

export * from '../src/activity';
export { calendarRange } from '../src/activity-calendar';
export { midnight } from '../src/progress-data';

export function renderProfile(stats: StudyStats, familiar = 0, due = 0, hasNewDaily = true) {
  const learner = { name: '<Лера>', avatar: 'owl', dailyGoal: 10, registeredAt: null } as const;
  const vocabulary = { now: stats.today, due, hasNewDaily, nextDueAt: null, familiar, missed: 0 };
  return renderToStaticMarkup(<ProfileView stats={stats} learner={learner} onSave={() => {}} vocabulary={vocabulary} />);
}

export function renderRewards(before: StudyStats | null, stats: StudyStats | null, total: number, known: number) {
  return renderToStaticMarkup(<ActivityContext.Provider value={{ stats, goal: 5, refresh: () => {} }}>
    <StudyRewards before={before} total={total} known={known} />
  </ActivityContext.Provider>);
}
