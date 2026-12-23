import { useCallback, useEffect, useState } from 'react';
import type { DeckSummary, Session } from './model';

export type LibraryPage = { decks: DeckSummary[]; cursor: string | null; preview?: { term: string; definition: string } };
export type Result<T> = { value: T } | { error: string };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// Cookies are shared between tabs. Bind requests from this page to the
// account whose library is displayed, even if another tab signs in.
let pageAccount: string | null = null;

function httpError(response: Response, body: string) {
  const ray = response.headers.get('CF-Ray');
  const ref = ray && /^[a-f0-9]{12,32}(-[A-Z]{3})?$/i.test(ray) ? ' · Ray ID ' + ray : '';
  const status = ' (HTTP ' + response.status + ref + ').';
  if (response.headers.get('cf-mitigated') === 'challenge') {
    return 'Cloudflare запрашивает проверку браузера. Обновите страницу' + status;
  }
  if (response.status === 429) return 'Слишком много запросов. Подождите несколько минут' + status;
  if (response.status === 403) return 'Сервер отклонил запрос. Обновите страницу' + status;
  if (response.status >= 500) {
    if (/worker exceeded resource limits|(?:error(?: code)?|ошибка)\s*:?\s*1102\b/i.test(body)) {
      return 'Cloudflare остановил обработку запроса из-за лимита ресурсов. Ошибка 1102' + status;
    }
    return 'Сервис временно недоступен. Повторите попытку позже' + status;
  }
  return 'Сервер вернул неожиданный ответ. Обновите страницу' + status;
}

export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const file = body instanceof Blob;
  const scoped = path !== '/session' && (!path.startsWith('/auth/') || path === '/auth/logout');
  const response = await fetch('/api' + path, {
    method, signal,
    headers: {
      ...(scoped && pageAccount && { 'X-Cardly-Account': pageAccount }),
      ...(method !== 'GET' && { 'Content-Type': file ? body.type : 'application/json' }),
    },
    body: method === 'GET' ? undefined : file ? body : JSON.stringify(body ?? {}),
  });
  if (response.status === 401 && scoped) {
    window.dispatchEvent(new Event('cardly:sign-in'));
  }
  const text = await response.text();
  let result: T;
  try {
    result = JSON.parse(text) as T;
  } catch {
    throw new ApiError(response.status, httpError(response, text));
  }
  if (!response.ok) {
    const error = result as { error?: unknown } | null;
    throw new ApiError(response.status, typeof error?.error === 'string' && error.error ? error.error : httpError(response, text));
  }
  return result;
}

export async function loadSession(path: string, signal: AbortSignal) {
  const session = await api<Session>(path, 'GET', undefined, signal);
  if (!signal.aborted) pageAccount = session.draftScope;
  return session;
}

export function message(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError)
    ? error.message : 'Не удалось связаться с сервером. Попробуйте ещё раз.';
}

export function useResource<T>(path: string | null, load: (path: string, signal: AbortSignal) => Promise<T> = getResource) {
  const [loaded, setLoaded] = useState<{ path: string; result: Result<T> } | null>(null);
  const [retry, setRetry] = useState(0);
  const refresh = useCallback(() => setRetry((value) => value + 1), []);
  useEffect(() => {
    if (!path) return;
    const request = new AbortController();
    load(path, request.signal).then(
      (value) => { if (!request.signal.aborted) setLoaded({ path, result: { value } }); },
      (error) => { if (!request.signal.aborted) setLoaded({ path, result: { error: message(error) } }); },
    );
    return () => request.abort();
  }, [path, retry, load]);
  return { result: loaded && loaded.path === path ? loaded.result : null, refresh, reload: () => { setLoaded(null); refresh(); } };
}

function getResource<T>(path: string, signal: AbortSignal) {
  return api<T>(path, 'GET', undefined, signal);
}

export function useDeckPages(initial: LibraryPage, limit: number, term: string, matches: (deck: DeckSummary) => boolean) {
  const [{ decks, cursor }, setPage] = useState(initial);
  const [error, setError] = useState('');
  const visible = decks.filter(matches);
  const needMore = Boolean(cursor && visible.length < limit);

  // Keep loaded pages for the next search. Only fetch until enough matches
  // are available, or the cursor runs out.
  useEffect(() => {
    if (!cursor || !needMore || error) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const next = await api<LibraryPage>('/decks?cursor=' + encodeURIComponent(cursor), 'GET', undefined, request.signal);
        if (request.signal.aborted) return;
        if (next.cursor === cursor) throw new Error('Не удалось загрузить следующую страницу.');
        setPage((previous) => {
          const merged = new Map(previous.decks.map((deck) => [deck.id, deck]));
          for (const deck of next.decks) merged.set(deck.id, deck);
          return { decks: [...merged.values()], cursor: next.cursor };
        });
      } catch (error) {
        if (!request.signal.aborted) setError(message(error));
      }
    }, term && cursor === initial.cursor ? 200 : 0);
    return () => { clearTimeout(timer); request.abort(); };
  }, [cursor, initial.cursor, needMore, error, term]);

  return { decks, cursor, visible, needMore, error, retry: () => setError('') };
}
