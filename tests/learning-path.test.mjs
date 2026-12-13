import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const units = JSON.parse(await readFile(new URL('../src/learning-path-a1.json', import.meta.url), 'utf8'));
const lessons = units.flatMap((unit) => unit.lessons);

test('the A1 course includes 50 lessons of 20 words', () => {
  assert.equal(lessons.length, 50);
  assert.equal(new Set(lessons.map((lesson) => lesson.id)).size, lessons.length);
  const terms = new Set();
  for (const lesson of lessons) {
    assert.match(lesson.id, /^[a-z0-9-]+$/);
    assert.equal(lesson.words.length, 20, lesson.title);
    const definitions = new Set();
    for (const [term, definition] of lesson.words) {
      const answer = term.replace(/ \((?:v|n|adj)\)$/, '').toLowerCase();
      assert.match(answer, /[a-z]/, term);
      assert.match(definition, /[а-яё]/i, term);
      assert.ok(!terms.has(answer), `Repeated term: ${term}`);
      assert.ok(!definitions.has(definition), `Repeated test prompt in ${lesson.title}: ${definition}`);
      terms.add(answer);
      definitions.add(definition);
    }
  }
  assert.equal(terms.size, 1000);
});

test('A2 through C2 each offer five lessons of distinct and translated vocabulary', async () => {
  const levels = ['a2', 'b1', 'b2', 'c1', 'c2'];
  const curricula = await Promise.all(levels.map(async (level) =>
    JSON.parse(await readFile(new URL(`../src/learning-path-${level}.json`, import.meta.url), 'utf8'))));
  const terms = new Set(lessons.flatMap(({ words }) => words.map(([term]) => term.replace(/ \((?:v|n|adj)\)$/, '').toLowerCase())));

  for (const [index, curriculum] of curricula.entries()) {
    const level = levels[index];
    const courseLessons = curriculum.flatMap((unit) => unit.lessons);
    assert.equal(courseLessons.length, 5, level);
    assert.equal(new Set(courseLessons.map(({ id }) => id)).size, courseLessons.length, level);
    for (const { id, words } of courseLessons) {
      assert.match(id, /^[a-z0-9-]+$/);
      assert.equal(words.length, 20, id);
      assert.equal(new Set(words.map(([, definition]) => definition)).size, words.length, id);
      for (const [term, definition] of words) {
        assert.equal(term.trim(), term);
        assert.match(term, /[a-z]/i, id);
        assert.match(definition, /[а-яё]/i, term);
        assert.ok(!terms.has(term.toLowerCase()), `Repeated term: ${term}`);
        terms.add(term.toLowerCase());
      }
    }
  }
});

test('the Oxford vocabulary preserves words, levels and dictionary entries across topics', async () => {
  const counts = { a1: 898, a2: 867, b1: 802, b2: 1428, c1: 1314, ungraded: 5 };
  const uniqueTerms = new Set();
  let entryCount = 0;

  for (const [level, count] of Object.entries(counts)) {
    const topics = JSON.parse(await readFile(new URL(`../src/oxford-words/${level}.json`, import.meta.url), 'utf8'));
    const words = topics.flatMap((topic) => topic.words);
    assert.equal(words.length, count, level);
    assert.equal(new Set(words.map(({ term }) => term)).size, count, level);
    assert.equal(new Set(topics.map(({ id }) => id)).size, topics.length, level);
    for (const { term, entries, translation } of words) {
      uniqueTerms.add(term);
      assert.ok(entries.length > 0, term);
      assert.equal(new Set(entries.map(({ part }) => part)).size, entries.length, term);
      for (const { part, path } of entries) {
        assert.ok(part);
        assert.match(path, /^[a-z\d][a-z\d_'-]*(?:#[a-z\d_'-]+)?$/i, term);
        entryCount += 1;
      }
      assert.match(translation, /[а-яё]/i, `${level} / ${term}`);
    }
  }

  assert.equal(uniqueTerms.size, 4958);
  assert.equal(entryCount, 5948);
});
