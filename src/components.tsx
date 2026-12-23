import type { Result } from './data';
import type { DeckSummary } from './model';
import { plural } from './plural';

export function Brand() {
  return <a className="brand" href="#/"><img width="40" height="40" src="/cardly.svg" alt="" />Cardly</a>;
}

const icons = {
  library: 'M3 4v16m4-16v16m4-15v15m3-15 4-1 4 15-4 1z',
  course: 'M12 6C9 4 5.5 3.8 2 5v14q5-2 10 1 5-3 10-1V5c-3.5-1.2-7-1-10 1Zm0 0v14',
  people: 'M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1m10-13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM16 4a3.5 3.5 0 0 1 0 6.7M18 14a5 5 0 0 1 4 5v1',
  profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0Z',
  settings: 'M9.5 4.2 10 2h4l.5 2.2 2.8 1.6 2.2-.7 2 3.5-1.7 1.6v3.6l1.7 1.6-2 3.5-2.2-.7-2.8 1.6L14 22h-4l-.5-2.2-2.8-1.6-2.2.7-2-3.5 1.7-1.6v-3.6L2.5 8.6l2-3.5 2.2.7zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  edit: 'm4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zm10-10 4 4',
  exit: 'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m5-13 5 5-5 5m5-5H9',
  chevron: 'm9 5 7 7-7 7',
  previous: 'm15 5-7 7 7 7',
  calendar: 'M7 3v4m10-4v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 4v3',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5M12 7.5v.2',
  shield: 'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5L12 2Zm-4 9 3 3 5-5',
  progress: 'M3 3v18h18M7 15l4-5 4 2 6-8m-5 0h5v5',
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
  speaker: 'M3 9h4l5-4v14l-5-4H3ZM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  stop: 'M6 6h12v12H6z',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18m-13 0V3h8v3m-11 0 1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14m-9 4v7m4-7v7',
  basket: 'M3 9h18l-2 10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L3 9Zm5 0 4-6 4 6M9 13v4m6-4v4',
};

export function Flame() {
  return <svg className="flame" width="22" height="24" viewBox="0 0 40 44" aria-hidden="true">
    <path d="M19 1q12 6 11 19 4-3 4-8c13 21-1 31-14 31S-4 29 8 14q1 3 4 5 8-6 7-18" fill="#ff7037" />
    <path d="M11 29q11-6 11-17 10 11 6 19l6-4q-1 14-14 14T6 23Z" fill="#ffa431"/>
    <path d="M20 43q-9-1-7-10 7-4 7-10 14 15 0 20" fill="#ffe476"/>
  </svg>;
}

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

export function cardCount(count: number) {
  return count + ' ' + plural(count, 'карточка', 'карточки', 'карточек');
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

export function DeckTiles({ decks, groupId, drafts, due }: { decks: DeckSummary[]; groupId?: string; drafts?: Set<string>; due?: Record<string, number> }) {
  const context = groupId ? '?group=' + groupId : '';
  return <ul className="deck-tiles">{decks.map((deck) => <li key={deck.id}>
    <a className="deck-tile" href={`#/decks/${deck.id}${context}`}>
      <div className="tile-top"><CardMark /><span>{cardCount(deck.cardCount)}</span></div>
      <strong>{deck.title}</strong>
      {drafts?.has(deck.id) && <span className="tile-draft">Есть черновик</span>}
      {due?.[deck.id] && <span className="tile-due">Пора повторить · {due[deck.id]}</span>}
      <div className="tile-caption">
        {deck.known === null ? <span>Ещё не повторяли</span> : <span>Последний результат: {deck.known} из {deck.studiedTotal}</span>}
        <span className="tile-arrow" aria-hidden="true">↗</span>
      </div>
      <progress className="tile-meter" aria-hidden="true" value={deck.known ?? 0} max={deck.studiedTotal ?? deck.cardCount} />
    </a>
  </li>)}</ul>;
}
