import { useState } from 'react';
import { CardMark, DeckTiles, Icon, Notice, SearchBox, cardCount, normalizeQuery } from './components';
import { DailySummary } from './daily-summary';
import { useDeckPages, useResource } from './data';
import type { LibraryPage } from './data';
import { draftSlots, readDraft, draftKey } from './drafts';
import { exampleCards } from './example';
import { Preview } from './preview';
import { reviewTime } from './progress-data';
import { reviewHref } from './review';
import type { ReviewSummary } from './review';
import { useReviewClock } from './use-review-clock';

export const dailyStudyRoute = '/study-today';
const pageSize = 12;

export default function Library({ draftScope, verifyEmail, level }: { draftScope: string | null; verifyEmail: boolean; level: string }) {
  const { result, reload } = useResource<LibraryPage>('/decks?preview=1');
  const summary = useResource<ReviewSummary>('/progress/summary');
  const schedule = summary.result && 'value' in summary.result ? summary.result.value : null;
  useReviewClock(schedule?.now, schedule?.nextDueAt, summary.refresh);
  const [drafts] = useState(() => draftSlots(draftScope));
  const [unfinished] = useState(() => ['new', 'example'].map((slot) => ({
    slot, draft: readDraft(draftKey(draftScope, slot)),
  })));
  return <>
    <header className="page-heading library-heading">
      <div><h1>Моя библиотека</h1><DailySummary /></div>
      <div className="actions">
        <a className="button secondary" href={'#' + dailyStudyRoute} title={'Ежедневное повторение слов ' + level.toUpperCase()}>
          <Icon name="clock" /> Заняться 5 минут
        </a>
        <a className="button primary" href="#/new"><Icon name="plus" /> Создать набор</a>
      </div>
    </header>
    {schedule?.due ? <a className="draft-notice review-notice" href={reviewHref()}>
      <span><Icon name="clock" /><strong>Пора повторить</strong> {cardCount(schedule.due)}</span>
      <span>Начать <Icon name="right" /></span>
    </a> : schedule?.nextDueAt ? <a className="draft-notice" href="#/progress">
      <span>Следующее повторение <strong>{reviewTime(schedule.nextDueAt, schedule.now)}</strong></span>
      <Icon name="right" />
    </a> : summary.result && 'error' in summary.result && <Notice result={summary.result} reload={summary.reload} />}
    {verifyEmail && <a className="draft-notice" href="#/account">
      <span><strong>Подтвердите почту</strong>, чтобы можно было восстановить пароль.</span><Icon name="right" />
    </a>}
    {unfinished.map(({ slot, draft }) => draft && <a className="draft-notice" href={'#/' + slot} key={slot}>
      <span>Продолжить черновик «{draft.title.trim() || 'Без названия'}»</span><Icon name="right" />
    </a>)}
    {result && 'value' in result ? <DeckList initial={result.value} drafts={drafts} due={schedule?.byDeck} /> : <Notice result={result} reload={reload} />}
  </>;
}

function DeckList({ initial, drafts, due }: { initial: LibraryPage; drafts: Set<string>; due?: Record<string, number> }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(pageSize);
  const term = normalizeQuery(query);
  const { decks, cursor, visible, needMore, error, retry } = useDeckPages(initial, limit, term, (deck) =>
    (filter === 'all' || (filter === 'new' ? deck.known === null : filter === 'review' ? Boolean(due?.[deck.id])
      : deck.known !== null && deck.known < (deck.studiedTotal ?? deck.cardCount))) &&
    (!term || normalizeQuery(deck.title).includes(term) || normalizeQuery(deck.description).includes(term)));
  const recent = decks[0];
  const progress = recent?.known;

  function resetFilters() {
    setQuery('');
    setFilter('all');
    setLimit(pageSize);
    retry();
  }

  return <>
    <section className="feature library-feature" aria-labelledby="feature-heading">
      <div className="feature-text">
        <span className="feature-label"><CardMark />{recent ? 'Недавний набор' : 'Первая тренировка'}</span>
        <h2 id="feature-heading">{recent ? <a href={`#/decks/${recent.id}`} title={recent.title}>{recent.title}</a> : 'Английские глаголы'}</h2>
        <p>{recent ? progress == null ? cardCount(recent.cardCount) : `В прошлый раз верно ${progress} из ${recent.studiedTotal}`
          : 'Попробуйте пять карточек из готового набора. Их можно изменить и сохранить у себя.'}</p>
        <a className="button feature-button" href={recent ? `#/decks/${recent.id}/study` : '#/example'}>
          <Icon name={recent ? 'play' : 'right'} /> {recent ? 'Начать тренировку' : 'Открыть пример'}
        </a>
      </div>
      <div className="feature-art">
        {initial.preview || !recent
          ? <Preview cards={[initial.preview ?? exampleCards[0]]} />
          : <CardMark />}
      </div>
    </section>
    <section className="library-sets" aria-labelledby="sets-heading">
      <div className="section-bar">
        <h2 id="sets-heading">Мои наборы <span className="section-count">{decks.length}{cursor && '+'}</span></h2>
        {decks.length > 0 && <div className="library-tools">
          <SearchBox label="Поиск наборов" value={query} onChange={(value) => {
            setQuery(value);
            setLimit(pageSize);
            retry();
          }} />
          <select aria-label="Фильтр наборов" value={filter} onChange={(event) => {
            setFilter(event.target.value);
            setLimit(pageSize);
            retry();
          }}>
            <option value="all">Все наборы</option>
            <option value="new">Новые</option>
            <option value="review" disabled={!due}>К повторению</option>
            <option value="missed">С ошибками</option>
          </select>
        </div>}
      </div>
      {visible.length > 0 ? <DeckTiles decks={visible.slice(0, limit)} drafts={drafts} due={due} />
        : !cursor && <div className="empty-state" role="status">
          <CardMark />
          <strong>{filter === 'review' && !term ? 'В ваших наборах пока нечего повторять' : decks.length ? 'Наборы не найдены' : 'Здесь будут ваши наборы'}</strong>
          <p>{filter === 'review' && !term ? 'Даты следующих повторений есть в разделе «Прогресс».' : decks.length ? 'Измените запрос или выберите другой фильтр.' : 'Создайте набор вручную или вставьте список из таблицы.'}</p>
          {decks.length ? <button className="text-button" onClick={resetFilters}>Сбросить фильтры</button> : <a href="#/new">Создать первый набор</a>}
        </div>}
      {needMore ? <Notice result={error ? { error } : null} reload={retry} />
        : (visible.length > limit || cursor) && <button className="button secondary more-button"
          onClick={() => setLimit(limit + pageSize)}>Показать ещё</button>}
    </section>
  </>;
}
