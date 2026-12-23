import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Icon } from './components';
import { message } from './data';
import { useActivity } from './activity-context';
import { StudyRewards } from './study-rewards';
import { guardNavigation } from './navigation';
import { feedbackFor, matchesTranslation, recordTurn, startPractice } from './translations';
import type { Practice, Prompt } from './translations';
import { maxSentenceLength, sentenceTiles } from './word-practice';
import './study.css';
import './translation-practice.css';

type Feedback = { correct: boolean; revealed: boolean; assisted: boolean };

export function TranslationDrill({ prompts, restart, next, save, wordMode = false }: {
  prompts: Prompt[];
  restart: () => void;
  next: ReactNode;
  save: (answers: Practice['first']) => Promise<unknown>;
  wordMode?: boolean;
}) {
  const size = prompts.length;
  const [practice, setPractice] = useState(() => startPractice(size));
  const [draft, setDraft] = useState('');
  const [assembled, setAssembled] = useState<string | null>(null);
  const answer = assembled ?? draft;
  const [hint, setHint] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [status, setStatus] = useState<'playing' | 'saving' | 'failed' | 'saved'>('playing');
  const [error, setError] = useState('');
  const { stats, refresh } = useActivity();
  const [before, setBefore] = useState(stats);
  const [turn] = practice.queue;
  const prompt = prompts[turn?.index];
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const started = practice.first.length > 0 || Boolean(answer || draft || feedback);
  useEffect(() => {
    if (started && status !== 'saved') return guardNavigation(() => 'Результат ещё не сохранён. Выйти?');
  }, [started, status]);

  useEffect(() => {
    if (status === 'playing') (feedback ? button : field).current?.focus({ preventScroll: true });
    if (feedback) button.current?.scrollIntoView({ block: 'nearest' });
    else if (wordMode) field.current?.closest('dialog')?.scrollTo(0, 0);
  }, [feedback, status, wordMode]);

  async function persist(result: Practice) {
    setStatus('saving');
    setError('');
    try {
      await save(result.first);
      setStatus('saved');
      refresh();
    } catch (err) {
      setError(message(err));
      setStatus('failed');
    }
  }

  function check(reveal: boolean) {
    setFeedback({ revealed: reveal, assisted: hint, correct: !reveal && matchesTranslation(prompt, answer) });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!feedback) {
      if (answer.trim()) check(false);
      return;
    }
    const result = recordTurn(practice, feedback.correct && !feedback.assisted ? answer.trim() : null);
    setPractice(result);
    setDraft('');
    setAssembled(null);
    setFeedback(null);
    setHint(false);
    if (!result.queue.length) {
      setBefore(stats);
      if (!wordMode) window.scrollTo(0, 0);
      void persist(result);
    }
  }

  if (!turn) {
    const known = practice.first.filter(Boolean).length;
    return <section className="translate-done">
      <h2>{wordMode ? 'Практика завершена' : 'Серия завершена'}</h2>
      <p>С первой попытки без подсказок — <strong>{known} из {size}</strong>.</p>
      {known < size && <p>Вспомнили при повторе — {practice.corrected.length} из {size - known}.</p>}
      {status === 'saving' && <p role="status">Сохраняем результат…</p>}
      {status === 'failed' && <p className="notice" role="alert">{error}
        <button onClick={() => void persist(practice)}>Сохранить ещё раз</button></p>}
      {status === 'saved' && <>
        <StudyRewards before={before} total={size} known={known} />
        <div className="actions">
          {next}
          <button className="button secondary" onClick={restart}>{wordMode ? 'Повторить' : 'Повторить серию'}</button>
        </div>
      </>}
      {known < size && <section className="translate-recap">
        <h3>Что стоит закрепить</h3>
        {prompts.map((item, i) => practice.first[i] ? null : <p key={i}>{item.ru}
          <strong lang="en">{item.answers[0]}</strong>
          <small>{practice.corrected.includes(i) ? 'Вспомнили при повторе' : item.explanation}</small></p>)}
      </section>}
    </section>;
  }

  return <section className="translate-practice">
    <div className="translate-count">
      <strong>{turn.retry ? 'Повторение' : (wordMode ? 'Задание ' : 'Предложение ') + (practice.first.length + 1) + ' из ' + size}</strong>
      <span>Без подсказок · {practice.first.filter(Boolean).length}</span>
    </div>
    <div className="translate-track" aria-hidden="true">
      {Array.from({ length: size }, (_, i) => <span key={i} data-state={turn.index === i ? 'current' : practice.first[i] ? 'ok'
        : practice.corrected.includes(i) ? 'corrected' : i < practice.first.length ? 'miss' : ''} />)}
    </div>
    <form className="surface translate-sheet" onSubmit={submit}>
      <div className="translate-prompt" aria-live="polite">
        <span>{wordMode ? 'Скажите по-английски вслух' : 'Переведите на английский'}</span>
        <h2 id="sentence">{prompt.ru}</h2>
      </div>
      <div className="translate-input">
        <label htmlFor="translation">Ваш перевод</label>
        <textarea ref={field} id="translation" aria-describedby="sentence" lang="en" placeholder="Напишите по-английски"
          rows={wordMode ? 3 : 1}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) return;
            event.preventDefault();
            if (!event.repeat) event.currentTarget.form?.requestSubmit();
          }}
          autoComplete="off" autoCapitalize="sentences" spellCheck={false} autoCorrect="off" maxLength={wordMode ? maxSentenceLength : 180}
          value={answer} readOnly={!!feedback || assembled !== null} onChange={event => setDraft(event.target.value)} />
        {feedback ? <ResponseNote prompt={prompt} answer={answer} feedback={feedback} retry={turn.retry} />
          : hint ? <div className="translate-hint" role="status"><strong>{prompt.pattern}</strong><p>{prompt.hint}</p>{wordMode && <p>{prompt.explanation}</p>}</div>
            : <p className="muted">Регистр и знаки в конце не важны. Можно использовать сокращения.</p>}
        {!feedback && wordMode && <WordBank key={turn.index + '-' + turn.retry} prompt={prompt}
          update={text => { setAssembled(text); setHint(true); }} />}
        <div className="actions">
          <button ref={button} className="button primary" disabled={!feedback && !answer.trim()} type="submit">
            {feedback ? practice.queue.length === 1 && (turn.retry || (feedback.correct && !feedback.assisted))
              ? (wordMode ? 'Завершить' : 'Завершить серию') : 'Дальше' : 'Проверить'}<Icon name="right" />
          </button>
          {!feedback && <>
            {!hint && <button type="button" className="button secondary" onClick={() => { setHint(true); field.current?.focus(); }}>Подсказка</button>}
            <button type="button" className="text-button" onClick={() => check(true)}>Показать ответ</button>
          </>}
        </div>
      </div>
    </form>
    <p className="muted translate-foot">В зачёт идёт первая попытка без подсказок. После ошибки или подсказки фраза вернётся один раз.</p>
  </section>;
}

export function ResponseNote({ prompt, answer, feedback, retry }: {
  prompt: Prompt; answer: string; feedback: Feedback; retry: boolean;
}) {
  const { correct, revealed, assisted } = feedback;
  const label = revealed ? 'Вариант перевода' : !correct ? 'Сравните с образцом'
    : assisted ? 'Верно с подсказкой' : retry ? 'Теперь верно!' : 'Верно!';
  return <div className="translate-feedback" data-ok={correct} role="status">
    <strong>{label}</strong>
    <p lang="en">{prompt.answers[0]}</p>
    {!correct && <p>{feedbackFor(prompt, revealed ? '' : answer)}</p>}
    {correct && prompt.answers[0] !== answer && <small>Ваш вариант принят.</small>}
    {(!correct || assisted) && !retry && <small>Вернём эту фразу для повторения.</small>}
  </div>;
}

// Keep separate indexes for repeated words. The answer still goes through
// the same checker, and using this support always queues an unaided recall.
function WordBank({ prompt, update }: { prompt: Prompt; update: (text: string | null) => void }) {
  const [tiles] = useState(() => {
    const words = sentenceTiles(prompt.answers[0]);
    const original = words.join(' ');
    for (let i = words.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [words[i], words[j]] = [words[j], words[i]];
    }
    if (words.join(' ') === original) words.push(words.shift()!);
    return words;
  });
  const [picked, setPicked] = useState<number[] | null>(null);
  function select(next: number[]) {
    setPicked(next);
    update(next.map(i => tiles[i]).join(' '));
  }
  if (!picked) return <button className="word-bank-open" type="button" onClick={() => select([])}>
    Собрать из слов с подсказкой
  </button>;
  return <div className="word-bank" role="group" aria-label="Составьте предложение из слов">
    {tiles.map((word, i) => <button key={i} type="button" lang="en" disabled={picked.includes(i)}
      onClick={() => select([...picked, i])}>{word}</button>)}
    <button type="button" disabled={!picked.length} onClick={() => select(picked.slice(0, -1))}>Отменить слово</button>
    <button type="button" onClick={() => { setPicked(null); update(null); }}>Вернуться к вводу</button>
  </div>;
}
