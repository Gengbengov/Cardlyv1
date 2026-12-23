import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { courseKey, courseVocabulary } from '../scripts/course-terms.mjs';
import { loadModule } from './load-module.mjs';

const units = JSON.parse(await readFile(new URL('../src/learning-path-a1.json', import.meta.url), 'utf8'));
const lessons = units.flatMap((unit) => unit.lessons);

test('the original A1 curriculum retains 50 lessons of 20 words', () => {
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

test('the original A2 through C2 lessons retain their distinct translated vocabulary', async () => {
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

const { courses, courseEntry, legacyTopics, bookmarkedTopic } = await loadModule('src/learning-path-data.ts');

test('one ordered curriculum covers every original and imported word once, including all Oxford entries', async () => {
  const { existing, additions, recordedVariants } = courseVocabulary();
  const remaining = new Set([...existing, ...additions]);
  assert.deepEqual(recordedVariants.sort(), ['apologize', 'inquiry']);
  assert.deepEqual([existing.size, additions.length, remaining.size], [5350, 2871, 8221]);
  assert.deepEqual(courses.map(c => [c.id, c.wordCount, c.lessons.length]), [
    ['a1', 1371, 79], ['a2', 1098, 66], ['b1', 1786, 99],
    ['b2', 2286, 121], ['c1', 1564, 88], ['c2', 116, 6],
  ]);
  const imported = new Set(additions);
  let linked = 0, blended = 0;
  for (const course of courses) {
    const original = JSON.parse(await readFile('src/learning-path-' + course.id + '.json', 'utf8')).flatMap(unit => unit.lessons);
    const { lessons, cards, wordCount, details } = course;
    assert.equal(new Set(course.units.map(unit => unit.id)).size, course.units.length);
    assert.equal(new Set(lessons.map(lesson => lesson.id)).size, lessons.length);
    assert.equal(cards.size, wordCount);
    assert.equal(lessons.flatMap(l => l.words).length, wordCount);
    for (const [index, lesson] of lessons.entries()) {
      assert.match(lesson.id, /^[a-z0-9-]+$/);
      assert.equal(lesson.number, index + 1);
      assert.ok(lesson.words.length >= 2 && lesson.words.length <= 20, lesson.id);
      const prompts = new Set(lesson.words.map(([, d]) => d.toLowerCase().replaceAll('ё', 'е')));
      assert.equal(prompts.size, lesson.words.length, 'Ambiguous test in ' + course.id + '/' + lesson.id);
      if (index < original.length) {
        assert.equal(lesson.id, original[index].id);
        assert.deepEqual(lesson.words.map(([t]) => courseKey(t)), original[index].words.map(([t]) => courseKey(t)));
      }
      if (lesson.words.some(([t]) => imported.has(courseKey(t))) && lesson.words.some(([t]) => details[t]?.entries)) blended++;
      for (const [term, definition] of lesson.words) {
        assert.ok(remaining.delete(courseKey(term)), 'Unexpected or duplicate entry ' + term);
        assert.match(definition, /[а-яё]/i, term);
        assert.equal(courseEntry(term).level, course.id);
        assert.equal(cards.get(term).definition, definition);
        if (term.length > 1) assert.ok(!definition.toLowerCase().includes(term.toLowerCase()), 'Answer in prompt: ' + term);
        linked += details[term]?.entries?.length ?? 0;
      }
    }
  }
  assert.equal(remaining.size, 0);
  assert.equal(linked, 5948);
  assert.ok(blended > 100);
  for (const [source, topic] of legacyTopics) {
    const [, level, id] = source.split(':');
    const bookmark = bookmarkedTopic(level, id);
    const byTerm = new Map(bookmark.words.map(card => [card.term, card]));
    assert.equal(byTerm.size, bookmark.words.length);
    assert.deepEqual([...byTerm.keys()], [...new Set(topic.words.map(word => courseEntry(word.term).term))]);
    for (const word of topic.words) {
      const card = byTerm.get(courseEntry(word.term).term);
      assert.ok([card.term, ...(card.acceptedTerms ?? [])].map(courseKey).includes(courseKey(word.term)));
      for (const sense of word.translation.split('; ')) assert.ok(card.definition.split('; ').includes(sense), word.term);
      for (const { part, path } of word.entries) assert.ok(card.entries.some(link => link.part === part && link.path === path), word.term);
    }
  }
});

test('topic tiles cover each level exactly once and keep all Longman words in their assigned themes', async () => {
  const { courseTopics, findWords, topicHref, lessonsHref } = await loadModule('src/course-vocabulary.tsx');
  const { indexTopics, levelWordCount } = await loadModule('src/course-topics.tsx');
  const longman = JSON.parse(await readFile('src/longman-words.json', 'utf8'));
  const counts = ['1 371 слово', '1 098 слов', '1 786 слов', '2 286 слов', '1 564 слова', '116 слов'];
  const seen = new Set();
  let imported = 0;
  for (const [index, course] of courses.entries()) {
    const topics = courseTopics(course);
    assert.equal(topics.length, [23, 22, 22, 22, 22, 6][index]);
    assert.equal(new Set(topics.map(t => t.id)).size, topics.length);
    assert.equal(topics.reduce((n, topic) => n + topic.words.length, 0), course.wordCount);
    assert.equal(levelWordCount(course.wordCount).replaceAll('\u00a0', ' '), counts[index] + ' с переводом');
    assert.equal(lessonsHref(course.id), '#/learning-path/' + course.id + '/lessons');
    for (const topic of topics) {
      assert.ok(topic.title && topic.words.length);
      assert.equal(topicHref(course.id, topic.id), '#/learning-path/' + course.id + '/oxford/' + topic.id);
      const terms = new Set(topic.words.map(card => card.term));
      for (const [term] of longman[course.id][topic.id] ?? []) {
        assert.ok(terms.has(term), term);
        imported++;
      }
      for (const card of topic.words) {
        assert.ok(!seen.has(courseKey(card.term)), card.term);
        seen.add(courseKey(card.term));
        assert.equal(card.definition, course.cards.get(card.term).definition);
        assert.deepEqual(card.entries, course.details[card.term]?.entries);
        assert.deepEqual(card.acceptedTerms, course.cards.get(card.term).acceptedTerms);
      }
    }
    if (course.id === 'b1') {
      const people = topics.find(topic => topic.id === 'people');
      assert.equal(findWords(people.words, 'поклонник, почитатель')[0].term, 'admirer');
      assert.equal(findWords(people.words, 'admirer').length, 1);
      const search = indexTopics(topics);
      const { groups, total } = search('ad', 24);
      assert.ok(total > 24);
      const visible = [...groups.values()].flat();
      assert.equal(visible.length, 24);
      assert.equal(visible[0].term, 'ad');
      assert.equal(search('зебра', 24).total, 0);
    }
  }
  assert.equal(imported, 2871);
  assert.equal(seen.size, 8221);
});

test('search and answer checking agree on alternate spellings and merged senses throughout the course', async () => {
  const { findWords, searchableWords } = await loadModule('src/course-vocabulary.tsx');
  const { isCorrectAnswer } = await loadModule('src/study-answers.ts');
  const all = courses.flatMap(searchableWords);
  const forms = JSON.parse(await readFile('src/course-variants.json', 'utf8'));
  const terms = new Set(all.map(card => courseKey(card.term)));
  for (const [term, spellings] of Object.entries(forms)) {
    const word = all.find(card => courseKey(card.term) === courseKey(term));
    assert.ok(word, term);
    for (const form of spellings) {
      assert.ok(!terms.has(courseKey(form)), form);
      assert.equal(findWords(all, form)[0].term, word.term);
      assert.ok(isCorrectAnswer(word, form.toUpperCase()), form);
    }
  }
  for (const [text, term] of [[' CooK ', 'cook'], ['повар', 'cook'], ['тётя', 'aunt'], ['тетя', 'aunt'],
    ['зебра', 'zebra'], ['January', 'January'], ['T‑shirt', 'T-shirt'], ['wi-fi', 'Wi-Fi']]) {
    const found = findWords(all, text);
    assert.equal(found[0].term, term, text);
    assert.match(found[0].href, /^#\/learning-path\/[abc][12]\/[a-z0-9-]+$/);
  }
  assert.equal(all.filter(card => courseKey(card.term) === 'cook').length, 1);
  assert.deepEqual(findWords(all, 'inquiry')[0].entries.map(link => link.path), ['enquiry', 'inquiry']);
  assert.equal(findWords(all, 'apologize')[0].entries[0].headword, 'apologize');
  assert.equal(findWords(all, 'apologize')[0].href, '#/learning-path/b1/getting-along');
  assert.deepEqual(findWords(all, 'cook')[0].entries.map(link => link.part), ['verb','noun']);
  assert.equal(findWords(all, 'cooking')[0].definition, 'приготовление пищи, кулинария');
  assert.equal(findWords(all, 'lion')[0].definition, 'лев');
  for (const error of ['like5', 'double5']) assert.deepEqual(findWords(all, error), []);
});
