import { useState } from 'react';
import { Notice, normalizeQuery } from './components';
import { useResource } from './data';
import { deckStudyModes, StudyRun } from './study';

type OxfordWord = {
  term: string;
  entries: { part: string; path: string }[];
  translation: string;
};

type OxfordTopic = { id: string; title: string; words: OxfordWord[] };

const levelFiles = {
  a1: () => import('./oxford-words/a1.json'),
  a2: () => import('./oxford-words/a2.json'),
  b1: () => import('./oxford-words/b1.json'),
  b2: () => import('./oxford-words/b2.json'),
  c1: () => import('./oxford-words/c1.json'),
};

type OxfordLevel = keyof typeof levelFiles;

export function isOxfordLevel(level: string): level is OxfordLevel {
  return Object.hasOwn(levelFiles, level);
}

async function loadTopics(level: string): Promise<OxfordTopic[]> {
  if (!isOxfordLevel(level)) return [];
  if (level !== 'a1') return (await levelFiles[level]()).default;

  const [a1, ungraded] = await Promise.all([levelFiles.a1(), import('./oxford-words/ungraded.json')]);
  return [...a1.default, {
    id: 'ungraded',
    title: 'Без указанного уровня',
    words: ungraded.default.flatMap((topic) => topic.words),
  }];
}

const dictionaryBase = 'https://www.oxfordlearnersdictionaries.com/definition/english/';
const partLabels: Record<string, string> = {
  noun: 'существительное',
  verb: 'глагол',
  adjective: 'прилагательное',
  adverb: 'наречие',
  pronoun: 'местоимение',
  preposition: 'предлог',
  determiner: 'определитель',
  number: 'числительное',
  'ordinal number': 'порядковое числительное',
  conjunction: 'союз',
  exclamation: 'междометие',
  'modal verb': 'модальный глагол',
  'auxiliary verb': 'вспомогательный глагол',
  'indefinite article': 'неопределённый артикль',
  'definite article': 'определённый артикль',
  'linking verb': 'глагол-связка',
  'infinitive marker': 'частица инфинитива',
};

const pageSize = 24;
const practiceSize = 20;
const topicModes = ['cards', 'match', 'write', 'test'] as const;
type TopicMode = typeof topicModes[number];
const displayTerms: Record<string, string> = { i: 'I', aids: 'AIDS', cd: 'CD', dvd: 'DVD', tv: 'TV' };

export function OxfordVocabulary({ level, topicId, topicsHref }: { level: string; topicId?: string; topicsHref: string }) {
  const { result, reload } = useResource<OxfordTopic[]>(level, loadTopics);
  if (!result || 'error' in result) return <Notice result={result} reload={reload} />;

  const topic = topicId ? result.value.find(({ id }) => id === topicId) : undefined;
  if (topicId && !topic) return <section className="surface path-message">
    <h2>Тема не найдена</h2>
    <a className="back" href={topicsHref}>← Ко всем темам</a>
  </section>;

  return topic ? <OxfordTopicPage topic={topic} topicsHref={topicsHref} />
    : <OxfordTopics level={level} topics={result.value} />;
}

function findWords(words: OxfordWord[], query: string) {
  const search = normalizeQuery(query);
  return search ? words.filter(({ term, translation }) => normalizeQuery(term).includes(search)
    || normalizeQuery(translation).includes(search)) : words;
}

const plurals = new Intl.PluralRules('ru');

function wordCount(count: number) {
  const plural = plurals.select(count);
  return `${count} ${plural === 'one' ? 'слово' : plural === 'few' ? 'слова' : 'слов'}`;
}

function OxfordTopics({ level, topics }: { level: string; topics: OxfordTopic[] }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const showWords = Boolean(normalizeQuery(query));
  const matchingTopics = topics.map((topic) => ({ ...topic, words: findWords(topic.words, query) }));
  const total = matchingTopics.reduce((count, { words }) => count + words.length, 0);
  let remaining = limit;

  function topicHref(id: string) {
    return `#/learning-path/${level}/oxford/${id}`;
  }

  return <div className="oxford-content">
    <h2>Слова Oxford 5000 по темам</h2>
    <label className="oxford-search">Поиск по слову или переводу
      <input type="search" maxLength={100} value={query} onChange={(event) => {
        setQuery(event.target.value);
        setLimit(pageSize);
      }} />
    </label>
    {showWords ? <>
      <p className="muted" role="status">{total ? `Показано ${Math.min(limit, total)} из ${total}` : 'Слова не найдены.'}</p>
      {matchingTopics.map(({ id, title, words }) => {
        const visible = words.slice(0, remaining);
        remaining -= visible.length;
        if (!visible.length) return null;
        return <section className="surface oxford-topic" key={id}>
          <h3><a href={topicHref(id)}>{title}</a></h3>
          <OxfordWordList words={visible} />
        </section>;
      })}
      {limit < total && <button type="button" className="button secondary" onClick={() => setLimit((size) => size + pageSize)}>
        Показать ещё
      </button>}
    </> : <ul className="oxford-topic-grid" aria-label="Темы">
      {topics.map(({ id, title, words }) => <li key={id}>
        <a className="surface oxford-topic-card" href={topicHref(id)}>
          <strong>{title}</strong>
          <span>{wordCount(words.length)}</span>
        </a>
      </li>)}
    </ul>}
  </div>;
}

function OxfordTopicPage({ topic, topicsHref }: { topic: OxfordTopic; topicsHref: string }) {
  const [query, setQuery] = useState('');
  const [part, setPart] = useState(0);
  const [run, setRun] = useState<{ mode: TopicMode; attempt: number } | null>(null);
  const matches = findWords(topic.words, query);
  const partCount = Math.ceil(matches.length / practiceSize);
  const offset = part * practiceSize;
  const words = matches.slice(offset, offset + practiceSize);

  function start(mode: TopicMode) {
    setRun((current) => ({ mode, attempt: (current?.attempt ?? 0) + 1 }));
  }

  if (run) return <StudyRun key={run.attempt} title={topic.title}
    activityCards={practiceCards(words, topic.words)}
    plan={{ title: 'Тренировка темы', stages: [run.mode] }}
    restart={() => start(run.mode)} exit={() => setRun(null)} exitLabel="К теме" />;

  return <div className="oxford-content">
    <a className="back" href={topicsHref}>← Ко всем темам</a>
    <h2 tabIndex={-1} ref={focusTopic}>{topic.title}</h2>
    <label className="oxford-search">Поиск в теме
      <input type="search" maxLength={100} value={query} onChange={(event) => {
        setQuery(event.target.value);
        setPart(0);
      }} />
    </label>
    {words.length ? <>
      <section className="surface oxford-practice" aria-labelledby="oxford-practice-heading">
        <h3 id="oxford-practice-heading">Тренировка</h3>
        {partCount > 1 ? <label>Слова для тренировки
          <select value={part} onChange={(event) => setPart(Number(event.target.value))}>
            {Array.from({ length: partCount }, (_, index) => <option key={index} value={index}>
              {index * practiceSize + 1}–{Math.min((index + 1) * practiceSize, matches.length)} из {matches.length}
            </option>)}
          </select>
        </label> : <p className="muted" role="status">{wordCount(words.length)}</p>}
        <div className="study-modes" role="group" aria-label="Режимы тренировки">
          {topicModes.map((mode) => <button key={mode} type="button" onClick={() => start(mode)}>
            {deckStudyModes[mode].title}
          </button>)}
        </div>
      </section>
      <section className="surface oxford-topic" aria-label="Слова в выбранной части">
        <OxfordWordList words={words} />
      </section>
      {partCount > 1 && <nav className="actions" aria-label="Части темы">
        <button type="button" className="button secondary" disabled={part === 0} onClick={() => setPart(part - 1)}>
          Предыдущая часть
        </button>
        <button type="button" className="button secondary" disabled={part + 1 === partCount} onClick={() => setPart(part + 1)}>
          Следующая часть
        </button>
      </nav>}
    </> : <p className="muted" role="status">Слова не найдены.</p>}
  </div>;
}

function practiceCards(words: OxfordWord[], topicWords: OxfordWord[]) {
  const termsByTranslation = new Map<string, string[]>();
  for (const { term, translation } of topicWords) {
    const key = normalizeQuery(translation);
    const terms = termsByTranslation.get(key) ?? [];
    terms.push(term);
    termsByTranslation.set(key, terms);
  }

  return words.map(({ term, translation }) => ({
    term: displayTerms[term] ?? term,
    definition: translation,
    acceptedTerms: termsByTranslation.get(normalizeQuery(translation))?.filter((other) => other !== term),
  }));
}

function OxfordWordList({ words }: { words: OxfordWord[] }) {
  return <ul>
    {words.map(({ term, entries, translation }) => {
      const displayTerm = displayTerms[term] ?? term;
      return <li key={term}>
        <strong lang="en">{displayTerm}</strong>
        <span>{translation}</span>
        <div className="oxford-entries">
          {entries.map(({ part, path }) => <a key={part} href={dictionaryBase + path} target="_blank" rel="noreferrer"
            aria-label={`${displayTerm}, ${partLabels[part] ?? part}, в словаре Oxford`}>{partLabels[part] ?? part}</a>)}
        </div>
      </li>;
    })}
  </ul>;
}

function focusTopic(element: HTMLHeadingElement | null) {
  element?.focus();
}
