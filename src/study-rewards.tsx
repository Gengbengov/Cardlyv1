import { achievements, dayCount, experience } from './activity';
import type { StudyStats } from './activity';
import { useActivity } from './activity-context';
import { Badge } from './awards';
import { Flame, Icon } from './components';

export function StudyRewards({ before, total, known }: { before: StudyStats | null; total: number; known: number }) {
  const { stats, goal } = useActivity();
  const earned = experience(total, known);
  // Only announce milestones when the server snapshot reflects exactly this
  // run. A retry or a second study tab must not trigger an unrelated award.
  const updated = before && stats && stats.sessions === before.sessions + 1 && stats.xp === before.xp + earned;
  const previous = before && achievements(before);
  const unlocked = updated && previous ? achievements(stats).filter((award, i) =>
    award.value >= award.goal && previous[i].value < award.goal) : [];

  return <a href="#/profile" className="surface study-rewards">
    <div aria-live="polite">
      <div className="reward-summary">
        <strong>+{earned} XP</strong>
        {updated && <>
          <span><Flame />{dayCount(stats.current)} подряд</span>
          <span><Icon name={stats.todayTotal >= goal ? 'check' : 'progress'} />
            {stats.todayTotal >= goal ? 'Цель на сегодня выполнена' : 'Сегодня ' + stats.todayTotal + ' из ' + goal + ' ответов'}
          </span>
        </>}
      </div>
      {updated && before.index < stats.index && <p className="new-rank">Новое звание «{stats.rank.name}»</p>}
      {unlocked.length > 0 && <div className="new-awards">
        {unlocked.map(award => <span key={award.id}><Badge award={award} />
          <span>Новое достижение<strong>{award.title}</strong></span>
        </span>)}
      </div>}
    </div>
    <span>Мой профиль <Icon name="chevron" /></span>
  </a>;
}
