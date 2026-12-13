import { wikimediaImage } from './card-images';
import type { ImageSuggestion } from './model';

type CommonsPage = {
  index?: number;
  imageinfo?: Array<{ url?: string; thumburl?: string; mime?: string; thumbmime?: string;
    width?: number; height?: number; size?: number }>;
};

const imageMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);

function sizedOriginal(info: NonNullable<CommonsPage['imageinfo']>[number]) {
  if (!imageMimes.has(info.mime ?? '')) return null;
  const original = wikimediaImage(info.url);
  if (!original || (info.size ?? Infinity) <= 400_000) return original;
  const path = new URL(original.url).pathname;
  const file = path.match(/^\/wikipedia\/commons\/([a-f0-9]\/[a-f0-9]{2}\/([^/]+))$/);
  if (!file) return null;
  return wikimediaImage(`https://thumb.wikimedia.org/wikipedia/commons/thumb/${file[1]}/330px-${file[2]}`);
}

export class WikimediaError extends Error {
  constructor(readonly status: number, readonly retryAt = 0) {
    super(`Wikimedia HTTP ${status}`);
  }
}

function retryTime(header: string | null) {
  const now = Date.now();
  if (header && /^\d+$/.test(header)) return now + Math.max(5, Number(header)) * 1000;
  const date = header ? Date.parse(header) : NaN;
  return Number.isFinite(date) ? Math.max(date, now + 5000) : now + 5000;
}

export function checkWikimediaResponse(response: Response) {
  if (response.ok) return;
  const retryAt = response.status === 429 || response.status === 503 ? retryTime(response.headers.get('Retry-After')) : 0;
  throw new WikimediaError(response.status, retryAt);
}

async function commonsImages(params: Record<string, string>, origin: string, signal?: AbortSignal): Promise<ImageSuggestion[]> {
  const endpoint = new URL('https://commons.wikimedia.org/w/api.php');
  endpoint.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'imageinfo',
    iiprop: 'url|mime|thumbmime|size',
    ...params,
    ...(signal && { origin: '*' }),
  }).toString();
  const agent = `Cardly/0.1 (${origin}/)`;
  const response = await fetch(endpoint, {
    headers: signal ? { 'Api-User-Agent': agent } : { 'User-Agent': agent, 'Api-User-Agent': agent },
    credentials: 'omit',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
  });
  checkWikimediaResponse(response);
  const data = await response.json() as { error?: unknown; query?: { pages?: CommonsPage[] | Record<string, CommonsPage> } };
  if (data.error) throw new Error('Image provider unavailable');
  const pages = Object.values(data.query?.pages ?? {});
  const suggestions = new Map<string, ImageSuggestion>();
  for (const page of pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const preview = !info.thumbmime || imageMimes.has(info.thumbmime) ? wikimediaImage(info.thumburl) : null;
    const image = preview ?? sizedOriginal(info);
    if (!image) continue;
    suggestions.set(image.url, { url: image.url, title: image.name.replace(/\.[^.]+$/, '').replaceAll('_', ' ') });
    if (suggestions.size >= 6) break;
  }
  return [...suggestions.values()];
}

export function imageQuery(raw: string) {
  return raw.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

export function findImages(query: string, origin: string, signal?: AbortSignal) {
  return commonsImages({
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: '24',
    gsrsearch: 'filetype:bitmap|drawing -fileres:0 ' + query,
    iiurlheight: '180',
  }, origin, signal);
}

export async function resolveImage(file: string, origin: string) {
  const [image] = await commonsImages({ titles: 'File:' + file, redirects: '1', iiurlwidth: '330' }, origin);
  return image;
}
