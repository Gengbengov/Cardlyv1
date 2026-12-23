import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon, Notice } from './components';
import { api, useResource } from './data';
import { mayLeave } from './navigation';
import { SpeechButton } from './speech-controls';
import { TranslationDrill } from './translation-drill';
import { BasketButton } from './word-basket';
import { findTerm, partSize, sentencesPath } from './word-practice';
import type { SentenceLevel, WordPractice } from './word-practice';
import './word-practice.css';

type Props = { level: SentenceLevel; term: string; part?: 1 | 2; close: () => void; refresh?: () => void };
const range = (part: 1 | 2) => ((part - 1) * partSize + 1) + '–' + part * partSize;

export default function WordDialog({ level, term, part: suggested, close, refresh }: Props) {
  const { result, reload } = useResource<WordPractice>(sentencesPath(level, term));
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [run, setRun] = useState<{ id: string; part: 1 | 2 } | null>(null);
  const [scores, setScores] = useState<WordPractice['scores']>();
  const [changed, setChanged] = useState(false);
  function exit() {
    if (!mayLeave()) return;
    close();
    if (changed) refresh?.();
  }
  function showExamples() {
    if (!mayLeave()) return;
    setRun(null);
    dialog.current?.scrollTo(0, 0);
  }
  function start(part: 1 | 2) {
    setRun({ part, id: crypto.randomUUID() });
    dialog.current?.scrollTo(0, 0);
  }
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const info = result && 'value' in result ? result.value : null;
  const part = run?.part ?? 1;
  const best = scores ?? info?.scores;
  return <dialog className="word-dialog translate" ref={dialog} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); exit(); }}
    onClick={event => { if (event.target === event.currentTarget && !run) exit(); }}>
    <div className="word-dialog-body">
      <header className="word-dialog-header">
        <div>
          <span>{level.toUpperCase()} · {run ? 'Предложения ' + range(part) : 'Перевод предложений'}</span>
          <div className="word-title">
            <h2 id={heading} lang="en">{term}</h2>
            <SpeechButton text={term} />
            {info && <BasketButton term={term} definition={info.definition} level={level} />}
          </div>
        </div>
        <button type="button" className="icon-button" aria-label="Закрыть" onClick={exit}><Icon name="close" /></button>
      </header>
      {!info || !best ? <Notice result={result} reload={reload} /> : !run ? <>
        <p className="word-meaning">{info.definition}</p>
        <p className="word-directions">Сначала скажите перевод вслух, затем запишите его или соберите из слов. После проверки сравните свой ответ с образцом.</p>
        <div className="word-parts">
          {([1, 2] as const).map(n => {
            const score = best[n - 1];
            const current = n === (suggested ?? (best[0] !== null && best[1] === null ? 2 : 1));
            return <button type="button" key={n} className={'button ' + (current ? 'primary' : 'secondary')} onClick={() => start(n)}>
              {suggested === n && <small>С выбранным примером</small>}
              <span>Предложения {range(n)}</span>
              <small>{score === null ? (n === 1 ? 'Разные ситуации' : 'Новые конструкции') : 'Повторить · Лучший результат ' + score + '/' + partSize}</small>
            </button>;
          })}
        </div>
        <details className="word-samples">
          <summary><Icon name="course" />Все {info.prompts.length} примеров с переводом<Icon name="chevron" /></summary>
          <ol>{info.prompts.map((p, index) => <li key={p.ru}>
            <span aria-hidden="true">{index + 1}</span>
            <div>
              <p lang="en"><MarkedSentence text={p.answers[0]} term={term} /></p>
              <p>{p.ru}</p>
              <small>{p.pattern}</small>
            </div>
          </li>)}</ol>
        </details>
      </> : <>
        <button type="button" className="back word-back" onClick={showExamples}>← К примерам</button>
        <TranslationDrill key={run.id} wordMode prompts={info.prompts.slice((part - 1) * partSize, part * partSize)}
          restart={() => start(part)} save={async answers => {
            const { known } = await api<{ known: number }>(sentencesPath(level, term, part), 'POST', { id: run.id, answers });
            const updated: WordPractice['scores'] = [...best];
            updated[part - 1] = Math.max(best[part - 1] ?? 0, known);
            setScores(updated);
            setChanged(true);
          }}
          next={<button className="button primary" type="button" onClick={() => part === 1 ? start(2) : showExamples()}>
            {part === 1 ? 'К предложениям ' + range(2) : 'К результатам слова'}<Icon name="right" />
          </button>} />
      </>}
    </div>
  </dialog>;
}

function MarkedSentence({ text, term }: { text: string; term: string }) {
  const match = findTerm(text, term);
  if (!match) return <>{text}</>;
  const end = match.index + match[0].length;
  return <>{text.slice(0, match.index)}<mark>{text.slice(match.index, end)}</mark>{text.slice(end)}</>;
}
