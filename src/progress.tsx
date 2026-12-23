import { useState } from 'react';
import { experience } from './activity';
import { Icon, Notice, SearchBox, cardCount, normalizeQuery } from './components';
import { DailySummary } from './daily-summary';
import { useResource } from './data';
import { nextReview, reviewTime, sourceHref, sourceLabel, studyWeek } from './progress-data';
import { masteredStage, reviewHref, reviewLimit } from './review';
import type { CardFilter, Progress, ReviewPage, SourceProgress } from './review';
import { SpokenText } from './speech-controls';
import { useReviewClock } from './use-review-clock';
import './progress.css';

type Week = ReturnType<typeof studyWeek>;

export default function ProgressPage() {
  const { result, reload, refresh } = useResource<Progress>('/progress');
  const progress = result && 'value' in result ? result.value : null;
  useReviewClock(progress?.now, progress && nextReview(progress.sources), refresh);

  return <>
    <header className="page-heading progress-heading"><h1>Мой прогресс</h1><DailySummary /></header>
    {progress ? <ProgressOverview progress={progress} /> : <Notice result={result} reload={reload} />}
  </>;
}

export function ProgressOverview({ progress }: { progress: Progress }) {
  const week = studyWeek(progress);
  const { now, sources } = progress;
  const { due, seen, mastered, next, total, known, activeDays } = week;
  const upcoming = sources.find(item => item.nextDueAt === next);
  return <>
    <section className="progress-plan" aria-label="План занятий">
      <div className="feature progress-intro">
        <span className="feature-label"><Icon name="clock" />Интервальное повторение</span>
        {due > 0 ? <>
          <h2>Пора повторить</h2>
          <p>В очереди {cardCount(due)}.{due > reviewLimit ? ' За одно занятие пройдём ' + reviewLimit + '.' : ''}</p>
          <a className="button feature-button" href={reviewHref()}><Icon name="play" />Начать повторение</a>
        </> : seen ? <>
          <h2>Всё по плану</h2>
          <p>{next ? 'Следующее повторение ' + reviewTime(next, now) + '.' : 'Карточек для повторения пока нет.'}</p>
          <a className="button feature-button" href={upcoming ? sourceHref(upcoming.source) : '#/learning-path'}>
            {upcoming?.source.startsWith('deck:') ? 'Открыть набор' : upcoming?.source.startsWith('oxford:') ? 'Открыть тему' : 'Продолжить учёбу'}
          </a>
        </> : <>
          <h2>{total ? 'Добавьте карточки в план' : 'Первая тренировка'}</h2>
          <p>Завершите занятие в наборе или уроке. Для каждой карточки появится дата повторения.</p>
          <a className="button feature-button" href="#/study-today"><Icon name="play" />Начать с пяти слов</a>
        </>}
      </div>
      <WeekChart week={week} />
    </section>
    <dl className="surface progress-stats">
      <div><dt>Дней занятий</dt><dd>{activeDays} <small>из 7</small></dd></div>
      <div><dt>Верно за неделю</dt><dd>{total ? Math.round(known / total * 100) + '%' : '—'}
        {total > 0 && <small> {known} из {total}</small>}</dd></div>
      <div><dt>Карточек в изучении</dt><dd>{seen - mastered}</dd></div>
      <div><dt>Закреплено карточек</dt><dd>{mastered}</dd></div>
    </dl>
    <details className="progress-help">
      <summary>Как работает повторение?</summary>
      <p>После первого верного ответа карточка вернётся через 3 дня. Если вспомните её в срок или позже, интервалы вырастут до 7, 14, 30 и 60 дней.</p>
      <p>После трёх таких ответов подряд карточка считается закреплённой. Ошибка возвращает её в изучение и назначает повторение в течение суток. Досрочный верный ответ не сдвигает дату.</p>
      <p>В статистику за неделю входит итоговый этап каждой завершённой тренировки. Повтор ошибок внутри занятия не меняет оценку.</p>
    </details>
    {sources.length > 0 ? <SourceList sources={sources} now={now} /> : <section className="progress-empty surface">
      <h2>Наборы и курсы</h2>
      <p>Здесь можно следить за карточками из курса английского, личных наборов и групп.</p>
      <div className="actions"><a className="button secondary" href="#/">Моя библиотека</a>
        <a className="button secondary" href="#/learning-path">К урокам</a></div>
    </section>}
  </>;
}

function WeekChart({ week }: { week: Week }) {
  const [plan, setPlan] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const days = plan ? week.future : week.past;
  const today = plan ? 0 : 6;
  const chosen = days.find(day => day.at === selected) ?? days[today];
  const peak = Math.max(1, ...days.map(day => day.total));
  const todayPlan = plan && chosen === days[today] && chosen.total > week.due;
  return <div className="week-chart surface">
    <div className="week-switch" role="group" aria-label="Период графика">
      {[false, true].map(option => <button key={String(option)} type="button" aria-pressed={option === plan}
        onClick={() => { setPlan(option); setSelected(null); }}>{option ? 'План повторений' : 'За 7 дней'}</button>)}
    </div>
    <div className="week-bars" role="group" aria-label={plan ? 'Карточки по дням' : 'Ответы по дням'}>
      {days.map((day, index) => <button key={day.at} type="button" aria-pressed={day === chosen}
        aria-current={index === today ? 'date' : undefined}
        onClick={() => setSelected(day.at)}>
        <strong>{day.total}</strong>
        <span className="week-track" aria-hidden="true">
          <span style={{ height: day.total ? Math.max(5, 100 * day.total / peak) + '%' : 0 }} />
        </span>
        <span>{day.weekday}<span className="sr-only">, {day.date}
          {plan ? ', к повторению ' + cardCount(day.total) : ', верно ' + day.known + ' из ' + day.total}
        </span></span>
      </button>)}
    </div>
    <div className="week-detail" role="status">
      <strong>{chosen === days[today] ? 'Сегодня' : chosen.date}</strong>
      {todayPlan ? `Сейчас ${week.due} · Позже ${chosen.total - week.due}`
        : plan ? chosen.total ? 'К повторению ' + cardCount(chosen.total) : 'Нет повторений'
          : chosen.total ? <>Верно {chosen.known} из {chosen.total}<span>+{experience(chosen.total, chosen.known)} XP</span></> : 'Пока без занятий'}
    </div>
  </div>;
}

const cardStates: Record<CardFilter, string> = {
  all: 'Все карточки', missed: 'С ошибками', due: 'К повторению', learning: 'В изучении', mastered: 'Закреплено',
};

export function cardMatches(item: SourceProgress, state: CardFilter) {
  if (state === 'all') return item.seen;
  if (state === 'learning') return item.seen - item.mastered;
  return item[state];
}

function SourceList({ sources, now }: { sources: SourceProgress[]; now: number }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [state, setState] = useState<CardFilter>('all');
  const [limit, setLimit] = useState(10);
  const search = normalizeQuery(query);
  const rows = sources.filter(item => {
    const { source, title } = item;
    const type = source.startsWith('deck:') ? 'decks' : 'courses';
    return (filter === 'all' || filter === type) && cardMatches(item, state) > 0 &&
      (!search || normalizeQuery(sourceLabel(source) + ' ' + title).includes(search));
  });
  const count = rows.reduce((sum, item) => sum + cardMatches(item, state), 0);
  function reset() {
    setQuery('');
    setFilter('all');
    setState('all');
    setLimit(10);
  }
  return <section className="progress-sources" aria-labelledby="progress-sources-title">
    <div className="section-bar">
      <h2 id="progress-sources-title">Наборы и курсы</h2>
      <div className="progress-tools">
        <SearchBox label="Название или уровень" value={query} onChange={value => { setQuery(value); setLimit(10); }} />
        <select aria-label="Показывать прогресс" value={filter} onChange={e => { setFilter(e.target.value); setLimit(10); }}>
          <option value="all">Все разделы</option><option value="decks">Наборы</option>
          <option value="courses">Курс английского</option>
        </select>
        <select aria-label="Статус карточек" value={state} onChange={e => { setState(e.target.value as CardFilter); setLimit(10); }}>
          {Object.entries(cardStates).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </div>
    </div>
    {(search || filter !== 'all' || state !== 'all') && <div className="progress-matches">
      <span role="status">{count ? cardCount(count) : 'Подходящих карточек нет'}</span>
      <button type="button" className="text-button" onClick={reset}>Сбросить фильтры</button>
    </div>}
    {rows.length > 0 && <ul className="surface progress-list">
      {rows.slice(0, limit).map(item => <SourceRow key={item.source} item={item} now={now} state={state} />)}
    </ul>}
    {rows.length > limit && <button type="button" className="button secondary more-button"
      onClick={() => setLimit(value => value + 10)}>Показать ещё</button>}
  </section>;
}

function SourceRow({ item, now, state }: { item: SourceProgress; now: number; state: CardFilter }) {
  const [open, setOpen] = useState(false);
  const { source, seen, size, mastered, missed, title, due, nextDueAt } = item;
  return <li>
    <div className="source-row">
      <button type="button" className="source-expand" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" />
        <span className="source-title"><small>{sourceLabel(source)}{state !== 'all' && ' · ' + cardCount(cardMatches(item, state))}</small>
          <strong>{title}</strong></span>
        <span className="source-meter">
          <span>Пройдено {seen} из {size}</span>
          <span className="source-track" aria-hidden="true">
            <span style={{ width: 100 * mastered / size + '%' }} />
            <span style={{ width: 100 * (seen - mastered) / size + '%' }} />
          </span>
          <span>Закреплено {mastered}{missed > 0 && <span className="source-missed">С ошибкой {missed}</span>}</span>
        </span>
      </button>
      {due > 0 ? <a className="button secondary" href={reviewHref(source)} aria-label={'Повторить ' + cardCount(due) + ', ' + title}>
        Повторить · {due}</a> : nextDueAt && <span className="source-next">Повторение {reviewTime(nextDueAt, now)}</span>}
    </div>
    {open && <SourceCards key={now + state} source={source} state={state} />}
  </li>;
}

function SourceCards({ source, state }: { source: string; state: CardFilter }) {
  const [offset, setOffset] = useState(0);
  const { result, reload } = useResource<ReviewPage>('/progress/cards?source=' + encodeURIComponent(source) + '&offset=' + offset + '&state=' + state);
  const page = result && 'value' in result ? result.value : null;
  return <div className="source-detail">
    <a className="back" href={sourceHref(source)}>Открыть {source.startsWith('deck:') ? 'набор' : source.startsWith('oxford:') ? 'тему' : 'уроки'}</a>
    {!page ? <Notice result={result} reload={reload} /> : <>
      {!page.cards.length && <p className="muted">Нет карточек с таким статусом.</p>}
      <ul>{page.cards.map(({ key, card, dueAt, stage, attempts, successes, correct }) => <li key={key}>
        <div><SpokenText text={card.term} strong /><span>{card.definition}</span></div>
        <div><strong className={!correct ? 'source-missed' : undefined}>
          {!correct ? 'С ошибкой' : stage >= masteredStage ? 'Закреплено' : 'В изучении'}
        </strong><span>Верно {successes} из {attempts}</span></div>
        <span className={dueAt <= page.now ? 'tile-due' : ''}>Повторить {reviewTime(dueAt, page.now)}</span>
      </li>)}</ul>
      {(offset > 0 || page.hasMore) && <div className="actions">
        <button className="button secondary" type="button" disabled={!offset} onClick={() => setOffset(offset - reviewLimit)}>Назад</button>
        <button className="button secondary" type="button" disabled={!page.hasMore} onClick={() => setOffset(offset + reviewLimit)}>Дальше</button>
      </div>}
    </>}
  </div>;
}
