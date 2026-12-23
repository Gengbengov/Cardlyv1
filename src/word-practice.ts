import type { Prompt } from './translations';

export const sentenceLevels = ['a2', 'b1'] as const;
export type SentenceLevel = typeof sentenceLevels[number];
export function sentenceLevel(id: string): id is SentenceLevel {
  return sentenceLevels.some(level => level === id);
}

export const partSize = 5;
export const sentenceCount = partSize * 2;
export const maxSentenceLength = 300;

export type WordPractice = {
  level: SentenceLevel;
  term: string;
  definition: string;
  prompts: Prompt[];
  scores: [number | null, number | null];
};

export const sentencesPath = (level: SentenceLevel, term: string, part?: number) =>
  '/word-translations/' + level + (part ? '/' + part : '') + '?term=' + encodeURIComponent(term);

export const sentenceTiles = (english: string) =>
  english.replace(/[!?,…:;"]|\.$/g, '').split(/\s+/).filter(Boolean);

// Idioms are listed in dictionary form but practised with a real subject
// or object. Include the whole expression in the highlight.
export function findTerm(text: string, term: string) {
  const phrase = term.split(' ').map(word => {
    if (word === 'someone' || word === "someone's" || word === 'something') return "[\\p{L}'-]+(?: [\\p{L}'-]+){0,3}?";
    if (word === 'their' && term === 'take someone at their word') return '(?:their|her|his|my|your|our)';
    return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join(' ');
  return new RegExp("(?<![\\p{L}'-])" + phrase + "(?![\\p{L}'-])", 'iu').exec(text.replaceAll('’', "'"));
}
