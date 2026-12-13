import { useState } from 'react';
import { CardMark, DeckTiles, Icon, Notice, SearchBox, cardCount, normalizeQuery } from './components';
import { useDeckPages, useResource } from './data';
import type { LibraryPage } from './data';
import { draftSlots, readDraft, draftKey } from './drafts';
import { exampleCards } from './example';
import { Preview } from './preview';

export const dailyStudyRoute = '/study-today';
const pageSize = 12;

export default function Library({ draftScope, verifyEmail }: { draftScope: string | null; verifyEmail: boolean }) {
  const { result, reload } = useResource<LibraryPage>('/decks?preview=1');
  const [drafts] = useState(() => draftSlots(draftScope));
  const [unfinished] = useState(() => ['new', 'example'].map((slot) => ({
    slot, draft: readDraft(draftKey(draftScope, slot)),
  })));
  return <>
    <header className="page-heading library-heading">
      <div><h1>Моя библиотека</h1><p>Ваши наборы карточек и тренировки.</p></div>
      <div className="actions">
        <a className="button secondary" href={'#' + dailyStudyRoute} title="Ежедневное повторение слов A1">
          <Icon name="clock" /> Заняться 5 минут
        </a>
        <a className="button primary" href="#/new"><Icon name="plus" /> Создать набор</a>
      </div>
    </header>
    {verifyEmail && <a className="draft-notice" href="#/account">
      <span><strong>Подтвердите почту</strong>, чтобы можно было восстановить пароль.</span><Icon name="right" />
    </a>}
    {unfinished.map(({ slot, draft }) => draft && <a className="draft-notice" href={'#/' + slot} key={slot}>
      <span>Продолжить черновик «{draft.title.trim() || 'Без названия'}»</span><Icon name="right" />
    </a>)}
    {result && 'value' in result ? <DeckList initial={result.value} drafts={drafts} /> : <Notice result={result} reload={reload} />}
  </>;
}

function DeckList({ initial, drafts }: { initial: LibraryPage; drafts: Set<string> }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(pageSize);
  const term = normalizeQuery(query);
  const { decks, cursor, visible, needMore, error, retry } = useDeckPages(initial, limit, term, (deck) =>
    (filter === 'all' || (filter === 'new' ? deck.known === null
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
        <span className="feature-label"><CardMark />{recent ? 'Последний изменённый набор' : 'Первая тренировка'}</span>
        <h2 id="feature-heading">{recent ? <a href={`#/decks/${recent.id}`}>{recent.title}</a> : 'Английские глаголы'}</h2>
        <p>{recent ? progress == null ? cardCount(recent.cardCount) : `Последний результат: ${progress} из ${recent.studiedTotal}`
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
            <option value="review">К повторению</option>
          </select>
        </div>}
      </div>
      {visible.length > 0 ? <DeckTiles decks={visible.slice(0, limit)} drafts={drafts} />
        : !cursor && <div className="empty-state" role="status">
          <CardMark />
          <strong>{decks.length ? 'Наборы не найдены' : 'Здесь будут ваши наборы'}</strong>
          <p>{decks.length ? 'Измените запрос или выберите другой фильтр.' : 'Создайте набор вручную или вставьте список из таблицы.'}</p>
          {decks.length ? <button className="text-button" onClick={resetFilters}>Сбросить фильтры</button> : <a href="#/new">Создать первый набор</a>}
        </div>}
      {needMore ? <Notice result={error ? { error } : null} reload={retry} />
        : (visible.length > limit || cursor) && <button className="button secondary more-button"
          onClick={() => setLimit(limit + pageSize)}>Показать ещё</button>}
    </section>
  </>;
}
