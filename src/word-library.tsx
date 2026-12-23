import { useMemo, useState } from 'react';
import { a2Overview } from './a2-overview';
import { Icon, Notice, SearchBox } from './components';
import { courseTopics, findWords, loadCourse } from './course-vocabulary';
import type { Course } from './course-vocabulary';
import { useResource } from './data';
import { partSize, sentenceCount } from './word-practice';
import type { SentenceLevel } from './word-practice';
import { BasketButton } from './word-basket';
import WordDialog from './word-dialog';

type Score = { term: string; parts: number; score: number };

export function WordLibrary({ level }: { level: SentenceLevel }) {
  const content = useResource(level, loadCourse);
  const scores = useResource<{ progress: Score[] }>('/word-translations/' + level + '/progress');
  if (!content.result || 'error' in content.result) return <Notice result={content.result} reload={content.reload} />;
  if (!scores.result || 'error' in scores.result) return <Notice result={scores.result} reload={scores.reload} />;
  return <Words key={level} level={level} course={content.result.value} progress={scores.result.value.progress} refresh={scores.refresh} />;
}

function Words({ level, course, progress, refresh }: {
  level: SentenceLevel; course: Course; progress: Score[]; refresh: () => void;
}) {
  const [selected, select] = useState<{ term: string; part?: 1 | 2 }>();
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('');
  const [limit, setLimit] = useState(24);
  const groups = useMemo(() => courseTopics(course), [course]);
  const byWord = useMemo(() => new Map(progress.map(item => [item.term, item])), [progress]);
  const list = useMemo(() => topic ? groups.find(g => g.id === topic)!.words : groups.flatMap(g => g.words), [topic, groups]);
  const visible = useMemo(() => findWords(list, query), [list, query]);
  const done = progress.filter(p => p.parts === 2).length;
  const next = visible.find(w => byWord.get(w.term)?.parts === 1) ?? visible.find(w => !byWord.has(w.term)) ?? visible[0];

  return <section className="word-library">
    <div className="word-library-intro">
      <div>
        <h2>Слова {level.toUpperCase()} в предложениях</h2>
        <p>Переведите {partSize} предложений с русского на английский. Затем закрепите слово ещё в {partSize} фразах с другой грамматикой.</p>
        <label htmlFor="words-progress">Полностью пройдено {done.toLocaleString('ru')} из {course.wordCount.toLocaleString('ru')} слов</label>
        <progress id="words-progress" value={done} max={course.wordCount} />
      </div>
      {next && <button type="button" className="button primary" aria-haspopup="dialog" onClick={() => select({ term: next.term })}>
        <span>{byWord.get(next.term)?.parts === 2 ? 'Повторить' : byWord.has(next.term) ? 'Продолжить' : 'Начать'} · <b lang="en">{next.term}</b></span><Icon name="right" />
      </button>}
    </div>
    {level === 'a2' && <details className="surface word-samples word-guide">
      <summary><Icon name="course" />Грамматика A2 в примерах<Icon name="chevron" /></summary>
      <p className="muted">Выберите пример, чтобы открыть слово. Нужная серия будет выделена.</p>
      <div className="word-guide-grid">
        {a2Overview.map(([title, example, term, part]) =>
          <button key={title} type="button" aria-haspopup="dialog" onClick={() => select({ term, part })}>
            <strong>{title}</strong><span lang="en">{example}</span><Icon name="chevron" />
          </button>)}
      </div>
    </details>}
    <div className="word-library-search">
      <SearchBox label="Поиск по слову или переводу" value={query} onChange={v => { setQuery(v); setLimit(24); }} />
      <label>Тема
        <select value={topic} onChange={e => { setTopic(e.target.value); setLimit(24); }}>
          <option value="">Все темы</option>
          {groups.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
        </select>
      </label>
    </div>
    {visible.length ? <ul className="surface word-library-list">
      {visible.slice(0, limit).map(w => {
        const score = byWord.get(w.term);
        return <li key={w.term} className="word-library-row">
          <button type="button" className="word-library-open" aria-haspopup="dialog" onClick={() => select({ term: w.term })}>
            <strong lang="en">{w.term}</strong><span>{w.definition}</span>
            <small>{score ? 'Верно ' + score.score + '/' + score.parts * partSize : sentenceCount + ' примеров'}<Icon name="chevron" /></small>
          </button>
          <BasketButton term={w.term} definition={w.definition} level={level} />
        </li>;
      })}
    </ul> : <p role="status">Совпадений нет. Попробуйте другое слово или смените тему.</p>}
    {visible.length > limit && <button className="button secondary" type="button"
      onClick={() => setLimit(limit + 24)}>Показать ещё</button>}
    {selected && <WordDialog {...selected} level={level} close={() => select(undefined)} refresh={refresh} />}
  </section>;
}
