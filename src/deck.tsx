import { lazy, useState } from 'react';
import { Icon, Notice, SearchBox, normalizeQuery } from './components';
import { ConfirmAction } from './confirm-action';
import { api, useResource } from './data';
import { exportCards } from './card-transfer';
import { draftKey, draftSlots, storeDraft } from './drafts';
import { CardPicture, ImageSource } from './card-picture';
import type { Deck, ImageFeatures, StudyResult } from './model';

const Editor = lazy(() => import('./editor'));
const Study = lazy(() => import('./study').then(({ Study }) => ({ default: Study })));

export default function DeckPage({ id, mode, groupId, images, draftScope }: {
  id: string; mode?: string; groupId?: string; images: ImageFeatures; draftScope: string | null;
}) {
  const { result, reload } = useResource<Deck>('/decks/' + id);
  const back = groupId ? `#/groups/${groupId}` : '#/';
  const backLabel = groupId ? 'К группе' : 'Библиотека';
  const context = groupId ? '?group=' + groupId : '';
  if (!result || 'error' in result) return <><a className="back" href={back}>← {backLabel}</a><Notice result={result} reload={reload} /></>;
  const deck = result.value;
  if (mode === 'edit' && deck.canEdit) return <Editor deck={deck} draftScope={draftScope} context={context} images={images} />;
  if (mode === 'study') return <Study deck={deck} context={context} />;
  return <>
    <a className="back" href={back}>← {backLabel}</a>
    <header className="page-heading"><div>
      <h1>{deck.title}</h1>
      {deck.description && <p className="deck-description">{deck.description}</p>}
    </div></header>
    <div className="actions">
      <a className="button primary" href={`#/decks/${id}/study${context}`}><Icon name="play" /> Тренироваться</a>
      {deck.canEdit && <a className="button secondary" href={`#/decks/${id}/edit${context}`}>
        {draftSlots(draftScope).has(deck.id) ? 'Продолжить черновик' : 'Редактировать'}
      </a>}
      {deck.canEdit && <button className="button secondary" onClick={() => exportCards(deck.title, deck.cards)}>Скачать TSV</button>}
      {deck.canEdit && <DeleteDeck deck={deck} back={back} draftScope={draftScope} />}
    </div>
    <StudyHistoryPanel deck={deck} />
    <CardList deck={deck} />
  </>;
}

function CardList({ deck }: { deck: Deck }) {
  const [query, setQuery] = useState('');
  const search = normalizeQuery(query);
  const cards = search ? deck.cards.filter(({ term, definition }) =>
    normalizeQuery(term).includes(search) || normalizeQuery(definition).includes(search)) : deck.cards;

  return <>
    <div className="section-bar">
      <h2>Карточки <span className="section-count" role="status">{search ? `${cards.length} из ${deck.cardCount}` : deck.cardCount}</span></h2>
      {deck.cardCount > 5 && <SearchBox label="Поиск по карточкам" value={query} onChange={setQuery} />}
    </div>
    {!cards.length ? <div className="empty-state">
      <strong>Карточки не найдены</strong>
      <button className="text-button" onClick={() => setQuery('')}>Показать все карточки</button>
    </div> : <dl className="term-list">{cards.map((card, index) => <div key={index}><dt>{card.term}
      {card.termImageUrl && <span className="attached-image"><CardPicture url={card.termImageUrl} /><ImageSource url={card.termImageUrl} source={card.termImageSource} /></span>}
    </dt><dd>
      {card.definition}
      {card.imageUrl && <span className="attached-image"><CardPicture url={card.imageUrl} /><ImageSource url={card.imageUrl} source={card.imageSource} /></span>}
    </dd></div>)}</dl>}
  </>;
}

function DeleteDeck({ deck, back, draftScope }: { deck: Deck; back: string; draftScope: string | null }) {
  async function remove() {
    const from = location.hash;
    await api('/decks/' + deck.id, 'DELETE', { revision: deck.revision });
    storeDraft(draftKey(draftScope, deck.id), null);
    if (location.hash === from) location.replace(back);
  }

  return <ConfirmAction showTrash label="Удалить набор" title={`Удалить «${deck.title}»?`}
    detail="Карточки исчезнут из библиотеки и всех групп. История тренировок по этому набору удалится у всех участников. Отменить действие нельзя."
    confirm="Удалить навсегда" pending="Удаляем…" onConfirm={remove} />;
}

function StudyHistoryPanel({ deck }: { deck: Deck }) {
  const [open, setOpen] = useState(false);
  return <details className="surface deck-history" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>История тренировок</summary>
    {open && <StudyHistory deck={deck} />}
  </details>;
}

const studyDate = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });

function StudyHistory({ deck }: { deck: Deck }) {
  const { result, reload } = useResource<{ runs: StudyResult[] }>(`/decks/${deck.id}/study`);
  if (!result || 'error' in result) return <Notice result={result} reload={reload} />;
  if (!result.value.runs.length) return <p className="muted">Здесь появятся результаты завершённых тренировок.</p>;
  return <ul className="history-list">{result.value.runs.map((run) => <li key={run.id}>
    <time dateTime={new Date(run.completedAt).toISOString()}>{studyDate.format(run.completedAt)}</time>
    {run.revision !== deck.cardsRevision && <small className="muted">Прежняя версия набора</small>}
    <strong>{run.known} из {run.total}</strong>
  </li>)}</ul>;
}
