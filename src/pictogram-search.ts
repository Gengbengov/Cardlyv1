import rows from './pictogram-data.json';
import type { ImageSuggestion } from './model';

const stop = new Set(('a an the to of in on for with and as it that this is are be or ' +
  'и в на по к из с со это как который которая которое у или для от во').split(' '));

const forms = new Map<string, string>();
for (const family of [
  'run ran running бежать бегать бегущий бежит бег', 'jump jumps jumped jumping прыжок прыгнуть прыгать прыгает',
  'swim swam swum swimming плыть плавать плавание', 'eat ate eaten eating есть кушать съесть',
  'write wrote written writing писать пишет', 'fly flew flown flying летать лететь',
  'read reading читать чтение', 'sleep slept sleeping спать сон', 'dance dancing танец танцевать',
  'computer компьютеры компьютер компьютерный', 'rodent грызун', 'banknote банкнота',
  'children child', 'feet foot', 'teeth tooth', 'mice mouse', 'geese goose', 'leaves leaf',
  'happy happiness счастье счастливый радость', 'sad sadness грусть грустный печаль',
  'jealous jealousy jelaus ревность ревновать ревнивый ревнивость', 'proud pride гордость гордиться гордый',
]) {
  const words = family.split(' ');
  for (const word of words) forms.set(inflect(word), words[0]);
}

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
}

function tokens(phrase: string) {
  return [...new Set(phrase.split(' ').filter(word => word.length > 1 && !stop.has(word)))];
}

function inflect(word: string) {
  if (/^[a-z]+$/.test(word)) {
    if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
    if (word.length > 5 && /(?:ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
    if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  }
  if (/^[а-я]+$/.test(word)) {
    const base = word.replace(/(?:иями|ями|ами|ого|его|ыми|ими|ому|ему|ую|юю|ый|ий|ой|ые|ие|ая|яя|ое|ее|ов|ев|ям|ам|ах|ях|ом|ем|а|я|ы|и|у|ю|е|о)$/, '');
    if (base.length >= 3) return base;
  }
  return word;
}

function stem(word: string) {
  const root = inflect(word);
  return forms.get(root) ?? root;
}

const catalog = rows.map(row => {
  const [slug, english, russian, tags] = row as [string, string, string, string[]];
  const names = [normalize(english), normalize(russian)];
  const phrases = new Set([...names, ...tags.map(normalize)].filter(Boolean));
  const nameWords = new Set(names.flatMap(tokens));
  const words = new Set([...phrases].flatMap(tokens));
  const nameForms = names.map(name => tokens(name).map(stem).join(' '));
  const nameStems = new Set([...nameWords].map(stem));
  const directionGroup = english.replace(/ facing right$/, '');
  return { slug, russian, directionGroup, names, nameForms, phrases, nameWords, nameStems, words, stems: new Set([...words].map(stem)) };
});

type Entry = typeof catalog[number];

function relevance(entry: Entry, phrase: string, words: string[], stems: string[]) {
  if (entry.names.includes(phrase)) return 140;
  if (!words.length) return 0;
  if (entry.nameForms.includes(stems.join(' '))) return 133;
  // A compound ending in the query usually depicts a kind of that object, e.g. “fountain pen”.
  if (entry.names.some(name => name.endsWith(' ' + phrase) && !name.includes(' with '))) return 118;
  if (words.every(word => entry.nameWords.has(word))) return 108;
  if (stems.every(word => entry.nameStems.has(word))) return 102;
  if (entry.phrases.has(phrase)) return 85;
  // Every meaningful word must agree. A shared "red" cannot match "red herring".
  if (words.every(word => entry.words.has(word))) return 75;
  if (stems.every(word => entry.stems.has(word))) return 62;
  return 0;
}

export function pictogramSuggestions(term: string, context: string): ImageSuggestion[] {
  const phrase = normalize(term.slice(0, 120));
  const words = tokens(phrase);
  if (!words.length) return [];
  const meaning = normalize(context.slice(0, 240));
  const hints = tokens(meaning);
  const roots = words.map(stem);
  const hintRoots = hints.map(stem);
  const distinctHints = hintRoots.filter(word => !roots.includes(word));
  const matches = catalog.map(entry => {
    const primary = relevance(entry, phrase, words, roots);
    const translation = hints.length > 0 && hints.length <= 3 ? relevance(entry, meaning, hints, hintRoots) : 0;
    // A short definition can supply a translation for a word missing from this catalogue.
    if (!primary) return { entry, overlap: 0, score: words.length <= 2 && translation >= 85 ? translation / 4 : 0 };
    const overlap = distinctHints.filter(word => entry.stems.has(word)).length;
    const contextBonus = Math.min(110, overlap * 62) + translation / 4;
    return { entry, overlap, score: primary + contextBonus };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);

  if (!matches.length) return [];
  // With a distinguishing clue (e.g. “computer” for “mouse”), discard the weaker sense.
  const best = matches[0];
  const threshold = best.score * (best.overlap > 0 ? 0.9 : 0.78);
  const suggestions: ImageSuggestion[] = [];
  const groups = new Set<string>();
  for (const { entry, score } of matches) {
    if (score < threshold || suggestions.length === 6) break;
    if (groups.has(entry.directionGroup)) continue;
    groups.add(entry.directionGroup);
    suggestions.push({ url: '/card-pictograms/' + entry.slug + '.webp', title: entry.russian });
  }
  return suggestions;
}
