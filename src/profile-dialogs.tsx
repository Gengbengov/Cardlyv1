import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { dayCount, ranks, recentAccuracy } from './activity';
import type { Achievement, StudyStats, Vocabulary, VocabularyWord } from './activity';
import { Badge, StudySymbol } from './awards';
import { Icon, normalizeQuery, Notice, SearchBox } from './components';
import { api, message, useResource } from './data';
import { plural } from './plural';
import { avatars, avatarSrc, dailyGoals } from './profile-settings';
import type { Avatar, Learner, ProfileChange } from './profile-settings';
import { SpokenText } from './speech-controls';

type Popup = { close: () => void };

function Dialog({ title, close, busy, controls, children }: Popup & {
  title: string; busy?: boolean; controls?: ReactNode; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog className="profile-dialog" ref={ref} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}
    onClick={event => { if (!busy && event.target === event.currentTarget) close(); }}>
    <div className="dialog-content">
      <div className="dialog-top">
        <header className="profile-bar">
          <h2 id={heading}>{title}</h2>
          <button className="icon-button" type="button" aria-label="Закрыть" disabled={busy} onClick={close}>
            <Icon name="close" />
          </button>
        </header>
        {controls}
      </div>
      {children}
    </div>
  </dialog>;
}

export type ProfileProps = { learner: Learner; onSave: (next: Learner) => void };

export function EditDialog({ learner, onSave, goalOnly, close }: Popup & ProfileProps & { goalOnly: boolean }) {
  const [initial] = useState(learner);
  const [name, setName] = useState(learner.name);
  const [avatar, setAvatar] = useState(learner.avatar);
  const [goal, setGoal] = useState(learner.dailyGoal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const nextName = name.trim().normalize('NFC');
    const change: ProfileChange = {};
    if (goalOnly) {
      if (goal !== initial.dailyGoal) change.dailyGoal = goal;
    } else {
      if (nextName !== initial.name) change.name = nextName;
      if (avatar !== initial.avatar) change.avatar = avatar;
    }
    if (!Object.keys(change).length) return close();
    setError('');
    setBusy(true);
    try {
      onSave(await api<Learner>('/account/profile', 'PATCH', change));
      close();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return <Dialog close={close} title={goalOnly ? 'Дневная цель' : 'Редактировать профиль'} busy={busy}>
    <form onSubmit={save} className="profile-form">
      {goalOnly ? <>
        <p>Сколько ответов в день вы хотите давать? Учитываются ответы в конце каждой тренировки, в том числе с ошибками.</p>
        <fieldset className="goal-options" disabled={busy}>
          <legend>Ответов в день</legend>
          {dailyGoals.map(option => <label key={option}>
            <input type="radio" name="dailyGoal" value={option} checked={goal === option} onChange={() => setGoal(option)} />
            <span>{option}</span>
          </label>)}
        </fieldset>
        <p>Для серии достаточно завершить одно занятие за день.</p>
      </> : <>
        <fieldset className="avatar-options" disabled={busy}>
          <legend>Аватар</legend>
          {(Object.keys(avatars) as Avatar[]).map(option => <label key={option}>
            <input type="radio" name="avatar" value={option} checked={avatar === option} onChange={() => setAvatar(option)} />
            <img src={avatarSrc(option)} width="64" height="64" alt={avatars[option]} />
          </label>)}
        </fieldset>
        <label>Имя
          <input value={name} name="name" autoComplete="nickname" required maxLength={160} disabled={busy}
            onChange={event => setName(event.target.value)} aria-describedby="name-visibility" />
        </label>
        <p id="name-visibility">Это имя видят участники ваших групп. Статистика доступна только вам.</p>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="button secondary" disabled={busy} onClick={close}>Отмена</button>
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
      </div>
    </form>
  </Dialog>;
}

export function RanksDialog({ stats, close }: Popup & { stats: StudyStats }) {
  return <Dialog title="Звания Cardly" close={close}>
    <p>У вас <strong>{stats.xp.toLocaleString('ru')} XP</strong>. Каждый ответ приносит 1 XP, верный — ещё 1 XP. В тренировке из нескольких этапов учитывается последний.</p>
    <ol className="rank-list">
      {ranks.map(({ name, xp }, index) => <li key={xp} aria-current={stats.index === index ? 'step' : undefined}>
        <Icon name={stats.index >= index ? 'check' : 'lock'} />
        <strong>{name}</strong><span>{xp.toLocaleString('ru')} XP</span>
      </li>)}
    </ol>
  </Dialog>;
}

export function AwardDialog({ award, close }: Popup & { award: Achievement }) {
  const done = award.goal <= award.value;
  return <Dialog title={award.title} close={close}>
    <div className="award-detail">
      <Badge award={award} />
      <strong>{done ? 'Награда получена' : 'Как получить'}</strong>
      <p>{award.task}</p>
      <progress value={Math.min(award.goal, award.value)} max={award.goal} aria-label={award.title} />
      <span>{Math.min(award.goal, award.value).toLocaleString('ru')} из {award.goal.toLocaleString('ru')}</span>
    </div>
  </Dialog>;
}

export function StreakDialog({ stats, close, children }: Popup & { stats: StudyStats; children: ReactNode }) {
  return <Dialog title="Серия занятий" close={close}>
    <div className="streak-record"><StudySymbol name="fire" />
      <div><strong>{dayCount(stats.current)} подряд</strong>
        <p>Личный рекорд — {dayCount(stats.longest)}</p></div>
    </div>
    <p>{stats.todayTotal ? 'Сегодняшнее занятие уже в зачёте. Возвращайтесь завтра, чтобы продолжить серию.'
      : stats.current ? 'Вчера вы занимались. Завершите тренировку до полуночи, чтобы продолжить серию.'
        : 'Завершите сегодня одну тренировку, чтобы начать серию.'}</p>
    <p>За день по местному времени засчитывается одна отметка. После дня без занятий серия начинается заново. Рекорд и награды сохраняются.</p>
    {children}
  </Dialog>;
}

export function AccuracyDialog({ stats, showMissed, close }: Popup & { stats: StudyStats; showMissed?: () => void }) {
  const periods = [
    { label: 'За 7 дней', result: recentAccuracy(stats, 7) },
    { label: 'За 30 дней', result: recentAccuracy(stats, 30) },
    { label: 'За всё время', result: stats },
  ];
  return <Dialog title="Точность ответов" close={close}>
    <dl className="accuracy-list">
      {periods.map(({ label, result }) => <div key={label}>
        <dt>{label}</dt>
        <dd><span>{result.total ? <>Верно {result.known.toLocaleString('ru')} из {result.total.toLocaleString('ru')}</> : 'Без занятий'}</span>
          <strong>{result.accuracy === null ? '—' : result.accuracy + '%'}</strong>
          <progress aria-hidden="true" value={result.known} max={result.total || 1} />
        </dd>
      </div>)}
    </dl>
    <p>Точность показывает долю верных ответов в завершённых тренировках. В занятиях из нескольких этапов учитывается последний.</p>
    {showMissed ? <button type="button" className="button primary" onClick={showMissed}>Слова с ошибками</button>
      : <a className="button primary" href="#/progress">Мой прогресс</a>}
  </Dialog>;
}

const states = { known: 'Знаю', mastered: 'Закреплено', learning: 'С ошибкой' };
const alphabet = new Intl.Collator('en');

export function WordsDialog({ initialFilter, close }: Popup & { initialFilter: 'known' | 'learning' | 'all' }) {
  const { result, reload } = useResource<Vocabulary>('/progress/vocabulary');
  const words = result && 'value' in result ? result.value.words : null;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>(initialFilter);
  const [hide, setHide] = useState(false);
  const [limit, setLimit] = useState(25);
  const toolbar = useRef<HTMLDivElement>(null);
  function resetList() {
    setLimit(25);
    toolbar.current?.closest('dialog')?.scrollTo(0, 0);
  }
  const term = normalizeQuery(query);
  const sorted = useMemo(() => words ? [...words].sort((a, b) => alphabet.compare(a.term, b.term)) : [], [words]);
  const rows = sorted.filter(word =>
    (filter === 'all' || word.state === filter || (filter === 'known' && word.state === 'mastered')) &&
    (!term || normalizeQuery(word.term).includes(term) || normalizeQuery(word.definition).includes(term)));
  const controls = words?.length ? <>
      <div className="word-filters" ref={toolbar}>
        <SearchBox label="Слово или перевод" value={query} onChange={value => { resetList(); setQuery(value); }} />
        <select aria-label="Статус слова" value={filter} onChange={event => { resetList(); setFilter(event.target.value); }}>
          <option value="all">Все слова</option>
          {Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <div className="word-actions">
        <p role="status">{rows.length.toLocaleString('ru')} {plural(rows.length, 'слово', 'слова', 'слов')}</p>
        <label><input type="checkbox" checked={hide} onChange={event => setHide(event.target.checked)} />Скрыть переводы</label>
      </div>
  </> : null;
  return <Dialog title="Мой словарь" close={close} controls={controls}>
    <details className="word-explainer">
      <summary>Как считаются слова?</summary>
      <p>Cardly распознаёт отдельные английские слова на обеих сторонах карточки. Повторы считаются один раз.</p>
      <p>В запас входят слова, на которые вы в последний раз ответили верно хотя бы в одном наборе или курсе. Три успешных ответа по расписанию закрепляют слово.</p>
      <p>Скрывайте переводы для самопроверки. Она не меняет статистику и расписание.</p>
    </details>
    {!words ? <Notice result={result} reload={reload} /> : words.length ? <>
      {!rows.length && <p>Совпадений нет. Измените запрос или выберите другой статус.</p>}
      <ul className="personal-words">
        {rows.slice(0, limit).map(({ term, definition, state }) => <li key={term}>
          <div><SpokenText text={term} lang="en" strong />
            {hide ? <Translation term={term} definition={definition} /> : <span>{definition}</span>}
          </div>
          <span data-state={state}>{states[state]}</span>
        </li>)}
      </ul>
      {rows.length > limit && <button type="button" className="button secondary" onClick={() => setLimit(limit + 25)}>Показать ещё</button>}
    </> : <a className="button primary" href="#/study-today">Начать с пяти слов</a>}
  </Dialog>;
}

function Translation({ term, definition }: Pick<VocabularyWord, 'term' | 'definition'>) {
  const [shown, setShown] = useState(false);
  return <button className="word-reveal" type="button" aria-expanded={shown} onClick={() => setShown(!shown)}>
    <Icon name={shown ? 'hide' : 'show'} />
    {shown ? definition : 'Показать перевод'}<span className="sr-only"> для «{term}»</span>
  </button>;
}
