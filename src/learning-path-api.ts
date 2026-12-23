export const learningPathApi = '/learning-path';
export const courseLevels = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'] as const;
export type CourseLevel = typeof courseLevels[number];

export function isCourseLevel(value: unknown): value is CourseLevel {
  return courseLevels.some(level => value === level);
}

export function freeOrder(level: string) {
  return level === 'a1' || level === 'a2' || level === 'b1';
}

// Access and completion are independent. Opening an earlier level for
// revision must never change a learner's scores or their review queue.
export function prerequisite(level: string, lessons: { id: string }[], index: number) {
  return freeOrder(level) ? null : lessons[index - 1]?.id ?? null;
}

export function dailyStudyPath(level: string) {
  return `${learningPathApi}/${level}/daily`;
}
