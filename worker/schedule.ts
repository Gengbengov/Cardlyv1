import type { TestWordAnswer } from '../src/model';
import { dayMs, deckSource, intervals, nextInterval } from '../src/review';
import type { ReviewAnswer, StudyReceipt } from '../src/review';
import { hashToken } from './context';
import type { RequestContext } from './context';
import { deckAccess } from './deck-access';

export type Answer = { source: string; key: string; correct: boolean };

export function wordAnswers(source: string, answers: TestWordAnswer[]): Answer[] {
  return answers.map(({ term, correct }) => ({ source, key: term, correct }));
}

export function deckAnswers(deckId: string, input: unknown, total: unknown, known: number) {
  if (!Array.isArray(input) || input.length !== total) return null;
  const indices = new Set<number>();
  const answers: Answer[] = [];
  for (const item of input) {
    const index = item?.index;
    if (!Number.isInteger(index) || index < 0 || index >= 100 || indices.has(index) || typeof item.correct !== 'boolean') return null;
    indices.add(index);
    answers.push({ source: deckSource(deckId), key: String(index), correct: item.correct });
  }
  return answers.filter(answer => answer.correct).length === known ? answers : null;
}

// All card updates for a run use one statement. The receipt is new for each
// HTTP request, even when the client retries the same submission id. Only
// the request that inserted the run in this batch may change its schedule.
const nextDelay = `CASE p.stage ${intervals.map((_, stage) => 'WHEN ' + stage + ' THEN ' + nextInterval(stage) * dayMs).join(' ')} END`;

export function schedule(db: D1Database, learner: string, run: string, receipt: string, now: number,
  answers: Answer[], table: 'study_runs' | 'study_activity') {
  return db.prepare(`INSERT INTO learning_path_word_progress AS p
      (learner_id, course_id, term, deck_id, correct, due_at, stage, attempts, successes)
    SELECT ?1, a.source, a.item,
      CASE WHEN a.source LIKE 'deck:%' THEN substr(a.source, 6) END, a.ok,
      ?4 + CASE WHEN a.ok THEN ${intervals[1] * dayMs} ELSE ${intervals[0] * dayMs} END, a.ok, 1, a.ok
    FROM (SELECT json_extract(value, '$.source') AS source, json_extract(value, '$.key') AS item,
      json_extract(value, '$.correct') AS ok FROM json_each(?5)) a
    WHERE EXISTS (SELECT 1 FROM ${table} WHERE learner_id = ?1 AND id = ?2 AND receipt = ?3)
    ON CONFLICT (learner_id, course_id, term) DO UPDATE SET
      attempts = p.attempts + 1, successes = p.successes + excluded.correct, correct = excluded.correct,
      stage = CASE WHEN NOT excluded.correct THEN 0 WHEN p.due_at > ?4 THEN p.stage
        ELSE MIN(p.stage + 1, ${intervals.length - 1}) END,
      due_at = CASE
        WHEN p.due_at > ?4 AND excluded.correct THEN p.due_at
        WHEN p.due_at > ?4 THEN MIN(p.due_at, excluded.due_at)
        WHEN NOT excluded.correct THEN excluded.due_at
        ELSE ?4 + ${nextDelay} END
    RETURNING due_at AS dueAt`)
    .bind(learner, run, receipt, now, JSON.stringify(answers));
}

export function studyReceipt(now: number, updated?: D1Result<unknown>): StudyReceipt {
  if (!updated?.results.length) return { ok: true };
  const dates = updated.results as { dueAt: number }[];
  return { ok: true, now, nextDueAt: Math.min(...dates.map(row => row.dueAt)) };
}

type Activity = { id: string } & (
  | { kind: 'daily'; answers: Answer[] }
  | { kind: 'lesson' | 'practice'; answers: Answer[]; course: string; lesson: string; previous: string | null }
  | { kind: 'oxford'; answers: Answer[]; canonical: Answer[] }
  | { kind: 'review'; answers: ReviewAnswer[] }
);

// The eligibility check belongs to the same transaction as the schedule.
// A stale tab, changed deck or revoked membership rejects the entire review.
function admission(activity: Activity): { sql: string; params: (string | null)[]; legacy?: string } {
  switch (activity.kind) {
    // Start from at most 20 answers. A reordered join can otherwise scan
    // the entire overdue queue once for every submitted card.
    case 'review': return {
      sql: `(SELECT count(*) FROM json_each(?8) a
        CROSS JOIN learning_path_word_progress p ON p.learner_id = ?1
          AND p.course_id = json_extract(a.value, '$.source') AND p.term = json_extract(a.value, '$.key')
        LEFT JOIN decks d ON d.id = p.deck_id
        WHERE p.due_at <= ?5 AND p.due_at = json_extract(a.value, '$.dueAt')
          AND d.cards_revision IS json_extract(a.value, '$.revision')
          AND (p.deck_id IS NULL OR ${deckAccess})) = ?7`,
      params: [JSON.stringify(activity.answers)],
    };
    case 'daily': return activity.answers[0].source !== 'a1' ? { sql: '1', params: [] } : {
      sql: '1', params: [activity.id],
      legacy: `SELECT 1 FROM learning_path_daily_submissions WHERE learner_id = ?1 AND course_id = 'a1' AND id = ?8`,
    };
    case 'practice': return {
      sql: `(?10 IS NULL OR EXISTS (SELECT 1 FROM learning_path_progress
        WHERE learner_id = ?1 AND course_id = ?8 AND lesson_id IN (?9, ?10)))`,
      params: [activity.course, activity.lesson, activity.previous],
    };
    case 'lesson': return {
      sql: `(?11 IS NULL OR EXISTS (SELECT 1 FROM learning_path_progress
        WHERE learner_id = ?1 AND course_id = ?8 AND lesson_id IN (?9, ?11)))`,
      params: [activity.course, activity.lesson, activity.id, activity.previous],
      legacy: `SELECT 1 FROM learning_path_test_submissions
        WHERE learner_id = ?1 AND course_id = ?8 AND lesson_id = ?9 AND id = ?10`,
    };
    case 'oxford': return { sql: '1', params: [] };
  }
}

export async function saveActivity(c: RequestContext, activity: Activity) {
  const db = c.env.DB;
  const learner = c.get('userId');
  const { kind, answers } = activity;
  const scope = kind === 'lesson' || kind === 'practice' ? kind + ':' + activity.course + ':' + activity.lesson
    : kind === 'oxford' ? answers[0].source
    : kind === 'daily' && answers[0].source !== 'a1' ? 'daily:' + answers[0].source : kind;
  const run = scope + ':' + activity.id;
  const receipt = crypto.randomUUID();
  const now = Date.now();
  const known = answers.filter(answer => answer.correct).length;
  const fingerprint = await hashToken(JSON.stringify(answers));
  const { sql, params, legacy } = admission(activity);
  const batch = [
    db.prepare(`INSERT INTO study_activity (learner_id, id, receipt, answer_hash, completed_at, known, total)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ${sql} ${legacy ? 'AND NOT EXISTS (' + legacy + ')' : ''}
      ON CONFLICT DO NOTHING`).bind(learner, run, receipt, fingerprint, now, known, answers.length, ...params),
    // A retry from an older client must keep its original receipt and hash.
    schedule(db, learner, run, receipt, now, kind === 'oxford' ? activity.canonical : answers, 'study_activity'),
  ];
  if (kind === 'lesson') {
    batch.push(db.prepare(`INSERT INTO learning_path_progress (learner_id, course_id, lesson_id, best_score)
      SELECT ?1, ?4, ?5, known FROM study_activity WHERE learner_id = ?1 AND id = ?2 AND receipt = ?3
      ON CONFLICT (learner_id, course_id, lesson_id) DO UPDATE SET
        best_score = MAX(learning_path_progress.best_score, excluded.best_score)`)
      .bind(learner, run, receipt, activity.course, activity.lesson));
  }
  const [result, updated] = await db.batch(batch);
  if (!result.meta.changes) {
    const saved = await db.prepare('SELECT answer_hash FROM study_activity WHERE learner_id = ? AND id = ?')
      .bind(learner, run).first<{ answer_hash: string }>();
    if (saved && saved.answer_hash !== fingerprint) return c.json({ error: 'Эта тренировка уже сохранена с другими ответами.' }, 409);
    if (!saved) {
      // Submissions created before migration 0015 have no time or answer
      // breakdown. A retry must not create a second record for them.
      const old = kind === 'lesson'
        ? await db.prepare('SELECT 1 FROM learning_path_test_submissions WHERE learner_id = ? AND course_id = ? AND lesson_id = ? AND id = ?')
          .bind(learner, activity.course, activity.lesson, activity.id).first()
        : kind === 'daily' && answers[0].source === 'a1' && await db.prepare("SELECT 1 FROM learning_path_daily_submissions WHERE learner_id = ? AND course_id = 'a1' AND id = ?")
          .bind(learner, activity.id).first();
      if (!old) return c.json({ error: kind === 'lesson' || kind === 'practice' ? 'Сначала пройдите предыдущий урок.'
        : 'Очередь изменилась. Откройте повторение заново.' }, 409);
    }
  }
  return c.json(studyReceipt(now, updated));
}

export function readWordAnswers(answers: unknown, terms: Iterable<string>, limit: number) {
  if (!Array.isArray(answers) || answers.length > limit) return null;
  const remainingTerms = new Set(terms);
  const valid: TestWordAnswer[] = [];
  for (const answer of answers) {
    if (typeof answer?.term !== 'string' || typeof answer.correct !== 'boolean' || !remainingTerms.delete(answer.term)) return null;
    valid.push({ term: answer.term, correct: answer.correct });
  }
  return valid;
}
