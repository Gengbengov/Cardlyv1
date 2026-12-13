import { useState } from 'react';
import { Notice } from './components';
import { api, useResource } from './data';
import { learningPathApi } from './learning-path-api';
import { a1Course, courses } from './learning-path-data';
import type { Course, Lesson, LessonProgress } from './learning-path-data';
import { isOxfordLevel, OxfordVocabulary } from './oxford-vocabulary';
import { StudyRun } from './study';
import './learning-path.css';

const pathHref = '#/learning-path';
const numberFormat = new Intl.NumberFormat('ru');

function courseHref(course: Course) {
  return course === a1Course ? pathHref : `${pathHref}/${course.id}`;
}

function lessonHref(course: Course, lessonId: string) {
  return `${courseHref(course)}/${lessonId}`;
}

function lessonsHref(course: Course) {
  return isOxfordLevel(course.id) ? `${courseHref(course)}/lessons` : courseHref(course);
}

function PathHeading() {
  return <header className="page-heading"><h1 lang="en" tabIndex={-1} ref={focusHeading}>Learning Path</h1></header>;
}

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus();
}

export default function LearningPath({ courseId, sectionId, topicId }: { courseId?: string; sectionId?: string; topicId?: string }) {
  const course = courses.find(({ id }) => id === courseId) ?? a1Course;
  const hasOxford = isOxfordLevel(course.id);
  const showOxford = hasOxford && (!sectionId || sectionId === 'oxford');
  const lessonId = sectionId === 'lessons' ? undefined : sectionId;
  const lesson = course.lessons.find(({ id }) => id === lessonId);
  const { result, reload } = useResource<{ progress: LessonProgress[] }>(
    !showOxford && (!lessonId || lesson) ? `${learningPathApi}/${course.id}` : null,
  );
  const progress = result && 'value' in result ? result.value.progress : [];
  const bestScores = new Map(progress.map(({ lessonId, bestScore }) => [lessonId, bestScore]));
  const next = course.lessons.find(({ id }) => !bestScores.has(id));

  if (lesson && result && 'value' in result && (bestScores.has(lesson.id) || lesson.id === next?.id)) {
    return <LessonStudy course={course} lesson={lesson} />;
  }

  return <>
    <PathHeading />
    <nav className="path-levels actions" aria-label="Уровень английского">
      {courses.map((level) => <a key={level.id} className="button secondary" href={showOxford ? courseHref(level) : lessonsHref(level)}
        aria-current={level === course ? 'page' : undefined}>{level.id.toUpperCase()}</a>)}
    </nav>
    {hasOxford && <nav className="path-sections" aria-label="Разделы уровня">
      <a href={courseHref(course)} aria-current={showOxford ? 'page' : undefined}>Темы Oxford</a>
      <a href={lessonsHref(course)} aria-current={!showOxford ? 'page' : undefined}>Уроки Cardly</a>
    </nav>}
    {showOxford ? <OxfordVocabulary level={course.id} topicId={topicId} topicsHref={courseHref(course)} />
      : lessonId && !lesson ? <section className="surface path-message">
      <h2>Урок не найден</h2>
      <a className="button secondary" href={lessonsHref(course)}>К урокам</a>
    </section> : !result || 'error' in result ? <Notice result={result} reload={reload} />
      : lesson && next ? <section className="surface path-message">
        <h2>Сначала пройдите предыдущие уроки</h2>
        <p>Сейчас доступен урок {next.number} «{next.title}».</p>
        <div className="actions">
          <a className="button primary" href={lessonHref(course, next.id)}>Начать урок {next.number}</a>
          <a className="button secondary" href={lessonsHref(course)}>К урокам</a>
        </div>
      </section> : <CourseOverview course={course} next={next} bestScores={bestScores} />}
  </>;
}

function CourseOverview({ course, next, bestScores }: { course: Course; next?: Lesson; bestScores: Map<string, number> }) {
  const { lessons, units, wordCount } = course;
  const completed = lessons.filter(({ id }) => bestScores.has(id));
  const completedWords = completed.reduce((total, lesson) => total + lesson.words.length, 0);
  const openUnit = next ?? lessons.at(-1);

  return <>
    <section className="feature path-hero" aria-labelledby="course-heading">
      <div className="path-hero-intro">
        <h2 id="course-heading">Английский {course.id.toUpperCase()}</h2>
        <p>{numberFormat.format(wordCount)} слов и выражений с переводом в {lessons.length} уроках.</p>
        {next ? <>
          <p className="path-next-topic">Урок {next.number}. {next.title}</p>
          <a className="button feature-button" href={lessonHref(course, next.id)}>
            {completed.length ? 'Продолжить курс' : 'Начать первый урок'}
          </a>
        </> : <p className="path-next-topic">Курс пройден. Можно повторить любой урок.</p>}
      </div>
      <div className="path-progress">
        <label htmlFor="course-progress">Прогресс курса</label>
        <strong>{completed.length} из {lessons.length} уроков</strong>
        <progress id="course-progress" value={completed.length} max={lessons.length} />
        <p>{numberFormat.format(completedWords)} из {numberFormat.format(wordCount)} слов и выражений пройдено</p>
      </div>
    </section>

    <section className="path-curriculum" aria-labelledby="curriculum-heading">
      <div className="path-curriculum-heading">
        <h2 id="curriculum-heading">Уроки</h2>
        <p>Пройдите карточки и тест, чтобы открыть следующий урок.</p>
      </div>
      {units.map((unit) => {
        const done = unit.lessons.filter(({ id }) => bestScores.has(id)).length;
        return <details className="path-unit" key={unit.id} open={unit.lessons.some(({ id }) => id === openUnit?.id)}>
          <summary>
            <span className="path-unit-title">{unit.title}</span>
            <span className="path-unit-count">{done} из {unit.lessons.length}</span>
          </summary>
          <ol className="path-lessons" start={unit.lessons[0].number}>
            {unit.lessons.map((lesson) => <LessonRow key={lesson.id} lesson={lesson} href={lessonHref(course, lesson.id)}
              current={next?.id === lesson.id} score={bestScores.get(lesson.id)} />)}
          </ol>
        </details>;
      })}
    </section>
  </>;
}

function LessonRow({ lesson, href, current, score }: { lesson: Lesson; href: string; current: boolean; score?: number }) {
  const state = score !== undefined ? 'done' : current ? 'current' : 'locked';
  const row = <>
    <span className="path-lesson-number" aria-hidden="true">{lesson.number}</span>
    <span className="path-lesson-name"><span className="sr-only">Урок {lesson.number}. </span>{lesson.title}</span>
    <span className="path-lesson-status">
      {state === 'done' ? <><span className="sr-only">Лучший результат теста </span>{score} из {lesson.words.length}</>
        : state === 'current' ? 'Доступен' : 'Закрыт'}
    </span>
  </>;
  return <li data-state={state}>
    {state === 'locked' ? <div className="path-lesson">{row}</div>
      : <a className="path-lesson" href={href} aria-current={current ? 'step' : undefined}>{row}</a>}
  </li>;
}

function LessonStudy({ course, lesson }: { course: Course; lesson: Lesson }) {
  const [run, setRun] = useState(() => crypto.randomUUID());
  const [cards] = useState(() => lesson.words.map(([term, definition]) => ({ term, definition })));
  const following = course.lessons[lesson.number];
  const back = lessonsHref(course);

  return <>
    <a className="back" href={back}>← К урокам</a>
    <StudyRun key={run} title={`${course.id.toUpperCase()} · Урок ${lesson.number} из ${course.lessons.length}`} activityCards={cards}
      plan={{ title: lesson.title, stages: ['cards', 'test'] }}
      saveResult={(known, total, answers) => api(`${learningPathApi}/${course.id}/${lesson.id}`, 'PUT', {
        known, total, test: { id: run, answers },
      })}
      restart={() => setRun(crypto.randomUUID())} exit={() => { location.hash = back; }}
      exitLabel="К урокам" savedMessage="Прогресс курса сохранён."
      nextHref={following ? lessonHref(course, following.id) : undefined} />
  </>;
}
