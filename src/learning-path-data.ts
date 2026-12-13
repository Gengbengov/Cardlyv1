import a1 from './learning-path-a1.json';
import a2 from './learning-path-a2.json';
import b1 from './learning-path-b1.json';
import b2 from './learning-path-b2.json';
import c1 from './learning-path-c1.json';
import c2 from './learning-path-c2.json';

type CurriculumUnit = {
  id: string;
  title: string;
  lessons: { id: string; title: string; words: string[][] }[];
};

function buildCourse(id: string, units: CurriculumUnit[]) {
  let lessonNumber = 0;
  const numberedUnits = units.map(({ lessons, ...unit }) => ({
    ...unit,
    lessons: lessons.map((lesson) => ({
      ...lesson,
      number: ++lessonNumber,
      words: lesson.words.map(([term, definition]) => [term.replace(/ \((?:v|n|adj)\)$/, ''), definition] as const),
    })),
  }));
  const lessons = numberedUnits.flatMap((unit) => unit.lessons);
  const wordCount = lessons.reduce((total, lesson) => total + lesson.words.length, 0);
  return { id, units: numberedUnits, lessons, wordCount };
}

export const a1Course = buildCourse('a1', a1);
export const courses = [
  a1Course,
  buildCourse('a2', a2),
  buildCourse('b1', b1),
  buildCourse('b2', b2),
  buildCourse('c1', c1),
  buildCourse('c2', c2),
];
export type Course = ReturnType<typeof buildCourse>;
export type Lesson = Course['lessons'][number];
export type LessonProgress = { lessonId: string; bestScore: number };
