import { useState } from 'react';
import { achievements } from './activity';
import type { Achievement, StudyStats, VocabularySummary } from './activity';
import { ActivityCalendar } from './activity-calendar';
import { useActivity } from './activity-context';
import { Badge, StudySymbol } from './awards';
import { Icon, Notice } from './components';
import { useResource } from './data';
import { AccuracyDialog, AwardDialog, EditDialog, RanksDialog, StreakDialog, WordsDialog } from './profile-dialogs';
import type { ProfileProps } from './profile-dialogs';
import { plural } from './plural';
import { avatarSrc } from './profile-settings';
import { midnight } from './progress-data';
import { reviewHref } from './review';
import { useReviewClock } from './use-review-clock';
import './profile.css';

const joined = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const number = new Intl.NumberFormat('ru');

export default function Profile({ level, ...props }: ProfileProps & { level: string }) {
  const { stats, error, refresh } = useActivity();
  const vocabulary = useResource<VocabularySummary>('/progress/vocabulary?summary=1&level=' + level);
  const data = vocabulary.result && 'value' in vocabulary.result ? vocabulary.result.value : null;
  useReviewClock(data?.now, data?.nextDueAt, vocabulary.refresh);
  if (!stats || !data) return <>
    <header className="page-heading"><h1>Мой профиль</h1></header>
    {error ? <Notice result={{ error }} reload={refresh} /> : <Notice result={vocabulary.result} reload={vocabulary.reload} />}
  </>;
  return <ProfileView {...props} stats={stats} vocabulary={data} />;
}

type Popup = 'profile' | 'goal' | 'ranks' | 'words' | 'missed' | 'streak' | 'accuracy' | Achievement['id'] | null;

export function ProfileView({ learner, onSave, stats, vocabulary }: ProfileProps & { stats: StudyStats; vocabulary: VocabularySummary }) {
  const [popup, setPopup] = useState<Popup>(null);
  const [saved, setSaved] = useState('');
  const awards = achievements(stats);
  const active = awards.find(award => award.id === popup);
  const { familiar, missed } = vocabulary;
  const { rank, target, fraction, xp } = stats;
  const close = () => setPopup(null);

  return <div className="profile-page">
    <header className="page-heading">
      <h1>Мой профиль</h1>
      <button type="button" className="button secondary" aria-haspopup="dialog" aria-label="Редактировать профиль"
        onClick={() => setPopup('profile')}><Icon name="edit" /><span>Редактировать</span></button>
    </header>
    <span className="sr-only" role="status">{saved}</span>
    <section className="profile-cover" aria-labelledby="learner-name">
      <div className="profile-scene">
        <button type="button" className="learner-portrait" aria-label="Изменить аватар" aria-haspopup="dialog"
          onClick={() => setPopup('profile')}>
          <img src={avatarSrc(learner.avatar)} alt="" width="120" height="120" />
        </button>
        <div className="learner-info">
          <h2 id="learner-name" title={learner.name}>{learner.name}</h2>
          {learner.registeredAt !== null && <p>В Cardly с {joined.format(learner.registeredAt)}</p>}
          <button type="button" className="profile-rank" aria-haspopup="dialog" onClick={() => setPopup('ranks')}>
            <span className="rank-name">
              <svg viewBox="0 0 24 26" width="22" height="24" aria-hidden="true">
                <path d="M12 1 23 5v8q-1 8-11 12Q2 21 1 13V5Z" fill="#ffca54"/>
                <path d="M12 4 20 7v6q-1 6-8 9-7-3-8-9V7Z" fill="#ef882a"/>
                <path d="m12 6 2 4 4.5.6-3.3 3.2.8 4.5-4-2.2-4 2.2.8-4.5-3.3-3.2L10 10Z" fill="#fff7c2"/>
              </svg>
              {rank.name}<Icon name="chevron" />
            </span>
            <span>{number.format(xp)} XP</span>
            <progress value={fraction} max={1} aria-label="Прогресс звания" />
            <small>{target ? <>Ещё {number.format(target.xp - xp)} XP до звания «{target.name}»</> : 'Высшее звание Cardly'}</small>
          </button>
        </div>
      </div>
      <div className="profile-metrics">
        <button type="button" aria-haspopup="dialog" onClick={() => setPopup('words')}>
          <StudySymbol name="book" />
          <span><strong>{number.format(familiar)}</strong>
            <span>{plural(familiar, 'Слово', 'Слова', 'Слов')} в запасе <Icon name="chevron" /></span></span>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setPopup('streak')}><StudySymbol name="fire" />
          <span><strong>{number.format(stats.current)}</strong>
            <span>{plural(stats.current, 'День', 'Дня', 'Дней')} подряд <Icon name="chevron" /></span></span>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setPopup('accuracy')}><StudySymbol name="aim" />
          <span><strong>{stats.accuracy === null ? '—' : stats.accuracy + '%'}</strong><span>Точность <Icon name="chevron" /></span></span>
        </button>
        <a href="#/progress"><StudySymbol name="practice" />
          <span><strong>{number.format(stats.sessions)}</strong>
            <span>{plural(stats.sessions, 'Тренировка', 'Тренировки', 'Тренировок')} <Icon name="chevron" /></span></span>
        </a>
      </div>
    </section>
    <div className="profile-activity">
      <ActivityCalendar stats={stats} />
      <DailyGoal stats={stats} goal={learner.dailyGoal} vocabulary={vocabulary} edit={() => setPopup('goal')} />
    </div>
    <Achievements awards={awards} open={setPopup} />
    {popup === 'profile' || popup === 'goal' ? <EditDialog learner={learner} close={close}
      goalOnly={popup === 'goal'} onSave={next => {
        onSave(next);
        setSaved(popup === 'goal' ? 'Дневная цель изменена.' : 'Профиль сохранён.');
      }} /> : popup === 'ranks' ? <RanksDialog stats={stats} close={close} />
      : popup === 'streak' ? <StreakDialog stats={stats} close={close}><StudyLink vocabulary={vocabulary} /></StreakDialog>
      : popup === 'accuracy' ? <AccuracyDialog stats={stats} close={close}
        showMissed={missed ? () => setPopup('missed') : undefined} />
      : popup === 'words' || popup === 'missed' ? <WordsDialog close={close}
        initialFilter={popup === 'missed' ? 'learning' : familiar ? 'known' : 'all'} />
      : active && <AwardDialog award={active} close={close} />}
  </div>;
}

function StudyLink({ vocabulary: { due, hasNewDaily } }: { vocabulary: VocabularySummary }) {
  return <a className="button primary" href={due ? reviewHref() : hasNewDaily ? '#/study-today' : '#/learning-path'}>
    <Icon name="play" />{due ? 'Повторить · ' + number.format(due) : hasNewDaily ? 'Заняться 5 минут' : 'Выбрать урок'}
  </a>;
}

function DailyGoal({ stats, goal, vocabulary, edit }: {
  stats: StudyStats; goal: number; vocabulary: VocabularySummary; edit: () => void;
}) {
  const { today, todayTotal, days } = stats;
  const achieved = todayTotal >= goal;
  const monday = midnight(today, -(new Date(today).getDay() + 6) % 7);
  return <section className="profile-section daily-goal" aria-labelledby="daily-heading">
    <header className="profile-bar">
      <h2 id="daily-heading">Цель на сегодня</h2>
      <button type="button" className="icon-button" onClick={edit} aria-label="Изменить дневную цель" aria-haspopup="dialog">
        <Icon name="edit" />
      </button>
    </header>
    <div className="goal-summary">
      <svg className="goal-ring" viewBox="0 0 76 76" width="76" height="76" aria-hidden="true">
        <g fill="none" strokeWidth="7">
          <circle cx="38" cy="38" r="33" stroke="#eaedfa" />
          {todayTotal > 0 && <circle cx="38" cy="38" r="33" transform="rotate(-90 38 38)" pathLength="100"
            stroke={achieved ? '#19a885' : '#4c60dc'} strokeLinecap="round" strokeDasharray={Math.min(100, 100 * todayTotal / goal) + ' 100'} />}
        </g>
        {achieved ? <path d="m24 38 10 10 19-21" fill="none" stroke="#159776" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          : <path d="M42 18 24 41h12l-3 16 19-24H40Z" fill="#ffb428" stroke="#ffb428" strokeWidth="3" strokeLinejoin="round" />}
      </svg>
      <div>
        <strong>{number.format(todayTotal)} <span>{todayTotal > goal ? plural(todayTotal, 'ответ', 'ответа', 'ответов') : 'из ' + goal}</span></strong>
        <p>{todayTotal > goal ? 'Цель в ' + goal + ' ответов выполнена!' : achieved ? 'Цель выполнена!' : 'ответов за день'}</p>
      </div>
    </div>
    <ol className="goal-week" aria-label="Занятия на этой неделе">
      {Array.from({ length: 7 }, (_, i) => {
        const at = midnight(monday, i);
        const done = days.has(at);
        const text = shortDate.format(at) + (done ? ', занятие пройдено' : at > today ? '' : ', без занятия');
        return <li key={at} data-done={done} data-today={at === today} title={text}>
          <span aria-hidden="true">{weekday.format(at)}</span>
          <span className="goal-day">{done ? <Icon name="check" /> : null}</span>
          <span className="sr-only">{text}</span>
        </li>;
      })}
    </ol>
    <StudyLink vocabulary={vocabulary} />
  </section>;
}

function Achievements({ awards, open }: { awards: ReturnType<typeof achievements>; open: (id: Achievement['id']) => void }) {
  const [all, setAll] = useState(false);
  const earned = awards.filter(a => a.value >= a.goal);
  const ordered = [...earned, ...awards.filter(a => a.value < a.goal)];
  return <section className="profile-section achievements" aria-labelledby="awards-heading">
    <header className="profile-bar">
      <h2 id="awards-heading">Достижения <span>{earned.length} из {awards.length}</span></h2>
      <button type="button" className="show-awards" aria-expanded={all} aria-controls="award-list"
        onClick={() => setAll(!all)}>{all ? 'Свернуть' : 'Показать все'} <Icon name={all ? 'up' : 'chevron'} /></button>
    </header>
    <ul className="award-list" id="award-list">
      {(all ? ordered : ordered.slice(0, 6)).map(award => <li key={award.id}>
        <button type="button" onClick={() => open(award.id)} aria-haspopup="dialog">
          <Badge award={award} />
          <strong>{award.title}</strong>
          <span className={all ? 'award-progress' : 'sr-only'}>
            {award.value >= award.goal ? 'Получено' : number.format(award.value) + ' из ' + number.format(award.goal)}
          </span>
        </button>
      </li>)}
    </ul>
  </section>;
}
