import { Icon, Notice } from './components';
import { api, useResource } from './data';
import { useState } from 'react';
import { TranslationDrill } from './translation-drill';
import { sentenceLevels, sentenceLevel } from './word-practice';
import { WordLibrary } from './word-library';
export { ResponseNote } from './translation-drill';
import { SpeechButton } from './speech-controls';
import {
  grammarTopics, roundCount, roundSize, roundTitle, topics, translationRound,
} from './translations';
import type { Prompt, Topic } from './translations';
import './study.css';
import './translation-practice.css';

const root = '#/learning-path/translate';
const rounds = Array.from({ length: roundCount }, (_, i) => i + 1);
const series = topics.flatMap(topic => rounds.map(round => ({
  topic, round, id: topic.id + '/' + round,
})));
type Score = { series: string; score: number };

export default function Translations({ topicId, round }: { topicId?: string; round: number }) {
  const topic = topics.find(item => item.id === topicId);
  const { result, reload } = useResource<{ progress: Score[] }>(topicId ? null : '/translations');
  if (topicId && !sentenceLevel(topicId)) {
    if (!topic || !rounds.includes(round)) return <><a href={root} className="back">← К темам</a><h1>Серия не найдена</h1></>;
    return <Lesson topic={topic} round={round} />;
  }
  return <div className="translate">
    <a className="back" href="#/learning-path">← К урокам</a>
    <header className="page-heading"><h1>Перевод предложений</h1></header>
    <nav aria-label="Выбор курса перевода" className="translation-levels">
      <a href={root} aria-current={!topicId ? 'page' : undefined}>A1–A2 · Грамматика</a>
      {sentenceLevels.map(id => <a key={id} href={root + '/' + id}
        aria-current={topicId === id ? 'page' : undefined}>{id.toUpperCase()}</a>)}
    </nav>
    {topicId && sentenceLevel(topicId) ? <WordLibrary level={topicId} />
      : !result || 'error' in result ? <Notice result={result} reload={reload} />
      : <Curriculum progress={result.value.progress} />}
  </div>;
}

export function Curriculum({ progress }: { progress: Score[] }) {
  const scores = new Map(progress.map(p => [p.series, p.score]));
  const remaining = series.filter(item => !scores.has(item.id));
  const next = remaining[0] ?? series.reduce((a, b) => scores.get(a.id)! <= scores.get(b.id)! ? a : b);
  const done = series.length - remaining.length;
  return <>
    <section className="feature translate-cover">
      <div>
        <span>Английский A1–A2 · С русского на английский</span>
        <h2>{next.topic.name}</h2>
        <p>{next.topic.grammar} · Серия {next.round} из {roundCount}</p>
        <a className="button feature-button" href={root + '/' + next.id}>
          {!done ? 'Начать первую серию' : remaining.length ? 'Продолжить' : 'Повторить серию'}<Icon name="right" />
        </a>
      </div>
      <div className="translate-example">
        <span>{next.topic.examples[0][0]}</span>
        <Icon name="down" />
        <strong lang="en">{next.topic.examples[0][1]}</strong>
      </div>
    </section>
    <div className="translate-overall">
      <label htmlFor="translation-progress">Пройдено {done} из {series.length} серий</label>
      <progress id="translation-progress" value={done} max={series.length} />
    </div>
    <h2>Темы</h2>
    <p className="muted">{grammarTopics.length} тем и {(grammarTopics.length * roundCount * roundSize).toLocaleString('ru')} предложений. В конце — смешанная практика.
      В каждой серии — правило, словарь и {roundSize} переводов. Можно начать с любой темы.</p>
    <div className="translate-topics">
      {topics.map((item, index) => {
        const complete = rounds.filter(n => scores.has(item.id + '/' + n)).length;
        return <details className="surface" key={item.id} open={item === next.topic}>
          <summary>
            <span className="translate-num">{complete === roundCount ? <Icon name="check" /> : index + 1}</span>
            <span><strong>{item.name}</strong><small>{item.grammar}</small></span>
            <span>{complete} / {roundCount}</span><Icon name="chevron" />
          </summary>
          <div className="translate-rounds">
            {rounds.map(n => {
              const id = item.id + '/' + n;
              const score = scores.get(id);
              return <a key={id} href={root + '/' + id} aria-current={id === next.id ? 'step' : undefined}>
                <span>{n}. {roundTitle(item, n)}</span>
                {score === undefined ? <Icon name="right" /> :
                  <strong><span className="sr-only">Лучший результат </span>{score}/{roundSize}</strong>}
              </a>;
            })}
          </div>
        </details>;
      })}
    </div>
  </>;
}

function Lesson({ topic, round }: { topic: Topic; round: number }) {
  const [prompts] = useState(() => translationRound(topic, round));
  const [run, setRun] = useState('');
  const next = series[topics.indexOf(topic) * roundCount + round];
  function start() {
    window.scrollTo(0, 0);
    setRun(crypto.randomUUID());
  }
  return <div className="translate">
    <a className="back" href={root}>← Все темы перевода</a>
    <header className="page-heading">
      <div><h1>{topic.name}</h1><p>{topic.grammar} · Серия {round} из {roundCount} · {roundTitle(topic, round)}</p></div>
    </header>
    {run ? <TranslationDrill key={run} prompts={prompts} restart={start}
      save={answers => api('/translations/' + topic.id + '/' + round, 'POST', { id: run, answers })}
      next={<a className="button primary" href={next ? root + '/' + next.id : root}>
        {next ? next.round === 1 ? 'Следующая тема' : 'Следующая серия' : 'К списку тем'}<Icon name="right" />
      </a>} />
      : <Preparation topic={topic} prompts={prompts} start={start} />}
  </div>;
}

export function Preparation({ topic, prompts, start }: { topic: Topic; prompts: Prompt[]; start: () => void }) {
  return <>
    <section className="translate-rule">
      <div>
        <h2>{topic.pattern}</h2>
        <p>{topic.rule}</p>
        <button className="button primary" onClick={start}>К практике<Icon name="right" /></button>
      </div>
      <div className="translate-samples">
        {topic.examples.map(([ru, en]) => <p key={ru}>{ru}<strong lang="en">{en}</strong></p>)}
      </div>
    </section>
    <h2>Лексика серии</h2>
    <p className="muted">Прочитайте выражения и попробуйте вспомнить их во время практики.
      {prompts.some(p => p.vocabulary.verb) && ' Кнопка с динамиком озвучивает глагол в начальной форме.'}</p>
    <dl className="translate-words">
      {prompts.map(({ vocabulary: word }) => <div key={word.ru}>
        <dt lang="en">{word.en}{word.verb && <SpeechButton text={word.verb} />}</dt>
        <dd>{word.ru}{word.form && <small lang="en">{word.verb} → {word.form}</small>}</dd>
      </div>)}
    </dl>
    <button className="button primary" onClick={start}>Перевести {roundSize} предложений<Icon name="right" /></button>
  </>;
}
