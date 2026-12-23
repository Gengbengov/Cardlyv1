import { useState } from 'react';
import { cardCount, Icon, normalizeQuery, Notice, SearchBox } from './components';
import {
  courseHref, lessonCards, lessonHref, lessonsHref, loadCourse, StudyModes, VocabularySearch, WordList,
} from './course-vocabulary';
import { CourseTopics, levelWordCount } from './course-topics';
import type { Course, PracticeMode } from './course-vocabulary';
import { api, useResource } from './data';
import { courseLevels, freeOrder, learningPathApi, prerequisite } from './learning-path-api';
import type { CourseLevel } from './learning-path-api';
import { sentenceLevel } from './word-practice';
import type { Lesson, LessonProgress } from './learning-path-data';
import { PathSchedule } from './path-schedule';
import { plural } from './plural';
import { StudyRun } from './study';
import './learning-path.css';

const numberFormat = new Intl.NumberFormat('ru');

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus();
}

export default function LearningPath({ courseId: level, sectionId, topicId }: {
  courseId: CourseLevel; sectionId?: string; topicId?: string;
}) {
  const showTopics = !sectionId || sectionId === 'oxford' || Boolean(topicId);
  const lessonId = showTopics || sectionId === 'lessons' ? undefined : sectionId;
  const content = useResource(level, loadCourse);
  const scores = useResource<{ progress: LessonProgress[] }>(showTopics ? null : learningPathApi + '/' + level);
  const back = <a className="back" href={lessonsHref(level)}>← К урокам {level.toUpperCase()}</a>;
  const heading = lessonId ? back : <>
    <header className="page-heading">
      <h1 lang="en" tabIndex={-1} ref={focusHeading}>Learning Path</h1>
      <a className="button secondary" href={'#/learning-path/translate' + (sentenceLevel(level) ? '/' + level : '')}>
        <Icon name="edit" />Перевод предложений
      </a>
    </header>
    <nav className="path-levels actions" aria-label="Уровень английского">
      {courseLevels.map(id => <a key={id} className="button secondary" href={showTopics ? courseHref(id) : lessonsHref(id)}
        aria-current={level === id ? 'page' : undefined}>{id.toUpperCase()}</a>)}
    </nav>
    <nav className="path-sections" aria-label="Разделы уровня">
      <a href={courseHref(level)} aria-current={showTopics ? 'page' : undefined}>
        {level === 'c2' ? 'Темы' : 'Темы Oxford'}
      </a>
      <a href={lessonsHref(level)} aria-current={!showTopics ? 'page' : undefined}>Уроки Cardly</a>
    </nav>
  </>;
  if (!content.result || 'error' in content.result) return <>{heading}<Notice result={content.result} reload={content.reload} /></>;
  const course = content.result.value;
  if (showTopics) return <>{heading}<CourseTopics course={course} topicId={topicId} /></>;
  if (!scores.result || 'error' in scores.result) return <>{heading}<Notice result={scores.result} reload={scores.reload} /></>;
  const best = new Map(scores.result.value.progress.map(({ lessonId, bestScore }) => [lessonId, bestScore]));
  const next = course.lessons.find(({ id }) => !best.has(id));
  function available(lesson: Lesson) {
    const previous = prerequisite(level, course.lessons, lesson.number - 1);
    return !previous || best.has(previous) || best.has(lesson.id);
  }

  if (lessonId) {
    const lesson = course.lessons.find(({ id }) => id === lessonId);
    if (!lesson) return <>{back}<section className="surface path-message"><h2>Урок не найден</h2></section></>;
    if (!available(lesson) && next) return <>{back}<section className="surface path-message">
      <h2>Сначала пройдите предыдущие уроки</h2>
      <p>Сейчас доступен урок {next.number} «{next.title}».</p>
      <a className="button primary" href={lessonHref(level, next)}>Начать урок {next.number}</a>
    </section></>;
    const following = course.lessons.slice(lesson.number).find(item => !best.has(item.id));
    return <LessonPage course={course} lesson={lesson} score={best.get(lesson.id)} following={following} />;
  }
  return <>{heading}<CourseOverview course={course} next={next} best={best} available={available} /></>;
}

function CourseOverview({ course, next, best, available }: {
  course: Course; next?: Lesson; best: Map<string, number>; available: (lesson: Lesson) => boolean;
}) {
  const [query, setQuery] = useState('');
  const { lessons, units, wordCount, id } = course;
  const completed = lessons.filter(lesson => best.has(lesson.id));
  const completedWords = completed.reduce((total, lesson) => total + lesson.words.length, 0);
  const openLesson = next ?? lessons.at(-1);
  const search = normalizeQuery(query);
  const jump = search.match(/^(?:урок\s*|№\s*)?(\d{1,3})$/u);
  const selected = jump && lessons[Number(jump[1]) - 1];

  return <>
    <section className="feature path-hero" aria-labelledby="course-heading">
      <div className="path-hero-intro">
        <h2 id="course-heading">Английский {id.toUpperCase()}</h2>
        <p>{levelWordCount(wordCount)}</p>
        {next ? <>
          <p className="path-next-topic">Урок {next.number}. {next.title}</p>
          <div className="path-start">
            <a className="button feature-button" href={lessonHref(id, next)}>
              <Icon name="play" /> {completed.length ? 'Продолжить курс' : 'Начать первый урок'}
            </a>
            {freeOrder(id) && <a className="path-skip" href={lessonsHref('b2')}>Перейти к B2 <Icon name="right" /></a>}
          </div>
        </> : <p className="path-next-topic">Уровень пройден. Можно повторить любой урок.</p>}
      </div>
      <div className="path-progress">
        <label htmlFor="course-progress">Прогресс уровня</label>
        <strong>{completed.length} из {lessons.length} {plural(lessons.length, 'урока', 'уроков', 'уроков')}</strong>
        <progress id="course-progress" value={completed.length} max={lessons.length} />
        <p>Карточек в пройденных уроках — {numberFormat.format(completedWords)}</p>
      </div>
    </section>

    <PathSchedule source={id} size={wordCount} />
    <section className="path-curriculum" aria-labelledby="curriculum-heading">
      <div className="path-curriculum-heading">
        <div>
          <h2 id="curriculum-heading">Уроки</h2>
          <p>{freeOrder(id) ? 'В A1, A2 и B1 можно выбрать любой урок.' : 'Пройдите тест, чтобы открыть следующий урок.'}</p>
        </div>
        <SearchBox label="Слово, перевод или № урока" value={query} onChange={setQuery} />
      </div>
      {jump ? selected ? <ol className="path-lessons path-unit">
        <LessonRow lesson={selected} href={lessonHref(id, selected)} available={available(selected)}
          current={next === selected} score={best.get(selected.id)} />
      </ol> : <p role="status">Укажите номер урока от 1 до {lessons.length}.</p>
        : search ? <VocabularySearch course={course} query={query} /> : units.map(unit => {
        const done = unit.lessons.filter(lesson => best.has(lesson.id)).length;
        return <details className="path-unit" key={unit.id} open={unit.lessons.some(lesson => lesson === openLesson)}>
          <summary>
            <span className="path-unit-title">{unit.title}</span>
            <span className="path-unit-count">{done} из {unit.lessons.length}</span>
          </summary>
          <ol className="path-lessons" start={unit.lessons[0].number}>
            {unit.lessons.map(lesson => <LessonRow key={lesson.id} lesson={lesson} href={lessonHref(id, lesson)}
              available={available(lesson)} current={next === lesson} score={best.get(lesson.id)} />)}
          </ol>
        </details>;
      })}
    </section>
  </>;
}

function LessonRow({ lesson, href, current, available, score }: {
  lesson: Lesson; href: string; current: boolean; available: boolean; score?: number;
}) {
  const state = score !== undefined ? 'done' : current ? 'current' : available ? 'available' : 'locked';
  const row = <>
    <span className="path-lesson-number" aria-hidden="true">{lesson.number}</span>
    <span className="path-lesson-name">
      <span className="sr-only">Урок {lesson.number}. </span>{lesson.title}
      <small lang="en">{lesson.words.slice(0, 3).map(([term]) => term).join(' · ')}</small>
    </span>
    <span className="path-lesson-status">
      {state === 'done' ? <><span className="sr-only">Лучший результат теста </span>{score} из {lesson.words.length}</>
        : state === 'locked' ? 'Закрыт' : state === 'current' ? 'Начать' : cardCount(lesson.words.length)}
    </span>
  </>;
  return <li data-state={state}>
    {state === 'locked' ? <div className="path-lesson">{row}</div>
      : <a className="path-lesson" href={href} aria-current={current ? 'step' : undefined}>{row}</a>}
  </li>;
}

function LessonPage({ course, lesson, score, following }: {
  course: Course; lesson: Lesson; score?: number; following?: Lesson;
}) {
  const [run, setRun] = useState<{ id: string; mode: PracticeMode | 'lesson' } | null>(null);
  const start = (mode: PracticeMode | 'lesson') => setRun({ mode, id: crypto.randomUUID() });
  const cards = lessonCards(course, lesson);
  const back = lessonsHref(course.id);
  const title = course.id.toUpperCase() + ' · Урок ' + lesson.number + ' из ' + course.lessons.length;
  if (run) {
    const path = learningPathApi + '/' + course.id + '/' + lesson.id;
    const graded = run.mode === 'lesson' || run.mode === 'test';
    return <StudyRun key={run.id} title={title} activityCards={cards}
      plan={{ title: lesson.title, stages: run.mode === 'lesson' ? ['cards', 'test'] : [run.mode] }}
      saveResult={(known, total, answers) => graded
        ? api(path, 'PUT', { known, total, test: { id: run.id, answers } })
        : api(path + '/practice', 'POST', { id: run.id, answers })}
      restart={() => start(run.mode)} exit={() => { if (graded) location.hash = back; else setRun(null); }}
      exitLabel={graded ? 'К урокам' : 'К уроку'}
      savedMessage={graded ? 'Результат урока и даты повторений сохранены.' : 'Даты повторения слов сохранены.'}
      nextHref={graded && following ? lessonHref(course.id, following) : undefined} />;
  }
  return <div className="course-words">
    <a className="back" href={back}>← К урокам {course.id.toUpperCase()}</a>
    <header className="lesson-intro">
      <div>
        <p className="muted">{title} · {cardCount(cards.length)}</p>
        <h1 ref={focusHeading} tabIndex={-1}>{lesson.title}</h1>
        {score !== undefined && <p>Лучший результат теста — {score} из {cards.length}</p>}
      </div>
      <button className="button primary" type="button" onClick={() => start('lesson')}><Icon name="play" />Карточки и тест</button>
    </header>
    <section className="surface lesson-training">
      <h2>Тренировка</h2>
      <p className="muted">Знаете слова? Можно сразу пройти тест и получить результат за урок.</p>
      <StudyModes start={start} />
    </section>
    <WordList cards={cards} />
  </div>;
}
