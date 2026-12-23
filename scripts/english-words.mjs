// Rebuild the checked-in pronunciation vocabulary on Debian with wamerican installed.
// This is a maintenance command, not part of the build or deployment.
import { readFileSync, writeFileSync } from 'node:fs';
import { courseTerms } from './course-terms.mjs';

const read = (path) => readFileSync(path, 'utf8');
const words = new Set(['a', 'i']);
for (const word of read('/usr/share/dict/american-english').split('\n')) {
  // Omit names, abbreviations and single letters from the spelling dictionary.
  if (word.length > 1 && /^[a-z]+(?:'[a-z]+)*$/.test(word)) words.add(word);
  if (/^I'[a-z]+$/.test(word)) words.add(word.toLowerCase());
}

const course = courseTerms();
for (const word of course) words.add(word);

// These forms are absent from wamerican, which omits hyphenated words.
for (const word of ['mother-in-law', 'father-in-law', 'brother-in-law', 'sister-in-law', 'son-in-law', 'self-esteem',
  'well-known', 'well-being', 'ice-cream', 'co-operate', 'co-operation', 'e-mail', 'part-time', 'full-time']) words.add(word);

const notice = read('/usr/share/doc/wamerican/copyright').trim().replace(/[ \t]+$/gm, '');
const sorted = Array.from(words).sort();
const lines = [];
for (let i = 0; i < sorted.length; i += 16) lines.push(sorted.slice(i, i + 16).join(' '));
writeFileSync('public/english-words.txt', [
  'Cardly English vocabulary v1',
  'Modified word list from SCOWL (Debian wamerican), filtered and supplemented with English vocabulary from Cardly.',
  notice, '--- WORDS ---', ...lines, '',
].join('\n'));
console.log(words.size + ' English words');

// Front-code each sorted group independently so the browser can look up a word
// without a separate download or decoding all 83,000 entries at startup.
const index = {};
let previous = '';
for (const word of sorted) {
  const key = word.slice(0, 2);
  if (!Object.hasOwn(index, key)) {
    index[key] = '';
    previous = '';
  }
  let shared = 0;
  while (word[shared] && word[shared] === previous[shared]) shared++;
  if (shared > 25) throw new Error('Prefix too long for the English index');
  // Use the two adjacent ASCII ranges 0..@ and A..Z for the prefix.
  // This distinguishes course entries without a second index download.
  if (course.has(word)) {
    // A course marker has 17 values. Spell out any remaining shared letters.
    shared = Math.min(shared, 16);
    index[key] += String.fromCharCode(48 + shared) + word.slice(shared);
  } else {
    index[key] += word === previous + "'s" ? '*' : word === previous + 's' ? '+'
      : String.fromCharCode(65 + shared) + word.slice(shared);
  }
  previous = word;
}
writeFileSync('src/english-index.json', JSON.stringify(index, null, 2) + '\n');
