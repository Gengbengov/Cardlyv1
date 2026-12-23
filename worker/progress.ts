import { Hono } from 'hono';
import type { ActivityBucket, Vocabulary, VocabularySummary, VocabularyWord } from '../src/activity';
import { englishWord, singleWordKey } from '../src/english-words';
import { a1Course, courseEntry, courses, topicProgress } from '../src/learning-path-data';
import { displayOxfordTerm } from '../src/oxford-data';
import { dayMs, masteredStage, reviewLimit } from '../src/review';
import type { CardFilter, Progress, ReviewAnswer, ScheduledCard, SourceProgress } from '../src/review';
import { isUuid, readJson } from './context';
import type { Env, RequestContext } from './context';
import { deckAccess } from './deck-access';
import { courseTopic, oxfordTopic, studySource } from './review-data';
import { readWordAnswers, saveActivity, wordAnswers } from './schedule';

export const progressRoutes = new Hono<Env>();

// Access to group decks is checked on every read and again when submitting.
// Joining by deck id keeps course words independent of the learner's library.
const progressFrom = `FROM learning_path_word_progress p LEFT JOIN decks d ON d.id = p.deck_id
  WHERE p.learner_id = ?1 AND (p.deck_id IS NULL OR ${deckAccess})`;

const metrics = `p.course_id AS source, COUNT(*) AS seen, SUM(p.correct = 0) AS missed,
  SUM(p.stage >= ${masteredStage}) AS mastered, SUM(p.due_at <= ?2) AS due,
  MIN(CASE WHEN p.due_at > ?2 THEN p.due_at END) AS nextDueAt`;

progressRoutes.get('/progress/activity', async c => {
  const now = Date.now();
  // Preserve local midnights, including half-hour and quarter-hour offsets.
  // Only completed, idempotent submissions earn XP. No deck IDs or answers
  // are needed to draw the calendar.
  const { results } = await c.env.DB.prepare(`SELECT completed_at / 900000 * 900000 AS at,
    SUM(sessions) AS sessions, SUM(total) AS total, SUM(known) AS known,
    SUM(perfect) AS perfect, SUM(reviews) AS reviews
    FROM learner_activity WHERE learner_id = ?1 AND completed_at <= ?2
    GROUP BY 1 ORDER BY 1`).bind(c.get('userId'), now).all<ActivityBucket>();
  return c.json({ now, activity: results });
});

type WordProgress = {
  source: string; term: string; definition: string | null;
  stage: number; correct: number; dueAt: number;
};

progressRoutes.get('/progress/vocabulary', async c => {
  const now = Date.now();
  const daily = courses.find(course => course.id === c.req.query('level')) ?? a1Course;
  const { results } = await c.env.DB.prepare(`SELECT p.course_id AS source, p.stage, p.correct, p.due_at AS dueAt,
    CASE WHEN p.deck_id IS NULL THEN p.term ELSE json_extract(d.cards_json, '$[' || p.term || '].term') END AS term,
    CASE WHEN p.deck_id IS NOT NULL THEN json_extract(d.cards_json, '$[' || p.term || '].definition') END AS definition
    ${progressFrom} ORDER BY p.course_id, p.term`).bind(c.get('userId')).all<WordProgress>();
  const words = new Map<string, VocabularyWord>();
  let due = 0, dailySeen = 0, nextDueAt: number | null = null;
  for (const row of results) {
    if (row.dueAt <= now) due++;
    else if (nextDueAt === null || row.dueAt < nextDueAt) nextDueAt = row.dueAt;
    if (row.source === daily.id) dailySeen++;
    // Decks may be reversed. As in dictation, take one English dictionary
    // entry from either side, never the position stored as the deck card key.
    // Course terms already come from Cardly's English word lists. Avoid
    // decoding unrelated spelling dictionary prefixes for a whole course.
    const course = row.definition === null;
    let term = course ? singleWordKey(row.term) : englishWord(row.term);
    let definition = row.definition;
    if (!term && definition) {
      term = englishWord(definition);
      definition = row.term;
    }
    if (!term) continue;
    const state = row.stage >= masteredStage ? 'mastered' : row.correct ? 'known' : 'learning';
    const prior = words.get(term);
    if (prior && (prior.state === 'mastered' || prior.state === state || state === 'learning')) continue;
    definition ??= studySource(row.source)?.find(row.term)?.definition ?? null;
    if (!definition) continue;
    words.set(term, { term: course ? row.term : term === 'i' ? 'I' : term, definition, state });
  }
  const schedule = { now, due, nextDueAt, hasNewDaily: dailySeen < daily.wordCount };
  // A learner can have thousands of translations. A profile visit or a
  // schedule refresh only needs counts, using exactly the same deduplication.
  if (c.req.query('summary') === '1') {
    let missed = 0;
    for (const word of words.values()) if (word.state === 'learning') missed++;
    return c.json({ ...schedule, familiar: words.size - missed, missed } satisfies VocabularySummary);
  }
  return c.json({ ...schedule, words: [...words.values()] } satisfies Vocabulary);
});

progressRoutes.get('/progress/level/:level', async (c) => {
  const level = c.req.param('level');
  const course = courses.find(item => item.id === level);
  if (!course) return c.json({ error: 'Уровень не найден.' }, 404);
  const now = Date.now();
  if (c.req.query('topics') === '1') {
    const { results } = await c.env.DB.prepare(`SELECT term, stage, correct, due_at AS dueAt
      FROM learning_path_word_progress WHERE learner_id = ?1 AND course_id = ?2`)
      .bind(c.get('userId'), level).all<Pick<WordProgress, 'term' | 'stage' | 'correct' | 'dueAt'>>();
    return c.json({ now, sources: topicProgress(course, results, now) });
  }
  const { results } = await c.env.DB.prepare(`SELECT ${metrics} FROM learning_path_word_progress p
    WHERE p.learner_id = ?1 AND p.course_id = ?3 GROUP BY p.course_id`)
    .bind(c.get('userId'), now, level).all();
  return c.json({ now, sources: results });
});

progressRoutes.get('/progress/summary', async (c) => {
  const now = Date.now();
  const db = c.env.DB;
  const learner = c.get('userId');
  const [counts, next] = await db.batch([
    db.prepare(`SELECT p.deck_id AS deckId, COUNT(*) AS due ${progressFrom}
      AND p.due_at <= ?2 GROUP BY p.deck_id`).bind(learner, now),
    db.prepare(`SELECT p.due_at AS nextDueAt ${progressFrom}
      AND p.due_at > ?2 ORDER BY p.due_at LIMIT 1`).bind(learner, now),
  ]);
  let due = 0;
  const byDeck: Record<string, number> = {};
  for (const row of counts.results as { deckId: string | null; due: number }[]) {
    due += row.due;
    if (row.deckId) byDeck[row.deckId] = row.due;
  }
  return c.json({ now, due, byDeck, nextDueAt: (next.results[0] as { nextDueAt: number } | undefined)?.nextDueAt ?? null });
});

progressRoutes.get('/progress', async (c) => {
  const now = Date.now();
  const db = c.env.DB;
  const learner = c.get('userId');
  // Use an extra day around the seven local calendar days. Minute buckets
  // keep responses small without assuming UTC midnight or fixed DST offsets.
  const [summary, activity, upcoming] = await db.batch([
    db.prepare(`SELECT ${metrics}, d.title, d.card_count AS size
      ${progressFrom} GROUP BY p.course_id ORDER BY due DESC, MIN(p.due_at), p.course_id`).bind(learner, now),
    db.prepare(`SELECT completed_at / 60000 * 60000 AS at, SUM(known) AS known, SUM(total) AS total
      FROM learner_activity WHERE learner_id = ?1 AND completed_at BETWEEN ?2 AND ?3
      GROUP BY 1 ORDER BY 1`).bind(learner, now - 8 * dayMs, now),
    db.prepare(`SELECT p.due_at / 60000 * 60000 AS at, COUNT(*) AS count ${progressFrom}
      AND p.due_at > ?2 AND p.due_at <= ?3 GROUP BY 1 ORDER BY 1`).bind(learner, now, now + 8 * dayMs),
  ]);
  const sources = (summary.results as SourceProgress[]).flatMap(row => {
    if (row.source.startsWith('deck:')) return [row];
    const info = studySource(row.source);
    return info ? [{ ...row, title: info.title, size: info.size }] : [];
  });
  const data: Progress = {
    now, sources, activity: activity.results as Progress['activity'], upcoming: upcoming.results as Progress['upcoming'],
  };
  return c.json(data);
});

function validSource(source: unknown): source is string {
  return typeof source === 'string' && source.length <= 100 && (source.startsWith('deck:')
    ? isUuid(source.slice(5)) : Boolean(studySource(source)));
}

type StoredCard = Omit<ScheduledCard, 'card' | 'title' | 'correct'> & { correct: number; title: string | null; data: string | null };

const cardFilters: Record<CardFilter, string> = {
  all: '', due: ' AND p.due_at <= ?3', missed: ' AND p.correct = 0',
  learning: ' AND p.stage < ' + masteredStage, mastered: ' AND p.stage >= ' + masteredStage,
};

async function loadCards(c: RequestContext, dueOnly: boolean) {
  const source = c.req.query('source');
  const topic = source && oxfordTopic(source);
  const group = source && courseTopic(source);
  const offset = dueOnly ? 0 : Number(c.req.query('offset') ?? 0);
  const state = dueOnly ? 'due' : c.req.query('state') ?? 'all';
  if (!Object.hasOwn(cardFilters, state)) return c.json({ error: 'Неизвестный фильтр карточек.' }, 400);
  if ((!dueOnly || source !== undefined) && !topic && !group && !validSource(source)) return c.json({ error: 'Раздел не найден.' }, 404);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) return c.json({ error: 'Проверьте номер страницы.' }, 400);

  const now = Date.now();
  const params: (string | number)[] = [c.get('userId'), offset];
  if (state === 'due') params.push(now);
  let filter = '';
  if (group) {
    const level = params.push(group.level);
    const terms = params.push(JSON.stringify(group.terms));
    filter = ` AND p.course_id = ?${level} AND p.term IN (SELECT value FROM json_each(?${terms}))`;
  } else if (topic) {
    // An old review bookmark may span several levels after consolidation.
    // Filter before pagination, but always return the current schedule keys.
    const keys = topic.words.map(word => {
      const { level, term } = courseEntry(word.term)!;
      return [level, term];
    });
    const keyParam = params.push(JSON.stringify(keys));
    filter = ` AND (p.course_id, p.term) IN (
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?${keyParam}))`;
  } else if (source) filter = ' AND p.course_id = ?' + params.push(source);
  const { results } = await c.env.DB.prepare(`SELECT p.course_id AS source, p.term AS key, p.stage, p.correct, p.due_at AS dueAt,
    p.attempts, p.successes, d.title, d.cards_revision AS revision,
    CASE WHEN p.deck_id IS NOT NULL THEN json_extract(d.cards_json, '$[' || p.term || ']') END AS data
    ${progressFrom} ${filter} ${cardFilters[state as CardFilter]}
    ORDER BY p.due_at, p.course_id, p.term LIMIT ${reviewLimit + 1} OFFSET ?2`).bind(...params).all<StoredCard>();
  const cards: ScheduledCard[] = [];
  for (const { data, title, ...row } of results.slice(0, reviewLimit)) {
    const info = data ? undefined : studySource(row.source);
    const card = data ? JSON.parse(data) : info?.find(row.key);
    if (card) cards.push({ ...row, correct: Boolean(row.correct), card, title: title ?? info!.title });
  }
  return c.json({ cards, now, hasMore: results.length > reviewLimit });
}

progressRoutes.get('/progress/cards', c => loadCards(c, false));
progressRoutes.get('/reviews', c => loadCards(c, true));

progressRoutes.post('/reviews', async (c) => {
  const body = await readJson(c) as { id?: unknown; answers?: unknown } | null;
  if (!isUuid(body?.id) || !Array.isArray(body.answers) || !body.answers.length || body.answers.length > reviewLimit) {
    return c.json({ error: 'Проверьте результат повторения.' }, 400);
  }
  const seen = new Set<string>();
  const answers: ReviewAnswer[] = [];
  for (const item of body.answers) {
    const { source, key, dueAt, revision, correct } = item ?? {};
    if (!validSource(source) || typeof key !== 'string' || !key.length || key.length > 500 ||
        !Number.isSafeInteger(dueAt) || typeof correct !== 'boolean' ||
        (source.startsWith('deck:') ? !Number.isSafeInteger(revision) || revision < 1 : revision !== null) ||
        seen.has(source + '/' + key)) return c.json({ error: 'Проверьте ответы на карточки.' }, 400);
    seen.add(source + '/' + key);
    answers.push({ source, key, dueAt, revision, correct });
  }
  return saveActivity(c, { kind: 'review', id: body.id, answers });
});

progressRoutes.post('/oxford-study', async (c) => {
  const body = await readJson(c) as { id?: unknown; source?: unknown; answers?: unknown } | null;
  if (!isUuid(body?.id) || typeof body.source !== 'string') return c.json({ error: 'Проверьте результат тренировки.' }, 400);
  const group = courseTopic(body.source);
  if (group) {
    const answers = readWordAnswers(body.answers, group.terms, reviewLimit);
    if (!answers?.length) return c.json({ error: 'Проверьте ответы на карточки.' }, 400);
    return saveActivity(c, {
      kind: 'oxford', id: body.id, answers: wordAnswers(body.source, answers), canonical: wordAnswers(group.level, answers),
    });
  }
  const topic = oxfordTopic(body.source);
  if (!topic) return c.json({ error: 'Тема не найдена.' }, 404);
  // Accept the old stored form as well as corrected capitalization from new bookmarks.
  const original = new Set(topic.words.map(word => displayOxfordTerm(word.term)));
  const forms = [...original, ...topic.words.map(word => courseEntry(word.term)!.term)];
  const answers = readWordAnswers(body.answers, forms, reviewLimit);
  if (!answers?.length) return c.json({ error: 'Проверьте ответы на карточки.' }, 400);
  const canonical = new Map<string, { source: string; key: string; correct: boolean }>();
  for (const { term, correct } of answers) {
    const entry = courseEntry(term)!;
    const previous = canonical.get(entry.term);
    if (previous) {
      // Earlier versions could include enquiry and inquiry in the same
      // session. Keep that receipt, but schedule a single review if either failed.
      if (!original.has(term) || !original.has(entry.term)) return c.json({ error: 'Слово уже есть в ответах.' }, 400);
      previous.correct &&= correct;
    } else canonical.set(entry.term, { source: entry.level, key: entry.term, correct });
  }
  return saveActivity(c, { kind: 'oxford', id: body.id, answers: wordAnswers(body.source, answers), canonical: [...canonical.values()] });
});
