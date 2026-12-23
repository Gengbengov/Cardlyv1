import { useState } from 'react';
import { Notice } from './components';
import { api, useResource } from './data';
import { dailyStudyPath } from './learning-path-api';
import type { DailyStudyCard } from './model';
import { StudyRun } from './study';
import type { StudyPlan } from './study';

const plan: StudyPlan = { title: 'Занятие на сегодня', stages: ['daily'] };

export default function DailyStudy({ level }: { level: string }) {
  const path = dailyStudyPath(level);
  const { result, reload } = useResource<{ cards: DailyStudyCard[] }>(path);
  const [id] = useState(() => crypto.randomUUID());

  if (result && 'value' in result && result.value.cards.length) {
    return <StudyRun title={'Английский ' + level.toUpperCase()} activityCards={result.value.cards} plan={plan}
      saveResult={(_known, _total, answers) => api(path, 'POST', { id, answers })}
      exit={() => { location.hash = '#/'; }} exitLabel="В библиотеку"
      savedMessage="Результат занятия сохранён." />;
  }

  return <>
    <a className="back" href="#/">← В библиотеку</a>
    <header className="page-heading"><h1>{plan.title}</h1></header>
    {result && 'value' in result
      ? <p className="study-success" role="status">Сейчас в {level.toUpperCase()} нет новых слов или карточек для повторения.</p>
      : <Notice result={result} reload={reload} />}
  </>;
}
