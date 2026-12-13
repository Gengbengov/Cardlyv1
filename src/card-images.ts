import { cardColors } from './card-colors';
import { isPictogramPath } from './pictogram-ids';

export function photoPath(id: string) {
  return '/api/images/photos/' + id;
}

export function uploadedPhotoId(value: unknown) {
  if (typeof value !== 'string') return null;
  const match = value.match(/^\/api\/images\/photos\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/);
  return match?.[1] ?? null;
}

export function googleThumbnail(value: unknown) {
  if (typeof value !== 'string' || value.length > 1200) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash || url.protocol !== 'https:' || url.port) return null;
    if (url.origin === 'https://serpapi.com' && !url.search &&
      /^\/searches\/[a-f\d]{24}\/images\/[a-f\d]{64}\.(jpe?g|png|webp)$/i.test(url.pathname)) return url.href;
    if (/^encrypted-tbn[0-3]\.gstatic\.com$/.test(url.hostname) && url.pathname === '/images') {
      const id = url.searchParams.get('q');
      if (id && /^tbn:[a-z0-9_-]{8,160}$/i.test(id)) {
        url.search = '?q=' + id;
        return url.href;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function imageSourceLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 1500 || !/^https:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !url.port && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

const commons = 'https://commons.wikimedia.org';
const uploads = 'https://upload.wikimedia.org';
const thumbnails = 'https://thumb.wikimedia.org';
const rasterName = /\.(jpe?g|png|webp)$/i;

function httpsUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 1200 || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
  try {
    const input = value.trim();
    const url = new URL(input.startsWith('//') ? 'https:' + input : input);
    return !url.username && !url.password && !url.search && !url.hash ? url : null;
  } catch {
    return null;
  }
}

function fileName(segment: string, allowed = rasterName) {
  try {
    const name = decodeURIComponent(segment);
    return allowed.test(name) && !/[\u0000-\u001f\u007f/\\|#<>\[\]{}]/.test(name) ? name : null;
  } catch {
    return null;
  }
}

export function wikimediaImage(value: unknown) {
  const url = httpsUrl(value);
  if (!url || (url.origin !== uploads && url.origin !== thumbnails)) return null;
  const path = url.pathname.match(/^\/wikipedia\/commons\/(?:(thumb)\/)?[a-f0-9]\/[a-f0-9]{2}\/([^/]+)(?:\/([^/]+))?$/);
  if (!path) return null;
  const [, thumb, original, preview] = path;
  const name = fileName(original, thumb ? /\.(jpe?g|png|webp|svg|gif|tiff?)$/i : rasterName);
  if (!name || Boolean(thumb) !== Boolean(preview) || (url.origin === thumbnails && !thumb)) return null;
  if (preview) {
    const size = preview.match(/^x?(\d{1,4})px-(.+)$/);
    if (!size || Number(size[1]) < 1 || Number(size[1]) > 1280) return null;
    const file = fileName(size[2]);
    if (!file) return null;
    const converted = file.startsWith(name + '.') && /^(jpe?g|png|webp)$/i.test(file.slice(name.length + 1));
    if (file !== name && !converted && !/^thumbnail\.(jpe?g|png|webp)$/i.test(file)) return null;
  }
  return { url: url.href, name, source: commons + '/wiki/File:' + encodeURIComponent(name) };
}

export function cardImage(value: unknown) {
  if (typeof value === 'string') {
    if (uploadedPhotoId(value)) return { url: value, name: 'Фото к карточке', source: null };
    if (isPictogramPath(value)) return { url: value, name: 'Иллюстрация к карточке', source: null };
    const swatch = value.match(/^\/card-colors\/([a-z]+)\.png$/);
    if (swatch && Object.hasOwn(cardColors, swatch[1])) {
      const color = cardColors[swatch[1] as keyof typeof cardColors];
      return { url: value, name: color.title, source: null };
    }
  }
  const google = googleThumbnail(value);
  if (google) return { url: google, name: 'Иллюстрация', source: null };
  const openverse = httpsUrl(value);
  const id = openverse?.origin === 'https://api.openverse.org'
    ? openverse.pathname.match(/^\/v1\/images\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\/thumb\/$/i)?.[1] : null;
  if (openverse && id) return { url: openverse.href, name: 'Иллюстрация', source: 'https://openverse.org/image/' + id };
  return wikimediaImage(value);
}

export function commonsFileFromLink(value: unknown) {
  const image = wikimediaImage(value);
  if (image) return image.name;
  const url = httpsUrl(value);
  const page = url?.origin === commons ? url.pathname.match(/^\/wiki\/(?:File:|File%3A)([^/]+)$/i) : null;
  return page ? fileName(page[1]) : null;
}

