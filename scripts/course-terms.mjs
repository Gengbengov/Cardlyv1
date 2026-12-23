import { readFileSync, readdirSync } from 'node:fs';

const source = new URL('../src/', import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file, source), 'utf8'));

export function courseKey(term) {
  return term.normalize('NFC').trim().replace(/ \((?:v|n|adj)\)$/, '').replace(/\s+/g, ' ')
    .toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑]/g, '-');
}

export function courseVocabulary() {
  const existing = new Set();
  for (const file of readdirSync(source).filter(f => /^learning-path-[abc][12]\.json$/.test(f))) {
    for (const unit of read(file)) {
      for (const lesson of unit.lessons) for (const [term] of lesson.words) existing.add(courseKey(term));
    }
  }
  for (const file of readdirSync(new URL('oxford-words/', source)).filter(f => f.endsWith('.json'))) {
    for (const topic of read('oxford-words/' + file)) for (const { term } of topic.words) existing.add(courseKey(term));
  }
  // Original Oxford spellings still have recordings for learners' personal
  // decks. Variants in the merged course share one card and one schedule.
  const recordedVariants = [];
  for (const [term, forms] of Object.entries(read('course-variants.json'))) {
    if (!existing.has(courseKey(term))) continue;
    for (const form of forms) {
      if (existing.delete(courseKey(form))) recordedVariants.push(courseKey(form));
    }
  }
  const additions = [];
  for (const level of Object.values(read('longman-words.json'))) {
    for (const topic of Object.values(level)) for (const [term] of topic) additions.push(courseKey(term));
  }
  return { existing, additions, recordedVariants };
}

// Both the spelling index and the voice pack must agree on which words
// get their own recording. Keep multi-word expressions for the course only.
export function courseTerms() {
  const { existing, additions, recordedVariants } = courseVocabulary();
  const recordings = new Map(Object.entries(read('recording-keys.json')));
  return new Set([...existing, ...additions, ...recordedVariants].map(word => recordings.get(word) ?? word)
    .filter(word => /^[a-z]+(?:[-'][a-z]+)*$/.test(word)));
}
