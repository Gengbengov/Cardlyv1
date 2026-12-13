import { articleSubject, type ArticleSubject } from './article-image';
import { wikimediaImage } from './card-images';
import { findImages, imageQuery, WikimediaError } from './commons-images';
import type { ImageSuggestion } from './model';
import { searchOpenverse } from './openverse-images';

const entries = new Map<string, { expires: number; suggestions: ImageSuggestion[] }>();
let cooldown: WikimediaError | undefined;

async function collectionImages(query: string, item: string | null, signal: AbortSignal) {
  let commonsError: unknown;
  try {
    if (cooldown && cooldown.retryAt > Date.now()) throw cooldown;
    if (item) {
      const depicted = await findImages('haswbstatement:P180=' + item, location.origin, signal);
      if (depicted.length) return depicted;
      signal.throwIfAborted();
    }
    const suggestions = await findImages(query, location.origin, signal);
    if (suggestions.length) return suggestions;
  } catch (error) {
    if (error instanceof WikimediaError && error.retryAt > (cooldown?.retryAt ?? 0)) cooldown = error;
    commonsError = error;
  }
  signal.throwIfAborted();
  try {
    const suggestions = await searchOpenverse(query, signal);
    if (!suggestions.length && commonsError) throw commonsError;
    return suggestions;
  } catch (error) {
    throw commonsError ?? error;
  }
}

export async function searchImages(rawQuery: string, signal: AbortSignal, context = ''): Promise<ImageSuggestion[]> {
  signal.throwIfAborted();
  const title = rawQuery.trim().replace(/\s+/g, ' ').slice(0, 120);
  const query = imageQuery(title);
  if (query.length < 2) return [];
  const meaning = context.trim().replace(/\s+/g, ' ').slice(0, 120);
  const key = JSON.stringify([title, meaning]);
  const saved = entries.get(key);
  if (saved && saved.expires > Date.now()) return saved.suggestions;

  let subject: ArticleSubject | null = null;
  let providerError: unknown;
  try {
    subject = await articleSubject(title, meaning, signal);
  } catch (error) {
    providerError = error;
  }
  signal.throwIfAborted();
  const candidates = subject?.image ? [subject.image] : [];
  try {
    const searchTerm = subject ? imageQuery(subject.title) || query : query;
    candidates.push(...await collectionImages(searchTerm, subject?.item ?? null, signal));
  } catch (error) {
    providerError = error;
  }
  signal.throwIfAborted();
  if (!candidates.length && providerError) throw providerError;
  const seen = new Set<string>();
  const suggestions = candidates.filter(({ url }) => {
    const identity = wikimediaImage(url)?.source ?? url;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).slice(0, 6);

  // Remember clean misses briefly, so returning to a card doesn't repeat every request.
  entries.delete(key);
  if (entries.size >= 128) entries.delete(entries.keys().next().value!);
  const lifetime = providerError || !suggestions.length ? 60_000 : 60 * 60_000;
  entries.set(key, { expires: Date.now() + lifetime, suggestions });
  return suggestions;
}
