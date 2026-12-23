import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './components';

export type BasketWord = {
  term: string;
  definition: string;
  level?: string;
  addedAt: number;
};

type BasketValue = {
  words: BasketWord[];
  has: (term: string) => boolean;
  add: (word: Omit<BasketWord, 'addedAt'>) => void;
  remove: (term: string) => void;
  toggle: (word: Omit<BasketWord, 'addedAt'>) => void;
  clear: () => void;
};

const empty: BasketValue = {
  words: [],
  has: () => false,
  add: () => {},
  remove: () => {},
  toggle: () => {},
  clear: () => {},
};

const BasketContext = createContext<BasketValue>(empty);

const storageKey = (scope: string | null) => scope ? 'cardly:basket:' + scope : null;
const sameTerm = (a: string, b: string) => a.trim().toLowerCase().replaceAll('ё', 'е') === b.trim().toLowerCase().replaceAll('ё', 'е');

function readBasket(key: string | null): BasketWord[] {
  if (!key) return [];
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(raw)) return [];
    const words: BasketWord[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const { term, definition, level, addedAt } = item as Record<string, unknown>;
      if (typeof term !== 'string' || !term.trim()) continue;
      if (typeof definition !== 'string') continue;
      const word: BasketWord = {
        term: term.trim(),
        definition: definition.trim(),
        addedAt: typeof addedAt === 'number' ? addedAt : Date.now(),
      };
      if (typeof level === 'string' && level) word.level = level;
      if (!words.some(existing => sameTerm(existing.term, word.term))) words.push(word);
    }
    return words;
  } catch {
    return [];
  }
}

export function BasketProvider({ scope, children }: { scope: string | null; children: ReactNode }) {
  const key = storageKey(scope);
  const [words, setWords] = useState(() => readBasket(key));

  useEffect(() => {
    if (!key) return;
    const sync = (event: StorageEvent) => {
      if (event.key === key) setWords(readBasket(key));
    };
    addEventListener('storage', sync);
    return () => removeEventListener('storage', sync);
  }, [key]);

  useEffect(() => {
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify(words));
    } catch { /* Keep the basket in memory when storage is unavailable. */ }
  }, [key, words]);

  const add = useCallback((word: Omit<BasketWord, 'addedAt'>) => {
    setWords(current => current.some(item => sameTerm(item.term, word.term)) ? current
      : [{ ...word, term: word.term.trim(), definition: word.definition.trim(), addedAt: Date.now() }, ...current]);
  }, []);

  const remove = useCallback((term: string) => {
    setWords(current => current.filter(item => !sameTerm(item.term, term)));
  }, []);

  const toggle = useCallback((word: Omit<BasketWord, 'addedAt'>) => {
    setWords(current => current.some(item => sameTerm(item.term, word.term))
      ? current.filter(item => !sameTerm(item.term, word.term))
      : [{ ...word, term: word.term.trim(), definition: word.definition.trim(), addedAt: Date.now() }, ...current]);
  }, []);

  const clear = useCallback(() => setWords([]), []);

  const value = useMemo<BasketValue>(() => ({
    words,
    has: (term: string) => words.some(item => sameTerm(item.term, term)),
    add, remove, toggle, clear,
  }), [words, add, remove, toggle, clear]);

  return <BasketContext.Provider value={value}>{children}</BasketContext.Provider>;
}

export function useBasket() {
  return useContext(BasketContext);
}

export function BasketButton({ term, definition, level }: Omit<BasketWord, 'addedAt'>) {
  const { has, toggle } = useBasket();
  const saved = has(term);
  const action = saved ? 'Убрать из корзины' : 'Добавить в корзину';
  return <button type="button" className="basket-toggle" aria-pressed={saved}
    aria-label={action + ': ' + term} title={action}
    onClick={event => {
      event.stopPropagation();
      toggle({ term, definition, ...(level && { level }) });
    }}>
    <Icon name="basket" />
  </button>;
}
