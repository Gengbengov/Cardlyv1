// Compare the supplied file with the checked-in additions. No source file,
// absolute path or external translation service is required at build time.
import { readFileSync } from 'node:fs';
import { courseKey, courseVocabulary } from './course-terms.mjs';

if (!process.argv[2]) throw new Error('Укажите путь к longman-communication-9000.json');
const rows = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim())) {
  throw new Error('Ожидается массив строк со словом в первом столбце.');
}

const terms = new Set(rows.map(([term]) => courseKey(term)));
const { existing, additions } = courseVocabulary();
const covered = new Set([...existing, ...additions]);
if (covered.size !== existing.size + additions.length) throw new Error('В пополнении есть дубли.');
const aliases = new Map([['according', 'according to'], ['double5', 'double'], ['like5', 'like']]);
const spellings = JSON.parse(readFileSync(new URL('../src/course-variants.json', import.meta.url), 'utf8'));
for (const [word, forms] of Object.entries(spellings)) {
  for (const form of forms) aliases.set(courseKey(form), courseKey(word));
}

const missing = [...terms].filter(word => !covered.has(word) && !covered.has(aliases.get(word)));
const absent = additions.filter(word => !terms.has(word));
if (missing.length || absent.length) {
  throw new Error(JSON.stringify({ missing: missing.length, firstMissing: missing.slice(0, 10), absent }));
}
const variants = [...terms].filter(term => !covered.has(term));
console.log({
  rows: rows.length, unique: terms.size, alreadyInCourse: [...terms].filter(word => existing.has(word)).length,
  merged: variants.length, added: additions.length, total: covered.size,
});
for (const word of variants) console.log(word + ' → ' + aliases.get(word));
