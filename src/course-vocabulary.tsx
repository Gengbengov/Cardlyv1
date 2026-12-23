import { lazy, Suspense, useMemo, useState } from 'react';
import { cardCount, Notice, normalizeQuery } from './components';
import { api, useResource } from './data';
import { courseLevels, learningPathApi } from './learning-path-api';
import type { CourseContent, Details, Lesson } from './learning-path-data';
import { OxfordEntries } from './oxford-vocabulary';
import { SpokenText } from './speech-controls';
import { deckStudyModes } from './study';
import { normalizeAnswer } from './study-answers';
import type { ActivityCard } from './study-answers';
import { sentenceLevel, sentenceCount } from './word-practice';
import type { SentenceLevel } from './word-practice';
import { BasketButton } from './word-basket';

const WordDialog = lazy(() => import('./word-dialog'));
export type VocabularyCard = ActivityCard & Details & { href?: string; label?: string; sentenceLevel?: SentenceLevel };
export type Course = CourseContent & { lessons: Lesson[] };

const content = new Map<string, Course>();
const practiceModes = ['cards', 'match', 'write', 'test'] as const;
export type PracticeMode = typeof practiceModes[number];
const pageSize = 24;
export const courseHref = (level: string) => '#/learning-path/' + level;
export const lessonsHref = (level: string) => courseHref(level) + '/lessons';
export const topicHref = (level: string, id: string) => courseHref(level) + '/oxford/' + id;
export const lessonHref = (level: string, lesson: Lesson) => courseHref(level) + '/' + lesson.id;

// Cache only public vocabulary, never a learner's scores or schedules.
export async function loadCourse(level: string, signal: AbortSignal) {
  const cached = content.get(level);
  if (cached) return cached;
  const data = await api<CourseContent>(learningPathApi + '/' + level + '/content', 'GET', undefined, signal);
  const course = { ...data, lessons: data.units.flatMap(unit => unit.lessons) };
  content.set(level, course);
  return course;
}

export function lessonCards(course: Course, lesson: Lesson): VocabularyCard[] {
  const level = sentenceLevel(course.id) ? course.id : undefined;
  return lesson.words.map(([term, definition]) => ({ term, definition, ...course.details[term], sentenceLevel: level }));
}

// The two tabs are different views of the same cards. Topic lists carry
// only keys, so changing a meaning or accepted spelling affects both views.
export function courseTopics(course: Course) {
  const byTerm = new Map<string, VocabularyCard>();
  for (const lesson of course.lessons) {
    for (const card of lessonCards(course, lesson)) byTerm.set(card.term, card);
  }
  return course.topics.map(({ id, title, terms }) => ({
    id, title, words: terms.map(term => byTerm.get(term)!),
  }));
}

export function searchableWords(course: Course) {
  return course.lessons.flatMap(lesson => lessonCards(course, lesson).map(card => ({
    ...card, href: lessonHref(course.id, lesson), label: course.id.toUpperCase() + ' · Урок ' + lesson.number,
  })));
}

async function loadIndex(_path: string, signal: AbortSignal) {
  const courses = await Promise.all(courseLevels.map(level => loadCourse(level, signal)));
  return courses.flatMap(searchableWords);
}

function searchKey(text: string) {
  return normalizeQuery(normalizeAnswer(text));
}

// A search keeps the same vocabulary while the learner types. Normalize
// each spelling and translation once, and release them with that word list.
function indexWords(words: VocabularyCard[]) {
  return words.map(word => {
    const translation = searchKey(word.definition);
    const forms = [word.term, ...(word.acceptedTerms ?? [])].map(searchKey);
    return { word, forms, translation, meanings: translation.split('; ') };
  });
}
const searchIndexes = new WeakMap<VocabularyCard[], ReturnType<typeof indexWords>>();

export function findWords(words: VocabularyCard[], query: string) {
  const key = searchKey(query);
  if (!key) return words;
  let index = searchIndexes.get(words);
  if (!index) {
    index = indexWords(words);
    searchIndexes.set(words, index);
  }
  const exact: VocabularyCard[] = [], prefixes: VocabularyCard[] = [], matches: VocabularyCard[] = [];
  for (const { word, forms, translation, meanings } of index) {
    if (forms.includes(key) || meanings.includes(key)) exact.push(word);
    else if (forms.some(form => form.startsWith(key))) prefixes.push(word);
    else if (forms.some(form => form.includes(key)) || translation.includes(key)) matches.push(word);
  }
  return [...exact, ...prefixes, ...matches];
}

export function VocabularySearch({ course, query }: { course: Course; query: string }) {
  const [all, setAll] = useState(true);
  const [limit, setLimit] = useState(pageSize);
  const { result, reload } = useResource(all ? 'all' : null, loadIndex);
  const local = useMemo(() => searchableWords(course), [course]);
  const words = all && result && 'value' in result ? result.value : local;
  const found = useMemo(() => findWords(words, query), [words, query]);
  return <div className="course-words">
    <div className="word-search-info">
      <p role="status" className="muted">{found.length ? 'Найдено ' + cardCount(found.length) : 'Слова не найдены.'}</p>
      <label><input type="checkbox" checked={all} onChange={event => {
        setAll(event.target.checked);
        setLimit(pageSize);
      }} />Все уровни</label>
    </div>
    {all && (!result || 'error' in result) && <Notice result={result} reload={reload} />}
    {found.length > 0 && <WordList cards={found.slice(0, limit)} />}
    {limit < found.length && <button className="button secondary" onClick={() => setLimit(limit + pageSize)}>
      Показать ещё
    </button>}
  </div>;
}

export function StudyModes({ start }: { start: (mode: PracticeMode) => void }) {
  return <div className="study-modes" role="group" aria-label="Режимы тренировки">
    {practiceModes.map(mode => <button type="button" key={mode} onClick={() => start(mode)}>
      {deckStudyModes[mode].title}
    </button>)}
  </div>;
}

export function WordList({ cards, nested }: { cards: VocabularyCard[]; nested?: boolean }) {
  const [selected, setSelected] = useState<{ level: SentenceLevel; term: string } | null>(null);
  return <>
  <ul className={nested ? 'course-word-list' : 'surface course-word-list'} aria-label="Слова и переводы">
    {cards.map(({ term, definition, entries, acceptedTerms, href, label, sentenceLevel: level }) => <li key={term}>
      <div>
        <div className="word-term-line">
          <SpokenText text={term} strong lang="en" />
          <BasketButton term={term} definition={definition} {...(level && { level })} />
        </div>
        {acceptedTerms?.length && <small lang="en">{acceptedTerms.join(', ')}</small>}
      </div>
      <span>{definition}</span>
      {(level || href) && <div className="course-word-actions">
        {level && <button type="button" aria-haspopup="dialog" className="word-examples"
          aria-label={sentenceCount + ' примеров и перевод предложений со словом ' + term}
          onClick={() => setSelected({ term, level })}>{sentenceCount} примеров</button>}
        {href && <a className="word-lesson" href={href}>{label} →</a>}
      </div>}
      {entries && <OxfordEntries term={term} entries={entries} />}
    </li>)}
  </ul>
  {selected && <Suspense fallback={<p role="status">Загружаем примеры…</p>}>
    <WordDialog {...selected} close={() => setSelected(null)} />
  </Suspense>}
  </>;
}
