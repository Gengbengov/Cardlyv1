import { useActivity } from './activity-context';
import { Icon } from './components';

export function DailySummary() {
  const { stats, goal } = useActivity();
  if (!stats) return null;
  const done = stats.todayTotal >= goal;
  return <a className="daily-summary" data-done={done} href="#/profile">
    {done ? <Icon name="check" /> : <progress value={stats.todayTotal} max={goal} aria-hidden="true" />}
    {done ? 'Дневная цель выполнена' : <span>Сегодня <strong>{stats.todayTotal} из {goal}</strong> ответов</span>}
    <Icon name="chevron" />
  </a>;
}
