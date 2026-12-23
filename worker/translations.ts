import { Hono } from 'hono';
import { hashToken, isUuid, readJson } from './context';
import type { Env, RequestContext } from './context';
import { matchesTranslation, roundCount, topics, translationRound } from '../src/translations';
import type { Prompt } from '../src/translations';
import { maxSentenceLength, partSize, sentenceLevel } from '../src/word-practice';
import { practiceForWord } from './word-sentences';

export const translationRoutes = new Hono<Env>();

translationRoutes.get('/translations', async c => {
  const { results } = await c.env.DB.prepare(`SELECT lesson_id AS series, best_score AS score
    FROM learning_path_progress WHERE learner_id = ? AND course_id = 'translations'`)
    .bind(c.get('userId')).all();
  return c.json({ progress: results });
});

translationRoutes.post('/translations/:topic/:round', async c => {
  const topic = topics.find(item => item.id === c.req.param('topic'));
  const raw = c.req.param('round');
  const round = Number(raw);
  if (!topic || !/^[1-9]\d?$/.test(raw) || round > roundCount) {
    return c.json({ error: 'Серия не найдена.' }, 404);
  }
  return grade(c, translationRound(topic, round), 'translations', topic.id + '/' + round, 180);
});

// The original A1–A2 series and course lessons keep their IDs and scores.
// A new score is keyed by level, part and headword, never by list position.
const courseKey = (level: string, part: number) => 'sentences:' + level + ':' + part;
const missing = { error: 'Для этого слова нет серии на выбранном уровне.' };

translationRoutes.get('/word-translations/:level/progress', async c => {
  const level = c.req.param('level');
  if (!sentenceLevel(level)) return c.json(missing, 404);
  const { results } = await c.env.DB.prepare(`SELECT lesson_id AS term, COUNT(*) AS parts, SUM(best_score) AS score
    FROM learning_path_progress WHERE learner_id = ? AND course_id IN (?, ?) GROUP BY lesson_id`)
    .bind(c.get('userId'), courseKey(level, 1), courseKey(level, 2)).all();
  return c.json({ progress: results });
});

translationRoutes.get('/word-translations/:level', async c => {
  const word = practiceForWord(c.req.param('level'), c.req.query('term') ?? '');
  if (!word) return c.json(missing, 404);
  const first = courseKey(word.level, 1);
  const { results } = await c.env.DB.prepare(`SELECT course_id, best_score FROM learning_path_progress
    WHERE learner_id = ? AND lesson_id = ? AND course_id IN (?, ?)`)
    .bind(c.get('userId'), word.term, first, courseKey(word.level, 2)).all<{ course_id: string; best_score: number }>();
  const scores: (number | null)[] = [null, null];
  for (const row of results) scores[row.course_id === first ? 0 : 1] = row.best_score;
  return c.json({ ...word, scores });
});

translationRoutes.post('/word-translations/:level/:part', async c => {
  const part = c.req.param('part');
  if (part !== '1' && part !== '2') return c.json(missing, 404);
  const word = practiceForWord(c.req.param('level'), c.req.query('term') ?? '');
  if (!word) return c.json(missing, 404);
  const end = Number(part) * partSize;
  return grade(c, word.prompts.slice(end - partSize, end), courseKey(word.level, Number(part)), word.term, maxSentenceLength);
});

async function grade(c: RequestContext, prompts: Prompt[], course: string, series: string, limit: number) {
  const body = await readJson(c) as { id?: unknown; answers?: unknown } | null;
  const answers = body?.answers;
  if (!isUuid(body?.id) || !Array.isArray(answers) || answers.length !== prompts.length ||
    answers.some(answer => answer !== null && (typeof answer !== 'string' || answer.length > limit))) {
    return c.json({ error: 'Проверьте ответы серии.' }, 400);
  }
  const grades = prompts.map((prompt, i) => answers[i] !== null && matchesTranslation(prompt, answers[i]));
  const known = grades.filter(Boolean).length;
  const learner = c.get('userId');
  // Preserve previous receipt IDs and hashes for retries from older clients.
  const legacy = course === 'translations';
  const run = (legacy ? 'translations:' : 'word-translations:') + body.id;
  const fingerprint = await hashToken(JSON.stringify(legacy ? [series, grades] : [course, series, grades]));
  const db = c.env.DB;
  // A completed series contributes once to XP, calendar and daily goal.
  // Do not store the text of an answer or change the review schedule.
  const [insert] = await db.batch([
    db.prepare(`INSERT INTO study_activity (learner_id, id, receipt, answer_hash, completed_at, known, total)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
      .bind(learner, run, crypto.randomUUID(), fingerprint, Date.now(), known, prompts.length),
    db.prepare(`INSERT INTO learning_path_progress (learner_id, course_id, lesson_id, best_score)
      SELECT learner_id, ?, ?, known FROM study_activity
      WHERE learner_id = ? AND id = ? AND answer_hash = ?
      ON CONFLICT (learner_id, course_id, lesson_id) DO UPDATE SET best_score = MAX(best_score, excluded.best_score)`)
      .bind(course, series, learner, run, fingerprint),
  ]);
  if (!insert.meta.changes) {
    const prior = await db.prepare('SELECT answer_hash AS fingerprint FROM study_activity WHERE learner_id = ? AND id = ?')
      .bind(learner, run).first<{ fingerprint: string }>();
    if (prior?.fingerprint !== fingerprint) return c.json({ error: 'У этой тренировки уже есть другой результат.' }, 409);
  }
  return c.json({ known, total: prompts.length });
}
