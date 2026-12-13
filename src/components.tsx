import type { Result } from './data';
import type { DeckSummary } from './model';

export function Brand() {
  return <a className="brand" href="#/"><img width="40" height="40" src="/cardly.svg" alt="" />Cardly</a>;
}

const icons = {
  check: 'm5 12 4 4 10-10',
  device: 'M5 4h14a2 2 0 0 1 2 2v9H3V6a2 2 0 0 1 2-2ZM2 19h20',
  flip: 'M4 10a8 8 0 0 1 14-4l2 2m0-5v5h-5M20 14a8 8 0 0 1-14 4l-2-2m0 5v-5h5',
  left: 'M20 12H4m7-7-7 7 7 7',
  right: 'M4 12h16m-7-7 7 7-7 7',
  show: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hide: 'M3 3l18 18M9 5.5a11 11 0 0 1 3-.5c7 0 10 7 10 7a18 18 0 0 1-3 4M5.5 7A16 16 0 0 0 2 12s3 7 10 7c2 0 3-.3 4.5-1M10 10a3 3 0 0 0 4 4',
  plus: 'M4 12h16m-8-8v16',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  play: 'M6 4 20 12 6 20Z',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18m-13 0V3h8v3m-11 0 1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14m-9 4v7m4-7v7',
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

export function Notice({ result, reload }: { result: Result<unknown> | null; reload: () => void }) {
  if (result && 'error' in result) {
    return <div className="notice" role="alert">{result.error} <button type="button" onClick={reload}>Повторить</button></div>;
  }
  return <p className="muted" role="status">Загрузка…</p>;
}

export function CardMark() {
  return <span className="card-mark" aria-hidden="true"><i /><i /></span>;
}

function plural(count: number) {
  const tens = count % 100;
  const ones = count % 10;
  if (tens >= 11 && tens <= 14) return 'карточек';
  if (ones === 1) return 'карточка';
  return ones >= 2 && ones <= 4 ? 'карточки' : 'карточек';
}

export function cardCount(count: number) {
  return `${count} ${plural(count)}`;
}

export function normalizeQuery(value: string) {
  return value.trim().toLowerCase().replaceAll('ё', 'е');
}

export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="search-box">
    <span className="search-icon" aria-hidden="true" />
    <span className="sr-only">{label}</span>
    <input type="search" placeholder={label} maxLength={500} value={value} onChange={(event) => onChange(event.target.value)} />
  </label>;
}

export function DeckTiles({ decks, groupId, drafts }: { decks: DeckSummary[]; groupId?: string; drafts?: Set<string> }) {
  const context = groupId ? '?group=' + groupId : '';
  return <ul className="deck-tiles">{decks.map((deck) => <li key={deck.id}>
    <a className="deck-tile" href={`#/decks/${deck.id}${context}`}>
      <div className="tile-top"><CardMark /><span>{cardCount(deck.cardCount)}</span></div>
      <strong>{deck.title}</strong>
      {drafts?.has(deck.id) && <span className="tile-draft">Есть черновик</span>}
      <div className="tile-caption">
        {deck.known === null ? <span>Ещё не повторяли</span> : <span>Последний результат: {deck.known} из {deck.studiedTotal}</span>}
        <span className="tile-arrow" aria-hidden="true">↗</span>
      </div>
      <progress className="tile-meter" aria-hidden="true" value={deck.known ?? 0} max={deck.studiedTotal ?? deck.cardCount} />
    </a>
  </li>)}</ul>;
}
