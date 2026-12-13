import type { Card } from './model';

export type DeckDraft = { id: string; revision: number | null; title: string; description: string; cards: Card[] };

const prefix = 'cardly:draft:v1:';

export function draftKey(scope: string | null, slot: string) {
  return scope ? prefix + scope + ':' + slot : null;
}

export function readDraft(key: string | null): DeckDraft | null {
  if (!key) return null;
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (typeof draft?.id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(draft.id) ||
        (draft.revision !== null && (!Number.isSafeInteger(draft.revision) || draft.revision < 1)) ||
        typeof draft.title !== 'string' || draft.title.length > 120 ||
        typeof draft.description !== 'string' || draft.description.length > 500 ||
        !Array.isArray(draft.cards) || draft.cards.length < 1 || draft.cards.length > 100 ||
        !draft.cards.every((card: Card) => typeof card?.term === 'string' && card.term.length <= 500 &&
          typeof card.definition === 'string' && card.definition.length <= 1000 &&
          [card.imageUrl, card.termImageUrl, card.imageSource, card.termImageSource]
            .every((field) => field === undefined || typeof field === 'string'))) return null;
    return draft;
  } catch {
    return null;
  }
}

export function storeDraft(key: string | null, draft: DeckDraft | null) {
  if (!key) return false;
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function draftKeys(scope: string | null) {
  if (!scope) return [];
  try {
    return Object.keys(sessionStorage).filter((key) => key.startsWith(prefix + scope + ':'));
  } catch {
    return [];
  }
}

export function hasDrafts(scope: string | null) {
  return draftKeys(scope).length > 0;
}

export function draftSlots(scope: string | null) {
  return new Set(draftKeys(scope).map((key) => key.slice(key.lastIndexOf(':') + 1)));
}

export function clearDrafts(scope: string | null) {
  for (const key of draftKeys(scope)) storeDraft(key, null);
}
