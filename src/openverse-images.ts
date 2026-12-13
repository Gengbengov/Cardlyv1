import { cardImage } from './card-images';
import type { ImageSuggestion } from './model';

let retryAt = 0;

export async function searchOpenverse(query: string, signal: AbortSignal): Promise<ImageSuggestion[]> {
  if (retryAt > Date.now()) throw new Error('Openverse cooldown');
  const endpoint = new URL('https://api.openverse.org/v1/images/');
  endpoint.search = new URLSearchParams({ q: query, page_size: '12', mature: 'false' }).toString();
  const response = await fetch(endpoint, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (response.status === 429 || response.status === 503) {
    const delay = response.headers.get('Retry-After');
    const date = delay && /^\d+$/.test(delay) ? Date.now() + Number(delay) * 1000 : Date.parse(delay ?? '');
    retryAt = Math.max(Date.now() + 5000, Number.isFinite(date) ? date : 0);
  }
  if (!response.ok) throw new Error(`Openverse HTTP ${response.status}`);
  const data = await response.json() as { results?: { id?: unknown; title?: unknown; filetype?: unknown; mature?: unknown }[] };
  if (!Array.isArray(data.results)) throw new Error('Missing Openverse results');
  const images: ImageSuggestion[] = [];
  for (const row of data.results) {
    if (!row || row.mature === true || typeof row.id !== 'string') continue;
    if (typeof row.filetype === 'string' && !/^(jpe?g|png|webp)$/i.test(row.filetype)) continue;
    const image = cardImage(`https://api.openverse.org/v1/images/${row.id}/thumb/`);
    if (!image) continue;
    const title = typeof row.title === 'string' ? row.title.trim().slice(0, 160) : '';
    images.push({ url: image.url, title: title || query });
    if (images.length === 6) break;
  }
  return images;
}
