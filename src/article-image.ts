import { wikimediaImage } from './card-images';
import { checkWikimediaResponse, imageQuery, WikimediaError } from './commons-images';
import type { ImageSuggestion } from './model';

type Language = 'en' | 'ru';
type Article = {
  ns: number;
  title: string;
  missing?: boolean;
  pageprops?: { disambiguation?: string; wikibase_item?: unknown };
  thumbnail?: { source?: string };
  langlinks?: { lang: string; title: string }[];
};

export type ArticleSubject = { title: string; item: string | null; image: ImageSuggestion | null };

const cooldowns = new Map<Language, WikimediaError>();

function articleTitle(text: string) {
  const title = text.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (title.length < 2 || title.length > 100 || title.split(' ').length > 8 ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '’().-]*$/u.test(title)) return '';
  return title;
}

function languageOf(title: string): Language | null {
  if (/\p{Script=Cyrillic}/u.test(title)) return 'ru';
  if (/\p{Script=Latin}/u.test(title)) return 'en';
  return null;
}

async function lookup(title: string, language: Language, signal: AbortSignal): Promise<Article | null> {
  signal.throwIfAborted();
  const cooldown = cooldowns.get(language);
  if (cooldown && cooldown.retryAt > Date.now()) throw cooldown;
  const endpoint = new URL(`https://${language}.wikipedia.org/w/api.php`);
  endpoint.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', titles: title, redirects: '1', origin: '*',
    prop: 'pageimages|pageprops|langlinks', piprop: 'thumbnail', pilicense: 'free', pithumbsize: '330',
    ppprop: 'disambiguation|wikibase_item', lllang: language === 'en' ? 'ru' : 'en',
  }).toString();
  const response = await fetch(endpoint, {
    credentials: 'omit', redirect: 'error', headers: { 'Api-User-Agent': `Cardly/0.1 (${location.origin}/)` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  });
  try {
    checkWikimediaResponse(response);
  } catch (error) {
    if (error instanceof WikimediaError && error.retryAt > (cooldowns.get(language)?.retryAt ?? 0)) cooldowns.set(language, error);
    throw error;
  }
  const data = await response.json() as { error?: unknown; query?: { pages?: Article[]; redirects?: { tofragment?: string }[] } };
  if (data.error) throw new Error('Wikipedia article lookup failed');
  // A section redirect can point at an article whose lead image illustrates a different subject.
  if (data.query?.redirects?.some(({ tofragment }) => tofragment)) return null;
  const page = data.query?.pages?.[0];
  return page && page.ns === 0 && typeof page.title === 'string' && !page.missing &&
    !Object.hasOwn(page.pageprops ?? {}, 'disambiguation') ? page : null;
}

function subjectOf(page: Article | null): ArticleSubject | null {
  if (!page) return null;
  const image = wikimediaImage(page.thumbnail?.source);
  const item = page.pageprops?.wikibase_item;
  return {
    title: page.title,
    item: typeof item === 'string' && /^Q[1-9]\d{0,11}$/.test(item) ? item : null,
    image: image ? { url: image.url, title: page.title } : null,
  };
}

export async function articleSubject(query: string, context: string, signal: AbortSignal) {
  const title = articleTitle(query);
  const language = languageOf(title);
  if (!language) return null;
  const page = await lookup(title, language, signal);
  const subject = subjectOf(page);
  const translation = articleTitle(context);
  const otherLanguage = languageOf(translation);
  if (!otherLanguage || otherLanguage === language || translation.length > 60 || translation.split(' ').length > 4) return subject;
  const linkedTitle = page?.langlinks?.find((link) => link.lang === otherLanguage)?.title;
  if (linkedTitle && imageQuery(linkedTitle) === imageQuery(translation)) return subject;

  // Use the translation only if Wikipedia independently links it back to the term.
  // "Бейсбольная бита" links to "Baseball bat", whereas "велосипед" links to "Bicycle".
  try {
    const other = await lookup(translation, otherLanguage, signal);
    const backTitle = other?.langlinks?.find((link) => link.lang === language)?.title;
    if (backTitle && (' ' + imageQuery(backTitle) + ' ').includes(' ' + imageQuery(title) + ' ')) {
      const translated = subjectOf(other);
      if (translated) return { ...translated, title: backTitle };
    }
  } catch (error) {
    if (!subject || signal.aborted) throw error;
  }
  return subject;
}
