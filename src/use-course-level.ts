import { useEffect, useState } from 'react';
import { isCourseLevel } from './learning-path-api';
import type { CourseLevel } from './learning-path-api';

// Keep the last level local to the signed-in learner on this device.
// Navigation still works in browsers which block storage.
export function useCourseLevel(scope: string | null, selected?: string) {
  const key = scope && 'cardly:course-level:' + scope;
  const [last, setLast] = useState<CourseLevel>(() => {
    try {
      const stored = key && localStorage.getItem(key);
      if (isCourseLevel(stored)) return stored;
    } catch { /* Storage is optional. */ }
    return 'a1';
  });
  useEffect(() => {
    if (!isCourseLevel(selected)) return;
    setLast(selected);
    try {
      if (key) localStorage.setItem(key, selected);
    } catch { /* Retain the selection in memory. */ }
  }, [key, selected]);
  return isCourseLevel(selected) ? selected : last;
}
