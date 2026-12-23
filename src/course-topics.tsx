import { useMemo, useState } from 'react';
import { normalizeQuery } from './components';
import { courseHref, courseTopics, findWords, StudyModes, topicHref, WordList } from './course-vocabulary';
import type { Course, PracticeMode, VocabularyCard } from './course-vocabulary';
import { api } from './data';
import { PathSchedule, useLevelSchedule } from './path-schedule';
import { plural } from './plural';
import { reviewLimit, topicSource } from './review';
import { StudyRun } from './study';
import { withAlternativeTerms } from './study-answers';

type Topic = ReturnType<typeof courseTopics>[number];
const numberFormat = new Intl.NumberFormat('ru');
const pageSize = 24;

function wordCount(count: number) {
  return numberFormat.format(count) + ' ' + plural(count, 'слово', 'слова', 'слов');
}

export function levelWordCount(count: number) {
  return wordCount(count) + ' с переводом';
}

export function CourseTopics({ course, topicId }: { course: Course; topicId?: string }) {
  const topics = useMemo(() => courseTopics(course), [course]);
  if (!topicId) return <TopicsOverview course={course} topics={topics} />;
  const selected = topics.find(topic => topic.id === topicId);
  return selected ? <TopicPage topic={selected} level={course.id} />
    : <section className="surface path-message">
      <h2>Тема не найдена</h2>
      <a className="back" href={courseHref(course.id)}>← Ко всем темам</a>
    </section>;
}

function TopicSearch({ label, query, onChange }: {
  label: string; query: string; onChange: (value: string) => void;
}) {
  return <label className="oxford-search">{label}
    <input type="search" maxLength={100} value={query} onChange={event => onChange(event.target.value)} />
  </label>;
}

function TopicsOverview({ course, topics }: { course: Course; topics: Topic[] }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const { id, wordCount: total } = course;
  const { sources } = useLevelSchedule(id, true);
  const search = normalizeQuery(query);
  return <div className="oxford-content">
    <div className="oxford-heading">
      <h2>{id === 'c2' ? 'Слова и выражения по темам' : 'Слова Oxford 5000 и Longman по темам'}</h2>
      <p className="level-word-count" aria-label="Всего на уровне">
        <strong>Английский {id.toUpperCase()}</strong>
        <span>{levelWordCount(total)}</span>
      </p>
      <TopicSearch label="Поиск по слову или переводу" query={query}
        onChange={value => { setQuery(value); setLimit(pageSize); }} />
    </div>
    {search ? <TopicResults level={id} topics={topics} query={search} limit={limit} more={() => setLimit(limit + pageSize)} />
      : <ul className="oxford-topic-grid" aria-label="Темы">
        {topics.map(topic => {
          const stats = sources.get(topicSource(id, topic.id));
          return <li key={topic.id}>
            <a className="surface oxford-topic-card" href={topicHref(id, topic.id)}>
              <strong>{topic.title}</strong>
              <span>{stats ? 'Пройдено ' + stats.seen + ' из ' + topic.words.length : wordCount(topic.words.length)}</span>
              {stats && (stats.due > 0 ? <small className="tile-due">Пора повторить · {stats.due}</small>
                : <small className="muted">Закреплено {stats.mastered}</small>)}
            </a>
          </li>;
        })}
      </ul>}
  </div>;
}

// Rank the entire level before grouping a page. Otherwise a short exact
// answer like “ad” may be hidden behind dozens of less relevant matches.
export function indexTopics(topics: Topic[]) {
  const byWord = new Map<VocabularyCard, Topic>();
  for (const topic of topics) for (const word of topic.words) byWord.set(word, topic);
  const words = [...byWord.keys()];
  return (query: string, limit: number) => {
    const matches = findWords(words, query);
    const groups = new Map<Topic, VocabularyCard[]>();
    for (const word of matches.slice(0, limit)) {
      const topic = byWord.get(word)!;
      const visible = groups.get(topic) ?? [];
      visible.push(word);
      groups.set(topic, visible);
    }
    return { total: matches.length, groups };
  };
}

function TopicResults({ level, topics, query, limit, more }: {
  level: string; topics: Topic[]; query: string; limit: number; more: () => void;
}) {
  const search = useMemo(() => indexTopics(topics), [topics]);
  const { total, groups } = search(query, limit);
  return <>
    <p className="muted" role="status">{total ? 'Показано ' + Math.min(limit, total) + ' из ' + total : 'Слова не найдены.'}</p>
    {[...groups].map(([topic, visible]) => <section className="surface oxford-topic" key={topic.id}>
      <h3><a href={topicHref(level, topic.id)}>{topic.title}</a></h3>
      <WordList cards={visible} nested />
    </section>)}
    {limit < total && <button type="button" className="button secondary" onClick={more}>
      Показать ещё
    </button>}
  </>;
}

function focusTopic(element: HTMLHeadingElement | null) {
  element?.focus();
}

function TopicPage({ topic, level }: { topic: Topic; level: string }) {
  const [query, setQuery] = useState('');
  const [part, setPart] = useState(0);
  const [run, setRun] = useState<{ mode: PracticeMode; id: string } | null>(null);
  const source = topicSource(level, topic.id);
  const matches = findWords(topic.words, query);
  const partCount = Math.ceil(matches.length / reviewLimit);
  const offset = part * reviewLimit;
  const words = matches.slice(offset, offset + reviewLimit);
  const start = (mode: PracticeMode) => setRun({ mode, id: crypto.randomUUID() });

  if (run) return <TopicStudy title={topic.title} words={words} topicWords={topic.words} source={source} key={run.id}
    id={run.id} mode={run.mode} restart={() => start(run.mode)} exit={() => setRun(null)} />;

  return <div className="oxford-content">
    <a className="back" href={courseHref(level)}>← Ко всем темам</a>
    <h2 tabIndex={-1} ref={focusTopic}>{topic.title}</h2>
    <PathSchedule source={source} size={topic.words.length} />
    <TopicSearch label="Поиск в теме" query={query} onChange={value => { setQuery(value); setPart(0); }} />
    {words.length ? <>
      <section className="surface oxford-practice" aria-labelledby="oxford-practice-heading">
        <h3 id="oxford-practice-heading">Тренировка</h3>
        {partCount > 1 ? <label>Слова для тренировки
          <select value={part} onChange={event => setPart(Number(event.target.value))}>
            {Array.from({ length: partCount }, (_, i) => <option key={i} value={i}>
              {i * reviewLimit + 1}–{Math.min((i + 1) * reviewLimit, matches.length)} из {matches.length}
            </option>)}
          </select>
        </label> : <p className="muted" role="status">{wordCount(words.length)}</p>}
        <StudyModes start={start} />
      </section>
      <section className="surface oxford-topic" aria-label="Слова в выбранной части">
        <WordList cards={words} nested />
      </section>
      {partCount > 1 && <nav className="actions" aria-label="Части темы">
        <button type="button" className="button secondary" disabled={!part} onClick={() => setPart(part - 1)}>
          Предыдущая часть
        </button>
        <button type="button" className="button secondary" disabled={part + 1 === partCount} onClick={() => setPart(part + 1)}>
          Следующая часть
        </button>
      </nav>}
    </> : <p className="muted" role="status">Слова не найдены.</p>}
  </div>;
}

function TopicStudy({ title, words, topicWords, source, id, mode, restart, exit }: {
  title: string; words: VocabularyCard[]; topicWords: VocabularyCard[]; source: string;
  id: string; mode: PracticeMode; restart: () => void; exit: () => void;
}) {
  const [cards] = useState(() => {
    const all = new Map(withAlternativeTerms(topicWords).map(card => [card.term, card]));
    return words.map(card => all.get(card.term)!);
  });
  return <StudyRun title={title} activityCards={cards} plan={{ title: 'Тренировка темы', stages: [mode] }}
    saveResult={(_known, _total, answers) => api('/oxford-study', 'POST', { id, source, answers })}
    savedMessage="Прогресс темы и даты повторений сохранены."
    restart={restart} exit={exit} exitLabel="К теме" />;
}
