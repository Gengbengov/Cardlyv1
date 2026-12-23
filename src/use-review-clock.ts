import { useEffect } from 'react';
import { midnight } from './progress-data';

// Refresh summaries at the next actual deadline, and on return from
// another tab. Never replace a learner's active set of review cards.
export function useReviewClock(now: number | undefined, next: number | null | undefined, refresh: () => void) {
  useEffect(() => {
    if (now === undefined) return;
    const update = () => { if (!document.hidden) refresh(); };
    const deadline = Math.min(next ?? Infinity, midnight(now, 1));
    const timer = window.setTimeout(update, Math.max(500, deadline - now + 100));
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [now, next, refresh]);
}
