import a1 from './learning-path-a1.json';
import a2 from './learning-path-a2.json';
import b1 from './learning-path-b1.json';
import b2 from './learning-path-b2.json';
import c1 from './learning-path-c1.json';
import c2 from './learning-path-c2.json';
import oxfordA1 from './oxford-words/a1.json';
import oxfordA2 from './oxford-words/a2.json';
import oxfordB1 from './oxford-words/b1.json';
import oxfordB2 from './oxford-words/b2.json';
import oxfordC1 from './oxford-words/c1.json';
import ungraded from './oxford-words/ungraded.json';
import additions from './longman-words.json';
import variants from './course-variants.json';
import { courseLevels } from './learning-path-api';
import type { CourseLevel } from './learning-path-api';
import { a1Topics, courseOxfordTerm } from './oxford-data';
import type { OxfordTopic, OxfordWord } from './oxford-data';
import { masteredStage, oxfordSource, reviewLimit, topicSource } from './review';
import { normalizeAnswer } from './study-answers';

export type Word = readonly [string, string];
export type Lesson = { id: string; title: string; number: number; words: Word[] };
type Unit = { id: string; title: string; lessons: Lesson[] };
export type Details = { entries?: OxfordWord['entries']; acceptedTerms?: string[] };
export type CourseTopic = { id: string; title: string; terms: string[] };
export type CourseContent = {
  id: CourseLevel; units: Unit[]; topics: CourseTopic[]; wordCount: number; details: Record<string, Details>;
};
export type LessonProgress = { lessonId: string; bestScore: number };
type Entry = Details & { level: CourseLevel; term: string; meanings: Set<string>; topic?: string };

const cardly = { a1, a2, b1, b2, c1, c2 };
const oxford: Partial<Record<CourseLevel, OxfordTopic[]>> = {
  a1: oxfordA1, a2: oxfordA2, b1: oxfordB1, b2: oxfordB2, c1: oxfordC1,
};
const longman: Record<CourseLevel, Record<string, string[][]>> = additions;
const spellings = new Map(Object.entries(variants).map(([term, forms]) => [normalizeAnswer(term), forms]));
const primaryForms = new Map(Object.entries(variants).flatMap(([term, forms]) =>
  forms.map(form => [normalizeAnswer(form), term] as const)));
const primaryTerm = (term: string) => primaryForms.get(normalizeAnswer(term)) ?? term;
const entries = new Map<string, Entry>();
const themes = new Map(oxfordA1.map(topic => [topic.id, topic.title]));
export const legacyTopics = new Map<string, OxfordTopic>();

function add(level: CourseLevel, spelling: string, definition: string, topic?: string, links?: OxfordWord['entries']) {
  const term = primaryTerm(spelling);
  const key = normalizeAnswer(term);
  let entry = entries.get(key);
  if (!entry) {
    entry = { level, term, meanings: new Set(), acceptedTerms: spellings.get(key) };
    entries.set(key, entry);
    if (topic) {
      const groups = extra.get(level)!;
      const words = groups.get(topic) ?? [];
      words.push(entry);
      groups.set(topic, words);
    }
  }
  // Words already taught by Cardly also belong in the topic grid. Prefer
  // the Oxford category for this level over a sense listed at another level.
  if (topic && (!entry.topic || entry.level === level)) entry.topic = topic;
  for (const meaning of definition.split('; ')) entry.meanings.add(meaning);
  if (links) {
    entry.entries ??= [];
    for (const link of links) {
      if (!entry.entries.some(item => item.path === link.path && item.part === link.part)) {
        entry.entries.push(term === spelling ? link : { ...link, headword: spelling });
      }
    }
  }
  return entry;
}

const extra = new Map(courseLevels.map(level => [level, new Map<string, Entry[]>()]));
const cleanTerm = (term: string) => term.replace(/ \((?:v|n|adj)\)$/, '');

// Register the original lessons first across *all* levels. Their IDs, order,
// terms and test sizes are stable even when Oxford lists a word earlier.
for (const level of courseLevels) {
  for (const unit of cardly[level]) {
    for (const lesson of unit.lessons) {
      for (const [term, definition] of lesson.words) add(level, cleanTerm(term), definition);
    }
  }
}
for (const level of courseLevels) {
  const topics = oxford[level] ?? [];
  const legacy = level === 'a1' ? a1Topics(topics, ungraded) : topics;
  for (const topic of legacy) legacyTopics.set(oxfordSource(level, topic.id), topic);
  for (const topic of topics) {
    for (const word of topic.words) add(level, courseOxfordTerm(word.term), word.translation, topic.id, word.entries);
  }
}
// An ungraded sense of a graded term must not move the word to A1.
for (const topic of ungraded) {
  for (const word of topic.words) {
    const entry = add('a1', courseOxfordTerm(word.term), word.translation, topic.id, word.entries);
    if (entry.level === 'a1') entry.topic = 'ungraded';
  }
}
for (const level of courseLevels) {
  for (const [topic, words] of Object.entries(longman[level])) {
    for (const [term, definition] of words) add(level, term, definition, topic);
  }
}
entries.get('it')!.meanings.add('информационные технологии (аббревиатура)');

export function courseEntry(term: string) {
  return entries.get(normalizeAnswer(primaryTerm(term)));
}

// A bookmark for an old topic resolves its original terms against the same
// definitions and alternate answers as a lesson in the current course.
export function bookmarkedTopic(level: string, id: string) {
  const topic = legacyTopics.get(oxfordSource(level, id));
  if (!topic) return;
  const words = new Set(topic.words.map(word => courseEntry(word.term)!));
  return {
    title: topic.title,
    words: [...words].map(({ term, meanings, entries, acceptedTerms }) => ({
      term, definition: [...meanings].join('; '), entries, acceptedTerms,
    })),
  };
}

const asWord = (entry: Entry): Word => [entry.term, [...entry.meanings].join('; ')];
function bySpelling(a: string, b: string) {
  const left = a.toLowerCase(), right = b.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

// Expressions unique to a Cardly lesson follow its subject. A few lessons
// span two subjects, such as ordering food and shopping.
const lessonTopics: Record<string, string> = {
  pronouns: 'grammar', school: 'study', city: 'actions', information: 'shopping',
  'getting-around': 'travel', 'food-orders': 'food', 'household-tasks': 'home',
  'feeling-unwell': 'health', 'arranging-a-meeting': 'time',
  careers: 'work', 'travel-problems': 'travel', 'digital-life': 'tech',
  'getting-along': 'people', 'greener-habits': 'nature',
  'making-an-argument': 'communication', 'media-literacy': 'arts', 'project-work': 'work',
  'climate-and-resources': 'nature', 'choices-and-outcomes': 'abstract',
  'research-and-analysis': 'science', 'tone-and-meaning': 'communication', 'public-policy': 'society',
  'complex-discussions': 'communication', 'professional-writing': 'work',
};
const expressionTopics = new Map([
  ['shopping list', 'shopping'], ['shop assistant', 'shopping'], ['checkout', 'shopping'], ['try on', 'shopping'],
  ['change your mind', 'abstract'], ['meet up', 'people'], ['come along', 'people'], ['hang out', 'people'],
  ['look forward to', 'feelings'], ['pick up', 'actions'], ['see you later', 'communication'],
  ['change the subject', 'communication'], ['bring up a topic', 'communication'], ['gossip', 'communication'],
  ['on purpose', 'abstract'], ['by mistake', 'abstract'], ['public transport', 'travel'], ['cycle lane', 'travel'],
]);

function buildTopics(level: CourseLevel, lessons: Lesson[]) {
  const titles = level === 'c2'
    ? new Map(cardly.c2.flatMap(unit => unit.lessons.map(lesson => [lesson.id, lesson.title] as const)))
    : new Map(themes);
  if (level === 'c2') titles.set('study', 'Формальная речь и аргументация');
  if (level === 'a1') titles.set('ungraded', 'Без указанного уровня');
  const groups = new Map([...titles].map(([id, title]) => [id, { id, title, terms: [] as string[] }]));
  for (const lesson of lessons) {
    for (const [term] of lesson.words) {
      const topic = courseEntry(term)!.topic ?? expressionTopics.get(term) ?? lessonTopics[lesson.id] ?? lesson.id;
      const group = groups.get(topic);
      if (!group) throw new Error('Не найдена тема для ' + level + '/' + term);
      group.terms.push(term);
    }
  }
  const topics = [...groups.values()].filter(topic => topic.terms.length);
  for (const topic of topics) topic.terms.sort(bySpelling);
  return topics;
}

function buildCourse(id: CourseLevel) {
  let number = 0;
  const units: Unit[] = cardly[id].map(unit => ({
    ...unit,
    lessons: unit.lessons.map(lesson => ({
      ...lesson, number: ++number,
      words: lesson.words.map(([term]) => asWord(courseEntry(cleanTerm(term))!)),
    })),
  }));

  function append(topic: string, title: string, words: Entry[]) {
    // Balance the last two lessons too, so e.g. 21 words become 11 + 10.
    const count = Math.ceil(words.length / reviewLimit);
    const lessons: Lesson[] = [];
    for (let i = 0; i < count; i++) {
      const group = words.slice(Math.ceil(i * words.length / count), Math.ceil((i + 1) * words.length / count));
      lessons.push({
        id: 'words-' + topic + '-' + (i + 1), title: count > 1 ? title + ' · ' + (i + 1) : title,
        number: ++number, words: group.map(asWord),
      });
    }
    units.push({ id: 'words-' + topic, title, lessons });
  }

  const short: Entry[] = [];
  for (const [topic, title] of themes) {
    const group = extra.get(id)!.get(topic);
    if (!group) continue;
    // Interleave the two word lists by spelling, independent of the OS locale.
    group.sort((a, b) => bySpelling(a.term, b.term));
    if (group.length < 6) short.push(...group);
    else append(topic, id === 'c2' && topic === 'study' ? 'Формальная речь и аргументация' : title, group);
  }
  if (short.length) append('mixed', 'Разные темы', short);

  const lessons = units.flatMap(unit => unit.lessons);
  const details: Record<string, Details> = Object.create(null);
  const cards = new Map<string, { term: string; definition: string; acceptedTerms?: string[] }>();
  for (const { words } of lessons) {
    for (const [term, definition] of words) {
      const { entries, acceptedTerms } = courseEntry(term)!;
      if (entries || acceptedTerms) details[term] = { entries, acceptedTerms };
      cards.set(term, { term, definition, ...(acceptedTerms && { acceptedTerms }) });
    }
  }
  const content: CourseContent = { id, units, topics: buildTopics(id, lessons), wordCount: cards.size, details };
  return { ...content, lessons, cards, content };
}

export const courses = courseLevels.map(buildCourse);
export const a1Course = courses[0];

type TopicReview = { term: string; stage: number; correct: number | boolean; dueAt: number };

// One read per level covers both the grid and the individual topic page.
export function topicProgress(course: CourseContent, rows: TopicReview[], now: number) {
  if (!rows.length) return [];
  const byTerm = new Map(rows.map(row => [row.term, row]));
  return course.topics.flatMap(topic => {
    let seen = 0, due = 0, mastered = 0, missed = 0;
    let nextDueAt: number | null = null;
    for (const term of topic.terms) {
      const row = byTerm.get(term);
      if (!row) continue;
      seen++;
      if (row.stage >= masteredStage) mastered++;
      if (!row.correct) missed++;
      if (row.dueAt <= now) due++;
      else if (nextDueAt === null || row.dueAt < nextDueAt) nextDueAt = row.dueAt;
    }
    return seen ? [{ source: topicSource(course.id, topic.id), seen, due, mastered, missed, nextDueAt }] : [];
  });
}
