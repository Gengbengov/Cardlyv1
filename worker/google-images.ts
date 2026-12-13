import { googleThumbnail, imageSourceLink } from '../src/card-images';
import type { ImageSuggestion } from '../src/model';

export async function googleImages(key: string, query: string): Promise<ImageSuggestion[]> {
  const endpoint = new URL('https://serpapi.com/search.json');
  endpoint.search = new URLSearchParams({ api_key: key, engine: 'google_images', q: query, safe: 'active' }).toString();
  const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Google Images provider unavailable');
  const data = await response.json() as { error?: unknown; images_results?: { title?: unknown; thumbnail?: unknown; link?: unknown }[] };
  if (data.error || !Array.isArray(data.images_results)) throw new Error('Missing Google Images results');
  const results = new Map<string, ImageSuggestion>();
  for (const item of data.images_results) {
    const url = googleThumbnail(item?.thumbnail);
    const source = imageSourceLink(item?.link);
    if (!url || !source || results.has(url)) continue;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 180) : '';
    results.set(url, { url, source, title: title || new URL(source).hostname });
    if (results.size === 6) break;
  }
  return [...results.values()];
}
