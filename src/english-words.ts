import type { Card } from './model';
import { isVoiceLibrary } from './voice-files.mjs';
import index from './english-index.json';
import recordingKeys from './recording-keys.json';

// Generated from the SCOWL and Cardly word list. See public/english-words.txt
// for the original entries and notices, scripts/english-words.mjs for encoding.
const groups: Readonly<Record<string, string>> = index;
const decoded = new Map<string, Map<string, number>>();

// -1 denotes an individual course MP3. Other entries use their position
// within the non-course words of this prefix. Decode only the requested prefix.
export function wordPosition(word: string) {
  const key = word.slice(0, 2);
  const encoded = groups[key];
  if (!encoded) return;
  let words = decoded.get(key);
  if (!words) {
    words = new Map();
    let previous = '';
    let position = 0;
    for (const token of encoded.match(/[0-@A-Z][a-z'-]*|[+*]/g) ?? []) {
      const code = token.charCodeAt(0);
      const course = code >= 48 && code < 65;
      previous = token === '*' ? previous + "'s" : token === '+' ? previous + 's'
        : previous.slice(0, code - (course ? 48 : 65)) + token.slice(1);
      words.set(previous, course ? -1 : position++);
    }
    decoded.set(key, words);
  }
  return words.get(word);
}

// Special dictionary spellings have explicit recording keys. Never strip
// punctuation indiscriminately (e.g. "a.m." and "am" sound different).
const recordings = new Map(Object.entries(recordingKeys));
export function singleWordKey(text: string) {
  const word = text.trim().normalize('NFC').replace(/[‘’]/g, "'").replace(/[‐‑]/g, '-').toLowerCase();
  if (word.length > 60) return null;
  return recordings.get(word) ?? (/^[a-z]+(?:[-'][a-z]+)*$/.test(word) ? word : null);
}

// Checking for Latin letters alone would also enable Spanish, French, etc.
export function englishWord(text: string) {
  const key = singleWordKey(text);
  return key && wordPosition(key) !== undefined ? key : null;
}

export function spokenWord(text: string, libraryId: string | null) {
  if (!isVoiceLibrary(libraryId)) return null;
  const word = englishWord(text);
  return word && (libraryId.startsWith('heart-full-') || wordPosition(word) === -1) ? word : null;
}

export function dictationCards(cards: Card[], libraryId: string | null) {
  const eligible: Card[] = [];
  for (const card of cards) {
    if (spokenWord(card.term, libraryId)) eligible.push(card);
    else if (spokenWord(card.definition, libraryId)) {
      eligible.push({
        ...card, term: card.definition, definition: card.term,
        termImageUrl: card.imageUrl, termImageSource: card.imageSource,
        imageUrl: card.termImageUrl, imageSource: card.termImageSource,
      });
    }
  }
  return eligible;
}
