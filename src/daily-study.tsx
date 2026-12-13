import { useState } from 'react';
import { Notice } from './components';
import { api, useResource } from './data';
import { a1DailyStudyPath } from './learning-path-api';
import type { DailyStudyCard } from './model';
import { StudyRun } from './study';
import type { StudyPlan } from './study';

const plan: StudyPlan = { title: 'Занятие на сегодня', stages: ['daily'] };

export default function DailyStudy() {
  const { result, reload } = useResource<{ cards: DailyStudyCard[] }>(a1DailyStudyPath);
  const [id] = useState(() => crypto.randomUUID());

  if (result && 'value' in result && result.value.cards.length) {
    return <StudyRun title="Английский A1" activityCards={result.value.cards} plan={plan}
      saveResult={(_known, _total, answers) => api(a1DailyStudyPath, 'POST', { id, answers })}
      exit={() => { location.hash = '#/'; }} exitLabel="В библиотеку"
      savedMessage="Даты следующего повторения сохранены." />;
  }

  return <>
    <a className="back" href="#/">← В библиотеку</a>
    <header className="page-heading"><h1>{plan.title}</h1></header>
    {result && 'value' in result
      ? <p className="study-success" role="status">На сегодня все слова повторены.</p>
      : <Notice result={result} reload={reload} />}
  </>;
}
