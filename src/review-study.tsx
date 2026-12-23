import { useState } from 'react';
import { Notice } from './components';
import { api, useResource } from './data';
import { sourceLabel } from './progress-data';
import { nextInterval } from './review';
import type { ReviewAnswer, ReviewPage } from './review';
import type { TestWordAnswer } from './model';
import { StudyRun } from './study';

export default function ReviewStudy({ source }: { source?: string }) {
  const path = source ? '/reviews?source=' + encodeURIComponent(source) : '/reviews';
  const { result, reload } = useResource<ReviewPage>(path);
  const [id, setId] = useState(() => crypto.randomUUID());
  function nextBatch() {
    setId(crypto.randomUUID());
    reload();
  }

  if (!result || 'error' in result) return <><a className="back" href="#/progress">← Мой прогресс</a>
    <Notice result={result} reload={reload} /></>;

  return <ReviewBatch key={id} page={result.value} id={id} nextBatch={nextBatch} source={source} />;
}

export function reviewAnswers({ cards }: ReviewPage, answers: TestWordAnswer[]): ReviewAnswer[] {
  return answers.map(({ index, correct }) => {
    if (index === undefined || !cards[index]) throw new Error('Не удалось найти карточку. Откройте повторение заново.');
    const { source, key, revision, dueAt } = cards[index];
    return { source, key, revision, dueAt, correct };
  });
}

export function ReviewBatch({ page, id, source, nextBatch }: {
  page: ReviewPage; id: string; source?: string; nextBatch: () => void;
}) {
  const { cards, hasMore } = page;
  if (!cards.length) return <>
    <header className="page-heading"><h1>Повторение</h1></header>
    <section className="surface">
      <h2>{source ? 'В этом разделе пока нечего повторять' : 'Все карточки на сейчас повторены'}</h2>
      <p className="muted">Посмотрите дату следующего повторения или начните новый урок.</p>
      <div className="actions">
        <a className="button primary" href="#/progress">Мой прогресс</a>
        <a className="button secondary" href="#/learning-path">К урокам</a>
      </div>
    </section>
  </>;

  return <StudyRun title={source ? cards[0].title : 'По расписанию'}
    plan={{ title: 'Интервальное повторение', stages: ['cards'] }}
    activityCards={cards.map(({ card, source, title, stage }, index) => ({
      ...card, index, review: { label: sourceLabel(source) + ' · ' + title, days: nextInterval(stage) },
    }))}
    saveResult={(_known, _total, answers) => api('/reviews', 'POST', { id, answers: reviewAnswers(page, answers) })}
    savedMessage={hasMore ? 'Расписание обновлено. Можно продолжить повторение.' : 'Следующие повторения запланированы.'}
    queue={{ hasMore, reload: nextBatch }}
    exit={() => { location.hash = '#/progress'; }} exitLabel="К прогрессу" />;
}
