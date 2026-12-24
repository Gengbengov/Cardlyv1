import { useEffect, useRef, useState } from 'react';
import type { StudyStats } from './activity';
import { useActivity } from './activity-context';
import { StudyRewards } from './study-rewards';
import { SpeechButton, SpokenText, useSpeechOptions } from './speech-controls';
import { dictationCards } from './english-words';
import { stopSpeech } from './speech';
import type { FormEvent } from 'react';
import { CardMark, cardCount } from './components';
import { api, ApiError, message } from './data';
import { CardPicture, ImageSource } from './card-picture';
import type { Card, Deck, TestWordAnswer } from './model';
import type { StudyReceipt } from './review';
import { reviewTime } from './progress-data';
import { evaluateTest, isCorrectAnswer, normalizeAnswer, summarize, withAlternativeTerms } from './study-answers';
import type { ActivityCard, ActivityResult, Attempt } from './study-answers';
import { guardNavigation, mayLeave, releaseNavigation } from './navigation';
import { BasketButton } from './word-basket';
import './study.css';

export const deckStudyModes = {
  cards: { title: 'Карточки', instruction: 'Вспомните термин по определению, переверните карточку и оцените ответ.' },
  match: { title: 'Сопоставление' },
  write: { title: 'Ввод ответа', instruction: 'Прочитайте определение и напишите термин по памяти.' },
  test: { title: 'Тест' },
  learn: { title: 'Заучивание' },
  spell: { title: 'Диктант' },
};
const studyModes = { ...deckStudyModes, daily: { title: 'Слова на сегодня' } };

type StudyMode = keyof typeof studyModes;
type CompleteStudy = (result: ActivityResult) => void;
export type StudyPlan = { title: string; stages: readonly StudyMode[]; limit?: number };

const quickPlan: StudyPlan = { title: 'Быстрое повторение', stages: ['cards', 'match'], limit: 8 };
const fullPlan: StudyPlan = { title: 'Полная тренировка', stages: ['cards', 'match', 'write', 'test'] };

export function Study({ deck, context }: { deck: Deck; context: string }) {
  const [selection, setSelection] = useState<{ plan: StudyPlan; id: string } | null>(null);

  const { libraryId } = useSpeechOptions();
  const cards = deck.cards.map((card, index) => ({ ...card, index }));
  const spellCards = dictationCards(cards, libraryId);

  function start(plan: StudyPlan) {
    setSelection({ plan, id: crypto.randomUUID() });
  }

  if (selection) return <StudyRun key={selection.id} title={deck.title} plan={selection.plan}
    activityCards={selection.plan.stages[0] === 'spell' ? spellCards : cards}
    saveResult={(known, total, answers) => api(`/decks/${deck.id}/study`, 'POST', {
      id: selection.id, known, total, revision: deck.revision, answers: answers.map(({ index, correct }) => ({ index, correct })),
    })}
    restart={() => start(selection.plan)} exit={() => setSelection(null)} />;

  return <div className="study-workspace">
    <a className="back" href={`#/decks/${deck.id}${context}`}>← К набору</a>
    <header className="page-heading study-heading">
      <div><h1 ref={focusHeading} tabIndex={-1}>Выберите тренировку</h1><p>{deck.title} · {cardCount(deck.cardCount)}</p></div>
    </header>
    <div className="study-plans">
      <PlanOption plan={quickPlan} count={Math.min(quickPlan.limit ?? deck.cardCount, deck.cardCount)} onStart={() => start(quickPlan)} />
      <PlanOption plan={fullPlan} count={deck.cardCount} full onStart={() => start(fullPlan)} />
    </div>
    <details className="surface individual-modes">
      <summary>Выбрать отдельное упражнение</summary>
      <div className="study-modes" role="group" aria-label="Отдельные упражнения">
        {(Object.keys(deckStudyModes) as (keyof typeof deckStudyModes)[]).map((mode) => <button key={mode} type="button"
          disabled={mode === 'spell' && !spellCards.length}
          onClick={() => start({ title: deckStudyModes[mode].title, stages: [mode] })}>{deckStudyModes[mode].title}</button>)}
      </div>
      <p className="muted" role="status">
        {!libraryId ? 'Диктант доступен после подключения озвучки.' : spellCards.length
          ? 'Для диктанта отобрано карточек с озвучкой — ' + spellCards.length + ' из ' + deck.cardCount + '.'
          : 'Для диктанта нужна хотя бы одна карточка с озвученным английским словом.'}
      </p>
    </details>
  </div>;
}

function PlanOption({ plan, count, full, onStart }: {
  plan: StudyPlan; count: number; full?: boolean; onStart: () => void;
}) {
  return <section className={full ? 'plan-option plan-option-full' : 'plan-option'}>
    <div className="plan-meta"><CardMark /><span>{cardCount(count)} · {plan.stages.length} этапа</span></div>
    <h2>{plan.title}</h2>
    <p>{full ? 'Пройдите весь набор и проверьте себя в итоговом тесте.'
      : 'Освежите термины и закрепите их в упражнении на пары.'}</p>
    <ol className="plan-preview">
      {plan.stages.map((mode) => <li key={mode}>{studyModes[mode].title}</li>)}
    </ol>
    <button type="button" className={full ? 'button feature-button' : 'button primary'}
      onClick={onStart}>{full ? 'Начать полную тренировку' : 'Начать быстрое повторение'}</button>
  </section>;
}

function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus();
}

export function StudyRun({ title, activityCards, plan, saveResult, restart, exit, nextHref, exitLabel, savedMessage, queue }: {
  title: string;
  activityCards: ActivityCard[];
  plan: StudyPlan;
  saveResult?: (known: number, total: number, answers: TestWordAnswer[]) => Promise<StudyReceipt>;
  restart?: () => void;
  exit: () => void;
  nextHref?: string;
  exitLabel?: string;
  savedMessage?: string;
  queue?: { hasMore: boolean; reload: () => void };
}) {
  const [cards] = useState(() => {
    const all = withAlternativeTerms(activityCards);
    return plan.limit !== undefined && all.length > plan.limit ? shuffle(all).slice(0, plan.limit) : all;
  });
  const [stage, setStage] = useState(0);
  const [scores, setScores] = useState<number[]>([]);
  const [status, setStatus] = useState<'saving' | 'saved' | 'failed' | 'stale' | null>(null);
  const { stats, refresh } = useActivity();
  const [before, setBefore] = useState<StudyStats | null>(null);
  const [error, setError] = useState('');
  const [nextReview, setNextReview] = useState('');
  const [activityResult, setActivityResult] = useState<ActivityResult>();
  const [reviewing, setReviewing] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const exitButton = useRef<HTMLButtonElement>(null);
  const mode = plan.stages[stage];
  const exercise = studyModes[mode];
  const score = scores[stage];
  const finished = scores.length === plan.stages.length;
  const total = activityResult?.wordAnswers.length ?? cards.length;
  const guided = plan.stages.length > 1;
  const partialReview = queue && total < cards.length;
  const mistakes = activityResult?.mistakes;
  const missedCards = activityResult?.missedCards ?? [];
  const started = useRef(false);
  useEffect(() => {
    if (finished && (!saveResult || !total || status === 'saved' || status === 'stale')) return;
    return guardNavigation(() => {
      if (!started.current && !finished) return null;
      return saveResult ? 'Результат тренировки ещё не сохранён. Выйти?' : 'Прервать тренировку и выйти?';
    });
  }, [finished, saveResult, status, total]);

  function leave() {
    if (status === 'failed' && !mayLeave()) return;
    releaseNavigation();
    exit();
  }

  function complete(result: ActivityResult) {
    const known = result.wordAnswers.length - result.missedCards.length;
    if (score !== undefined) return;
    setScores([...scores, known]);
    if (stage === plan.stages.length - 1) {
      setActivityResult(result);
      if (saveResult) void save(known, result.wordAnswers);
    }
  }

  async function save(known: number, answers: TestWordAnswer[]) {
    if (!saveResult || !answers.length) return;
    setStatus('saving');
    setError('');
    try {
      const receipt = await saveResult(known, answers.length, answers);
      if (receipt.now && receipt.nextDueAt) setNextReview(reviewTime(receipt.nextDueAt, receipt.now));
      setBefore(stats);
      refresh();
      setStatus('saved');
    } catch (error) {
      setError(message(error));
      setStatus(queue && error instanceof ApiError && error.status === 409 ? 'stale' : 'failed');
    }
  }

  return <div className="study-workspace">
    <div className="study-run-bar">
      <div className="study-run-context"><h1>{plan.title}</h1><span>{title} · {cardCount(cards.length)}</span></div>
      {!finished && <button className="button secondary" ref={exitButton} aria-expanded={confirmExit}
        onClick={() => { stopSpeech(); setConfirmExit(!confirmExit); }}>Выйти из тренировки</button>}
    </div>
    {confirmExit && !finished && <div className="surface study-exit">
      <p>{saveResult ? 'Если выйти сейчас, результат этой тренировки не сохранится.' : 'Выйти из этой тренировки?'}</p>
      <div className="actions">
        <button className="button primary" onClick={() => {
          setConfirmExit(false);
          exitButton.current?.focus();
        }}>Продолжить тренировку</button>
        <button className="button secondary" onClick={leave}>{exitLabel ?? 'Выйти к выбору режима'}</button>
      </div>
    </div>}
    {guided && <ol className="study-steps" aria-label="Этапы тренировки">
      {plan.stages.map((step, index) => <li key={step} aria-current={index === stage && !finished ? 'step' : undefined}
        data-done={index < scores.length}>
        <span className="step-number" aria-hidden="true">{index < scores.length ? '✓' : index + 1}</span>
        <span className="sr-only">{index < scores.length ? 'Пройдено: ' : `Этап ${index + 1}: `}</span>
        {studyModes[step].title}
      </li>)}
    </ol>}
    {reviewing ? <MistakeReview cards={missedCards} close={() => setReviewing(false)} /> : finished ? <>
      <section className="feature study-result" data-saved={status === 'saved'}>
        <h2 ref={focusHeading} tabIndex={-1}>Тренировка завершена</h2>
        {!total ? <p>Все слова пропущены. Результат диктанта не сохранён.</p>
          : activityResult?.summary ? <p className="study-result-score">{activityResult.summary}</p>
          : <div className="study-result-score"><strong>{score} <span>из {total}</span></strong>
            <span>{guided ? `Итоговый этап: ${studyModes[mode].title.toLocaleLowerCase('ru')}` : scoreLabel(mode)}</span>
          </div>}
        {mode === 'spell' && total > 0 && total < cards.length &&
          <p>Пропущено без оценки — {cards.length - total}.</p>}
        {mode === 'daily' && <p>{missedCards.length
          ? `Ошибок — ${missedCards.length} из ${cards.length}.`
          : 'Отлично! Все слова без ошибок'}</p>}
        {status && <p role="status">{status === 'saving' ? 'Сохраняем результат…'
          : status === 'saved' ? savedMessage ?? 'Результат сохранён. Даты повторений обновлены.' : ''}</p>}
        {status === 'saved' && nextReview && <p>Ближайшее повторение этих карточек — <strong>{nextReview}</strong>.</p>}
        {status === 'saved' && partialReview && <p>Карточки без ответа остались в очереди.</p>}
        {(status === 'failed' || status === 'stale') && <p role="alert" className="form-error">{error}</p>}
        <div className="actions">
          {status === 'stale' && <button type="button" className="button secondary" onClick={queue?.reload}>Обновить очередь</button>}
          {status === 'failed' && activityResult && <button className="button secondary" onClick={() => save(score, activityResult.wordAnswers)}>Сохранить ещё раз</button>}
          {(status === 'saved' || status === null) && <>
            {queue && (queue.hasMore || partialReview) && <button type="button" className="button feature-button study-result-next" onClick={queue.reload}>Продолжить повторение</button>}
            {nextHref && <a className="button feature-button study-result-next" href={nextHref}>Следующий урок</a>}
            {restart && <button className="button secondary" onClick={restart}>Пройти снова</button>}
          </>}
          {status === 'saved' && !queue && <a className="button secondary" href="#/progress">Мой прогресс</a>}
          {missedCards.length > 0 && <button type="button" className="button secondary"
            onClick={() => setReviewing(true)}>Повторить ошибки</button>}
          <button className="button study-result-back" disabled={status === 'saving'} onClick={leave}>{exitLabel ?? 'К выбору тренировки'}</button>
        </div>
      </section>
      {status === 'saved' && <StudyRewards before={before} total={total} known={score} />}
      {guided && <section className="surface study-breakdown">
        <h2>Результаты по этапам</h2>
        <ul className="history-list">{plan.stages.map((step, index) => <li key={step}>
          <span>{studyModes[step].title}</span><strong>{scores[index]} из {cards.length}</strong>
        </li>)}</ul>
      </section>}
      {mistakes && mistakes.length > 0 && <section className="surface study-review" aria-labelledby="study-review-heading">
        <h2 id="study-review-heading">Разбор ошибок</h2>
        <ol>{mistakes.map(({ card, response }, index) => <li key={index}>
          <SpokenText text={card.definition} strong />
          <span>Ваш ответ: {response || 'пропущено'}</span>
          <span>Правильный ответ — <SpokenText text={card.term} /></span>
        </li>)}</ol>
      </section>}
    </> : score !== undefined ? <section className="surface study-next" inert={confirmExit}>
      <h2 ref={focusHeading} tabIndex={-1}>Этап пройден</h2>
      <p>{scoreLabel(mode)}: {score} из {cards.length}.</p>
      <button className="button primary" onClick={() => setStage(stage + 1)}>
        Далее: {studyModes[plan.stages[stage + 1]].title.toLocaleLowerCase('ru')}
      </button>
    </section> : <section className="study-stage" aria-labelledby="study-stage-title" inert={confirmExit}
      onClickCapture={() => { started.current = true; }} onInputCapture={() => { started.current = true; }}
      onKeyDownCapture={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') started.current = true; }}>
      <header key={mode}>
        <h2 id="study-stage-title" ref={focusHeading} tabIndex={-1}>{exercise.title}</h2>
        {'instruction' in exercise && <p>{exercise.instruction}</p>}
      </header>
      <StudyActivity key={mode} cards={cards} mode={mode} complete={complete} />
    </section>}
  </div>;
}

function MistakeReview({ cards, close }: { cards: Card[]; close: () => void }) {
  const [score, setScore] = useState<number | null>(null);

  return <section className="study-stage" aria-labelledby="mistake-review-title">
    <header>
      <h2 id="mistake-review-title" key={score === null ? 'exercise' : 'result'} ref={focusHeading} tabIndex={-1}>
        {score === null ? 'Повтор ошибок' : 'Повтор завершён'}
      </h2>
      <p>{score === null ? 'Вспомните термин по определению. Результат тренировки останется прежним.' : `Верно с первой попытки — ${score} из ${cards.length}.`}</p>
    </header>
    {score === null && <CardStudy cards={cards} write complete={({ missedCards }) => setScore(cards.length - missedCards.length)} />}
    <div className="actions study-review">
      <button type="button" className="button secondary" onClick={close}>К результату занятия</button>
    </div>
  </section>;
}

function scoreLabel(mode: StudyMode) {
  if (mode === 'cards') return 'Отмечено «Знаю»';
  if (mode === 'test') return 'Правильных ответов';
  return 'Верно с первой попытки';
}

function StudyActivity({ mode, cards, complete }: { mode: StudyMode; cards: ActivityCard[]; complete: CompleteStudy }) {
  switch (mode) {
    case 'daily': return <DailyRecallStudy cards={cards} complete={complete} />;
    case 'learn': return <LearnStudy cards={cards} complete={complete} />;
    case 'spell': return <SpellStudy cards={cards} complete={complete} />;
    case 'test': return <TestStudy cards={cards} complete={complete} />;
    case 'match': return <MatchStudy cards={cards} complete={complete} />;
    default: return <CardStudy cards={cards} write={mode === 'write'} complete={complete} />;
  }
}

function StudyProgress({ label, count, total }: { label: string; count: number; total: number }) {
  return <div className="study-progress">
    <span>{label}</span>
    <progress aria-label="Прогресс тренировки" value={count} max={total} />
  </div>;
}

function DailyRecallStudy({ cards, complete }: { cards: ActivityCard[]; complete: CompleteStudy }) {
  const [session] = useState(() => {
    const newCards = cards.filter((card) => 'isNew' in card && card.isNew);
    const familiar = cards.filter((card) => !newCards.includes(card));
    const reviews = familiar.map((card) => ({ card, preview: false }));
    return {
      familiarCount: familiar.length,
      newCount: newCards.length,
      steps: [
        ...reviews.slice(0, 1),
        ...newCards.map((card) => ({ card, preview: true })),
        ...reviews.slice(1),
        ...newCards.map((card) => ({ card, preview: false })),
      ],
    };
  });
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Attempt[]>([]);
  const { familiarCount, newCount, steps } = session;
  const { card, preview } = steps[index];

  function advance(nextAnswers: Attempt[]) {
    if (index + 1 < steps.length) {
      setAnswers(nextAnswers);
      setIndex(index + 1);
      return;
    }
    const recalled = nextAnswers.slice(0, familiarCount).filter(({ correct }) => correct).length;
    const familiarSummary = familiarCount ? `Знакомых слов без подсказки — ${recalled} из ${familiarCount}.` : '';
    const newSummary = newCount ? `Новых слов — ${newCount}.` : '';
    const summary = [familiarSummary, newSummary].filter(Boolean).join(' ');
    complete({ ...summarize(nextAnswers), summary });
  }

  return <section className="study">
    <StudyProgress label={`Шаг ${index + 1} из ${steps.length}`} count={index} total={steps.length} />
    {preview ? <>
      <div className="write-prompt">
        <span>Новое слово</span><SpokenText text={card.term} lang="en" strong /><span>{card.definition}</span>
      </div>
      <div className="actions">
        <button type="button" className="button primary" onClick={() => advance(answers)}>Дальше</button>
      </div>
    </> : <WriteCard key={index} card={card} allowCorrection grade={(correct) => advance([...answers, { card, correct }])} />}
  </section>;
}

function CardStudy({ cards, write, complete }: { cards: ActivityCard[]; write: boolean; complete: CompleteStudy }) {
  const [answers, setAnswers] = useState<Attempt[]>([]);
  const [animate, setAnimate] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const index = answers.length;

  function grade(correct: boolean, response?: string) {
    const updated = [...answers, { card: cards[index], correct, response }];
    if (updated.length === cards.length) complete(summarize(updated));
    else setAnswers(updated);
  }

  return <section className={write ? "study" : "study flashcard-study"}>
    <StudyProgress label={`Карточка ${index + 1} из ${cards.length}`} count={index} total={cards.length} />
    {cards[index].review && <p className="review-origin">{cards[index].review.label}</p>}
    {write ? <WriteCard key={index} card={cards[index]} grade={grade} />
      : <>
        <FlipCard key={index} card={cards[index]} grade={grade} animate={animate} />
        <label className="flashcard-motion">
          <input type="checkbox" checked={animate} onChange={(event) => setAnimate(event.target.checked)} />
          Анимация переворота
        </label>
        {cards[index].review && index > 0 && <button type="button" className="text-button finish-review"
          onClick={() => complete(summarize(answers))}>Завершить и сохранить · {index} из {cards.length}</button>}
      </>}
  </section>;
}

function focusCardButton(element: HTMLButtonElement | null) {
  element?.focus({ preventScroll: true });
}

function FlipCard({ card, grade, animate }: {
  card: ActivityCard; grade: (correct: boolean) => void; animate: boolean;
}) {
  const [revealed, setRevealed] = useState(false);
  const [hasRevealed, setHasRevealed] = useState(false);
  const visibleImage = revealed ? card.termImageUrl : card.imageUrl;

  return <>
    <div className="flashcard-shell">
      <button className="flashcard" type="button" ref={focusCardButton}
        data-revealed={revealed} data-animate={animate} aria-keyshortcuts="Space ArrowLeft ArrowRight"
        onKeyDown={(event) => {
          if (!hasRevealed || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            grade(event.key === 'ArrowRight');
          }
        }} onClick={() => {
          setRevealed(!revealed);
          setHasRevealed(true);
        }}>
        <span className="flashcard-body">
          <span className="flashcard-face" aria-hidden={revealed}>
            <span>Определение</span>
            <span className="flashcard-answer">
              <strong>{card.definition}</strong>{card.imageUrl && <CardPicture url={card.imageUrl} />}
            </span>
            <small>Показать ответ <kbd aria-hidden="true">Пробел</kbd></small>
          </span>
          <span className="flashcard-face flashcard-back" aria-hidden={!revealed}>
            <span>Термин</span>
            <span className="flashcard-answer">
              <strong>{card.term}</strong>{card.termImageUrl && <CardPicture url={card.termImageUrl} />}
            </span>
            <small>Вернуться к определению</small>
          </span>
        </span>
      </button>
      <BasketButton term={card.term} definition={card.definition} />
      <SpeechButton key={String(revealed)} text={revealed ? card.term : card.definition} />
    </div>
    {visibleImage && <div className="flashcard-source"><ImageSource url={visibleImage} source={revealed ? card.termImageSource : card.imageSource} /></div>}
    <div className="actions">
      <button className="button secondary" disabled={!hasRevealed} onClick={() => grade(false)}>
        <kbd aria-hidden="true">←</kbd><span>Повторить{card.review && <small>через день</small>}</span>
      </button>
      <button className="button primary" disabled={!hasRevealed} onClick={() => grade(true)}>
        <span>Знаю{card.review && <small>через {card.review.days} {card.review.days === 3 ? 'дня' : 'дней'}</small>}</span>
        <kbd aria-hidden="true">→</kbd>
      </button>
    </div>
  </>;
}

function focusAnswer(input: HTMLInputElement | null) {
  if (input && window.matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
}

function WriteCard({ card, grade, skipUnheard, allowCorrection = false }: {
  card: ActivityCard; grade: (correct: boolean, response: string) => void; skipUnheard?: () => void; allowCorrection?: boolean;
}) {
  const dictation = Boolean(skipUnheard);
  const [answer, setAnswer] = useState('');
  const [correct, setCorrect] = useState<boolean | null>(null);
  const [firstCorrect, setFirstCorrect] = useState<boolean>();

  function evaluate(result: boolean) {
    setCorrect(result);
    setFirstCorrect((first) => first ?? result);
  }

  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (correct !== null) grade(firstCorrect ?? correct, answer.trim());
    else if (answer.trim()) evaluate(isCorrectAnswer(dictation ? { ...card, acceptedTerms: [] } : card, answer));
  }

  return <>
    {dictation ? <div className="speech-prompt">
      <p>Прослушайте английское слово и напишите его.</p>
      <SpeechButton text={card.term} dictation={correct === null ? 'question' : 'answer'} skipUnheard={skipUnheard} />
    </div> : <DefinitionPrompt card={card} />}
    <form className="write-form" onSubmit={check}>
      <label>Введите термин
        <input ref={focusAnswer} value={answer} onChange={(event) => setAnswer(event.target.value)}
          readOnly={correct !== null} autoComplete="off" spellCheck={false} maxLength={500} />
      </label>
      <div role="status">
        {correct === true && <p className="study-success">Верно! {!dictation && <SpeechButton text={card.term} />}</p>}
        {correct === false && <p>Правильный ответ — {dictation ? <strong>{card.term}</strong> : <SpokenText text={card.term} strong />}</p>}
      </div>
      <div className="actions">
        <button className="button primary" disabled={correct === null && !answer.trim()}>
          {correct === null ? 'Проверить' : 'Дальше'}
        </button>
        {correct === null && <button type="button" className="button secondary" onClick={() => evaluate(false)}>Не знаю</button>}
        {allowCorrection && correct === false && <button type="button" className="button secondary" onClick={() => {
          setAnswer('');
          setCorrect(null);
        }}>Исправить ответ</button>}
      </div>
    </form>
  </>;
}

function shuffle<T>(items: T[]) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function DefinitionPrompt({ card }: { card: Card }) {
  return <div className="write-prompt">
    <span>Определение</span><SpokenText text={card.definition} strong />
    {card.imageUrl && <span className="attached-image"><CardPicture url={card.imageUrl} /><ImageSource url={card.imageUrl} source={card.imageSource} /></span>}
  </div>;
}

function answerOptions(cards: Card[], card: ActivityCard) {
  const seen = new Set([card.term, ...(card.acceptedTerms ?? [])].map(normalizeAnswer));
  const wrong = [];
  for (const candidate of shuffle(cards)) {
    const term = normalizeAnswer(candidate.term);
    if (candidate.definition === card.definition || seen.has(term)) continue;
    seen.add(term);
    wrong.push(candidate.term);
    if (wrong.length === 3) break;
  }
  return wrong.length ? shuffle([card.term, ...wrong]) : [];
}

function ChoiceCard({ card, options, grade }: {
  card: Card; options: string[]; grade: (correct: boolean, response: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const correct = selected === card.term;

  return <>
    <DefinitionPrompt card={card} />
    <div className="study-options" role="group" aria-label="Выберите термин">
      {options.map((option) => <div className="answer-row" key={option}>
        <button type="button" disabled={selected !== null}
          data-answer={selected === null ? undefined : option === card.term ? 'correct' : option === selected ? 'incorrect' : undefined}
          onClick={() => setSelected(option)}>{option}</button>
        <SpeechButton text={option} />
      </div>)}
    </div>
    <div className="actions">
      {selected === null ? <button type="button" className="button secondary" onClick={() => setSelected('')}>Не знаю</button>
        : <button type="button" className="button primary" onClick={() => grade(correct, selected)}>Дальше</button>}
    </div>
    <p role="status">{selected !== null && (correct ? 'Верно!' : `Правильный ответ — ${card.term}`)}</p>
  </>;
}

type LearnQuestion = { card: Card; options: string[]; retry: boolean };

function LearnStudy({ cards, complete }: { cards: Card[]; complete: CompleteStudy }) {
  const [queue, setQueue] = useState<LearnQuestion[]>(() => shuffle(cards).map((card) => ({
    card, options: answerOptions(cards, card), retry: false,
  })));
  const [step, setStep] = useState(0);
  const [mastered, setMastered] = useState(0);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const question = queue[0];

  function grade(correct: boolean, response: string) {
    const nextMastered = mastered + Number(correct);
    const first = question.retry ? attempts : [...attempts, { card: question.card, correct, response }];
    if (nextMastered === cards.length) {
      complete(summarize(first));
      return;
    }
    const remaining = queue.slice(1);
    if (!correct) remaining.push({ card: question.card, options: [], retry: true });
    setQueue(remaining);
    setMastered(nextMastered);
    setAttempts(first);
    setStep(step + 1);
  }

  return <section className="study">
    <StudyProgress label={`Освоено карточек: ${mastered} из ${cards.length}`} count={mastered} total={cards.length} />
    <p className="muted">{question.retry ? 'Повторите карточку, в которой ошиблись.' : 'Карточки с ошибками повторятся в этой тренировке.'}</p>
    {question.options.length > 0
      ? <ChoiceCard key={step} card={question.card} options={question.options} grade={grade} />
      : <WriteCard key={step} card={question.card} grade={grade} />}
  </section>;
}

function TestStudy({ cards, complete }: { cards: ActivityCard[]; complete: CompleteStudy }) {
  const [questions] = useState(() => shuffle(cards).map((card, index) => ({
    card, options: index % 2 === 0 ? answerOptions(cards, card) : [],
  })));
  const [answers, setAnswers] = useState<string[]>([]);
  const index = answers.length;
  const question = questions[index];

  function next(response: string) {
    const allAnswers = [...answers, response];
    if (allAnswers.length < questions.length) {
      setAnswers(allAnswers);
      return;
    }
    complete(evaluateTest(questions, allAnswers));
  }

  return <section className="study">
    <StudyProgress label={`Вопрос ${index + 1} из ${questions.length}`} count={index} total={questions.length} />
    <p className="muted">Правильные ответы появятся после последнего вопроса.</p>
    <DefinitionPrompt key={'prompt-' + index} card={question.card} />
    <TestAnswer key={index} options={question.options} last={index + 1 === questions.length} next={next} />
  </section>;
}

function TestAnswer({ options, last, next }: { options: string[]; last: boolean; next: (answer: string) => void }) {
  const [answer, setAnswer] = useState('');
  const choice = options.length > 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (answer.trim()) next(answer);
  }

  return <form className="write-form" onSubmit={submit}>
    {choice ? <fieldset className="test-options"><legend>Выберите термин</legend>
      {options.map((option) => <div className="answer-row" key={option}>
        <label className="test-option">
          <input type="radio" name="test-answer" checked={answer === option} onChange={() => setAnswer(option)} />
          {option}
        </label>
        <SpeechButton text={option} />
      </div>)}
    </fieldset> : <label>Введите термин
      <input ref={focusAnswer} value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off"
        spellCheck={false} maxLength={500} />
    </label>}
    <div className="actions">
      <button className="button primary" disabled={!answer.trim()}>{last ? 'Завершить тест' : 'Дальше'}</button>
      <button type="button" className="button secondary" onClick={() => next('')}>Пропустить вопрос</button>
    </div>
  </form>;
}

function SpellStudy({ cards, complete }: { cards: Card[]; complete: CompleteStudy }) {
  const [attempts, setAttempts] = useState<(Attempt | null)[]>([]);
  const index = attempts.length;

  function advance(attempt: Attempt | null) {
    const updated = [...attempts, attempt];
    if (updated.length === cards.length) complete(summarize(updated));
    else setAttempts(updated);
  }

  return <section className="study">
    <StudyProgress label={`Карточка ${index + 1} из ${cards.length}`} count={index} total={cards.length} />
    <WriteCard key={index} card={cards[index]} skipUnheard={() => advance(null)}
      grade={(correct, response) => advance({ card: cards[index], correct, response })} />
  </section>;
}

function MatchStudy({ cards, complete }: { cards: Card[]; complete: CompleteStudy }) {
  const [order] = useState(() => shuffle(cards));
  const [offset, setOffset] = useState(0);
  const [matched, setMatched] = useState(0);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const batch = order.slice(offset, offset + 6);

  function finishBatch(answers: Attempt[]) {
    const nextOffset = offset + batch.length;
    const updated = [...attempts, ...answers];
    if (nextOffset === cards.length) complete(summarize(updated));
    else {
      setAttempts(updated);
      setOffset(nextOffset);
      setMatched(0);
    }
  }

  return <section className="study">
    <StudyProgress label={`Найдено пар: ${offset + matched} из ${cards.length}`} count={offset + matched} total={cards.length} />
    <MatchBatch key={offset} cards={batch} onProgress={setMatched} finish={finishBatch} />
  </section>;
}

function MatchBatch({ cards, onProgress, finish }: {
  cards: Card[]; onProgress: (matched: number) => void; finish: (answers: Attempt[]) => void;
}) {
  const [definitions] = useState(() => shuffle(cards.map(({ definition }, index) => ({ definition, index }))));
  const [selected, setSelected] = useState<number | null>(null);
  const [matchedTerms, setMatchedTerms] = useState<number[]>([]);
  const [matchedDefinitions, setMatchedDefinitions] = useState<number[]>([]);
  const [missed, setMissed] = useState<number[]>([]);
  const [feedback, setFeedback] = useState('');

  function match(definition: typeof definitions[number]) {
    if (selected === null || matchedDefinitions.includes(definition.index)) return;
    const selectedCard = cards[selected];
    const target = selectedCard.definition === definition.definition ? selected : cards.findIndex((card, index) =>
      !matchedTerms.includes(index) && card.term === selectedCard.term && card.definition === definition.definition);
    if (target === -1) {
      if (!missed.includes(selected)) setMissed([...missed, selected]);
      setFeedback('Эта пара не подходит. Выберите другое определение.');
      return;
    }

    const terms = [...matchedTerms, target];
    setMatchedTerms(terms);
    setMatchedDefinitions([...matchedDefinitions, definition.index]);
    setSelected(null);
    setFeedback('Пара найдена.');
    onProgress(terms.length);
  }

  return <>
    <p className="muted">Выберите термин, затем его определение.</p>
    <div className="match-grid">
      <div className="match-column"><h2>Термины</h2>
        {cards.map((card, index) => <div className="answer-row" key={index}>
          <button type="button" aria-pressed={selected === index}
            disabled={matchedTerms.includes(index)} onClick={() => {
              setSelected(selected === index ? null : index);
              setFeedback('');
            }}>{card.term}</button>
          <SpeechButton text={card.term} />
        </div>)}
      </div>
      <div className="match-column"><h2>Определения</h2>
        {definitions.map((definition) => <div className="answer-row" key={definition.index}>
          <button type="button" disabled={selected === null || matchedDefinitions.includes(definition.index)}
            data-matched={matchedDefinitions.includes(definition.index)}
            onClick={() => match(definition)}>{definition.definition}</button>
          <SpeechButton text={definition.definition} />
        </div>)}
      </div>
    </div>
    <p className="match-feedback" role="status">{feedback}</p>
    {matchedTerms.length === cards.length && <div className="actions">
      <button type="button" className="button primary" onClick={() => finish(cards.map((card, index) => ({ card, correct: !missed.includes(index) })))}>Продолжить</button>
    </div>}
  </>;
}

