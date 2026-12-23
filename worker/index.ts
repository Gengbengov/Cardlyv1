import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Card, DailyStudyCard, DeckSummary, StudyGroup, StudyGroupSummary, StudyResult } from '../src/model';
import { cardImage, commonsFileFromLink, imageSourceLink } from '../src/card-images';
import { findImages, imageQuery, resolveImage, WikimediaError } from '../src/commons-images';
import { dailyStudyPath, learningPathApi, prerequisite } from '../src/learning-path-api';
import { bookmarkedTopic, courses } from '../src/learning-path-data';
import type { Lesson, LessonProgress } from '../src/learning-path-data';
import { suggestImageScenes } from './image-scenes';
import { googleImages } from './google-images';
import { preparePhoto, readPhoto, PhotoError, storePhoto } from './photo-uploads';
import { cleanUpPhotos } from './photo-cleanup';
import { hashToken, isUuid, randomToken, readJson } from './context';
import { deckAccess } from './deck-access';
import { progressRoutes } from './progress';
import { translationRoutes } from './translations';
import { deckAnswers, readWordAnswers, saveActivity, schedule, studyReceipt, wordAnswers } from './schedule';
import type { Env, RequestContext } from './context';
import { authRoutes } from './auth';
import { adminRoutes } from './admin';
import { requireUser } from './sessions';

const app = new Hono<Env>().basePath('/api');
const deckColumns = `d.id, d.title, d.description, d.card_count AS cardCount, d.revision,
  latest.known, latest.total AS studiedTotal`;
const latestStudyJoin = `LEFT JOIN study_runs latest ON latest.id = (
  SELECT s.id FROM study_runs s WHERE s.deck_id = d.id AND s.revision = d.cards_revision AND s.learner_id = ?1
  ORDER BY s.completed_at DESC, s.id DESC LIMIT 1
)`;

const groupAccess = `(g.owner_id = ?1 OR EXISTS (
  SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = ?1
))`;

function deckInput(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const { title, description, cards, revision, id } = value as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 120 ||
      typeof description !== 'string' || description.length > 500 ||
      !Array.isArray(cards) || !cards.length || cards.length > 100) return null;
  const cleanCards: Card[] = [];
  for (const card of cards) {
    if (!card || typeof card.term !== 'string' || typeof card.definition !== 'string') return null;
    const term = card.term.trim();
    const definition = card.definition.trim();
    if (!term || !definition || term.length > 500 || definition.length > 1000) return null;
    const image = cardImage(card.imageUrl);
    const termImage = cardImage(card.termImageUrl);
    if ((card.imageUrl !== undefined && !image) || (card.termImageUrl !== undefined && !termImage)) return null;
    const imageSource = imageSourceLink(card.imageSource);
    const termImageSource = imageSourceLink(card.termImageSource);
    if ((card.imageSource !== undefined && (!image || !imageSource)) ||
        (card.termImageSource !== undefined && (!termImage || !termImageSource))) return null;
    cleanCards.push({ term, definition, ...(image && { imageUrl: image.url }), ...(termImage && { termImageUrl: termImage.url }),
      ...(imageSource && { imageSource }), ...(termImageSource && { termImageSource }) });
  }
  return { title: title.trim(), description: description.trim(), cards: cleanCards, revision, id };
}

app.use('*', async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set('requestId', requestId);
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Request-ID', requestId);
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Запрос отклонён.' }, 403);
  }
  await next();
});

app.get('/health', c => c.json({ ok: true }));

app.post('/images/upload', requireUser, async (c) => {
  if (!c.env.IMAGES || !c.env.CARD_PHOTOS) return c.json({ error: 'Хранилище фотографий пока недоступно.' }, 503);
  try {
    const photo = await readPhoto(c.req.raw);
    if (!await useImageQuota(c, 'photo_upload_quota')) {
      return c.json({ error: 'На сегодня лимит загрузки фотографий исчерпан.' }, 429);
    }
    const webp = await preparePhoto(c.env.IMAGES, photo);
    const id = await storePhoto(c.env.DB, c.env.CARD_PHOTOS, c.get('userId'), webp);
    return c.json({ id, originalSize: photo.size, size: webp.byteLength }, 201);
  } catch (error) {
    if (error instanceof PhotoError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});

app.use('*', async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    if (!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json')) {
      return c.json({ error: 'Ожидается JSON.' }, 415);
    }
  }
  await next();
});
app.use('*', bodyLimit({ maxSize: 1_200_000, onError: (c) => c.json({ error: 'Набор слишком большой.' }, 413) }));

app.route('/', authRoutes);
app.all('/auth/*', (c) => c.notFound());
app.use('*', requireUser);
app.route('/admin', adminRoutes);
app.route('/', progressRoutes);
app.route('/', translationRoutes);

async function useImageQuota(c: RequestContext, table: 'image_scene_quota' | 'google_image_search_quota' | 'photo_upload_quota') {
  const day = Math.floor(Date.now() / 86_400_000);
  const quota = await c.env.DB.prepare(`INSERT INTO ${table} (user_id, day, uses) VALUES (?, ?, 1)
    ON CONFLICT (user_id) DO UPDATE SET day = excluded.day,
      uses = CASE WHEN ${table}.day = excluded.day THEN ${table}.uses + 1 ELSE 1 END
    WHERE ${table}.day < excluded.day OR ${table}.uses < 20`)
    .bind(c.get('userId'), day).run();
  return Boolean(quota.meta.changes);
}

app.get('/images/photos/:id', async (c) => {
  const id = c.req.param('id');
  const missing = () => c.json({ error: 'Фотография не найдена.' }, 404);
  if (!isUuid(id)) return missing();
  const allowed = await c.env.DB.prepare(`SELECT p.id FROM uploaded_photos p
    WHERE p.id = ?2 AND p.stored = 1 AND (p.owner_id = ?1 OR EXISTS (
      SELECT 1 FROM deck_photos dp JOIN decks d ON d.id = dp.deck_id
      WHERE dp.photo_id = p.id AND d.owner_id = p.owner_id AND ${deckAccess}
    ))`).bind(c.get('userId'), id).first();
  if (!allowed) return missing();
  if (!c.env.CARD_PHOTOS) return c.json({ error: 'Хранилище фотографий пока недоступно.' }, 503);
  const file = await c.env.CARD_PHOTOS.get(id + '.webp');
  if (!file) return missing();
  return c.body(file.body, 200, {
    'Content-Type': 'image/webp',
    'Cache-Control': 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
});

app.post('/images/google', async (c) => {
  const key = c.env.SERPAPI_KEY;
  if (!key) return c.json({ error: 'Поиск Google Картинок в Cardly пока не подключён.' }, 503);
  const body = await readJson(c) as { query?: unknown } | null;
  const query = typeof body?.query === 'string' ? body.query.trim() : '';
  if (query.length < 2 || query.length > 120 || /[\u0000-\u001f\u007f]/.test(query)) {
    return c.json({ error: 'Введите от 2 до 120 символов.' }, 400);
  }
  if (!await useImageQuota(c, 'google_image_search_quota')) {
    return c.json({ error: 'На сегодня лимит поиска Google в Cardly исчерпан.' }, 429);
  }
  try {
    return c.json({ suggestions: await googleImages(key, query) });
  } catch {
    return c.json({ error: 'Не удалось получить изображения Google. Можно открыть поиск в отдельной вкладке.' }, 502);
  }
});

app.post('/images/scenes', async (c) => {
  const key = c.env.OPENAI_API_KEY;
  if (!key) return c.json({ error: 'Подбор с ИИ пока недоступен.' }, 503);
  const body = await readJson(c) as { term?: unknown; definition?: unknown } | null;
  const term = typeof body?.term === 'string' ? body.term.trim() : '';
  const definition = typeof body?.definition === 'string' ? body.definition.trim() : '';
  if (!term || term.length > 500 || definition.length > 500) {
    return c.json({ error: 'Введите термин и описание длиной до 500 символов.' }, 400);
  }

  if (!await useImageQuota(c, 'image_scene_quota')) return c.json({ error: 'На сегодня лимит подбора с ИИ исчерпан.' }, 429);
  try {
    const queries = await suggestImageScenes(key, term, definition);
    return c.json({ queries });
  } catch {
    return c.json({ error: 'Не удалось подобрать сцену с ИИ. Можно изменить запрос вручную.' }, 502);
  }
});

app.get('/images/search', async (c) => {
  const raw = c.req.query('q') ?? '';
  if (raw.length > 120) return c.json({ error: 'Введите до 120 символов для поиска.' }, 400);
  const query = imageQuery(raw);
  if (query.length < 2) return c.json({ suggestions: [] });
  try {
    return c.json({ suggestions: await findImages(query, new URL(c.req.url).origin) });
  } catch (error) {
    if (error instanceof WikimediaError && error.status === 429) {
      c.header('Retry-After', String(Math.max(1, Math.ceil((error.retryAt - Date.now()) / 1000))));
      return c.json({ error: 'Wikimedia ограничила частоту запросов. Подождите и повторите поиск.' }, 429);
    }
    console.warn('Wikimedia search failed', error instanceof WikimediaError ? error.status : error instanceof Error ? error.name : 'unknown');
    return c.json({ error: 'Не удалось получить ответ от Wikimedia Commons.' }, 502);
  }
});

app.get('/images/resolve', async (c) => {
  const file = commonsFileFromLink(c.req.query('url'));
  if (!file) return c.json({ error: 'Вставьте ссылку на JPG, PNG или WebP с Wikimedia Commons.' }, 400);
  try {
    const image = await resolveImage(file, new URL(c.req.url).origin);
    if (!image) return c.json({ error: 'Изображение недоступно. Выберите другой файл.' }, 404);
    return c.json({ image });
  } catch {
    return c.json({ error: 'Не удалось проверить изображение. Попробуйте ещё раз.' }, 502);
  }
});

app.get('/decks', async (c) => {
  const db = c.env.DB;
  const cursor = c.req.query('cursor');
  const after = cursor?.match(/^(\d{13}):([a-f0-9-]{36})$/i);
  if (cursor && !after) return c.json({ error: 'Не удалось открыть страницу библиотеки.' }, 400);
  const page = after ? 'AND (d.updated_at, d.id) < (?2, ?3)' : '';
  const params = after ? [c.get('userId'), Number(after[1]), after[2]] : [c.get('userId')];
  // Only the library needs a preview. Decode just the newest deck, never the whole page.
  const previewColumn = !after && c.req.query('preview') === '1' ? `, CASE WHEN d.id = (
    SELECT id FROM decks WHERE owner_id = ?1 ORDER BY updated_at DESC, id DESC LIMIT 1
  ) THEN json_extract(d.cards_json, '$[0].term', '$[0].definition') END AS preview` : '';
  const { results } = await db.prepare(`SELECT ${deckColumns}, d.updated_at AS updatedAt${previewColumn}
    FROM decks d ${latestStudyJoin} WHERE d.owner_id = ?1 ${page}
    ORDER BY d.updated_at DESC, d.id DESC LIMIT 31`).bind(...params).all<DeckSummary & { updatedAt: number; preview?: string | null }>();
  const decks = results.slice(0, 30).map(({ preview, ...deck }) => deck);
  const preview = results[0]?.preview ? JSON.parse(results[0].preview) as [string, string] : null;
  const last = decks.at(-1);
  return c.json({ decks, cursor: results.length > 30 && last ? `${last.updatedAt}:${last.id}` : null,
    ...(preview && { preview: { term: preview[0], definition: preview[1] } }) });
});

app.get('/decks/:id', async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${deckColumns}, d.cards_json AS cards, d.cards_revision AS cardsRevision,
    d.owner_id = ?1 AS canEdit, (SELECT json_group_object(p.term,
      json_object('dueAt', p.due_at, 'stage', p.stage, 'attempts', p.attempts, 'successes', p.successes))
      FROM learning_path_word_progress p WHERE p.deck_id = d.id AND p.learner_id = ?1) AS schedule
    FROM decks d ${latestStudyJoin}
    WHERE d.id = ?2 AND ${deckAccess}`).bind(c.get('userId'), c.req.param('id'))
    .first<DeckSummary & { cards: string; cardsRevision: number; canEdit: number; schedule: string }>();
  if (!row) return c.json({ error: 'Набор не найден.' }, 404);
  return c.json({ ...row, now: Date.now(), schedule: JSON.parse(row.schedule), canEdit: Boolean(row.canEdit), cards: JSON.parse(row.cards) as Card[] });
});

app.post('/decks', async (c) => {
  const input = deckInput(await readJson(c));
  if (!input || !isUuid(input.id)) return c.json({ error: 'Проверьте название, термины, определения и ссылки на изображения.' }, 400);
  const db = c.env.DB;
  const owner = c.get('userId');
  const payload = JSON.stringify(input.cards);
  const result = await db.prepare(`INSERT INTO decks (id, owner_id, title, description, cards_json, card_count, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`)
    .bind(input.id, owner, input.title, input.description, payload, input.cards.length, Date.now()).run();
  if (!result.meta.changes) {
    const exists = await db.prepare('SELECT id FROM decks WHERE id = ? AND owner_id = ? AND title = ? AND description = ? AND cards_json = ?')
      .bind(input.id, owner, input.title, input.description, payload).first();
    if (!exists) return c.json({ error: 'Этот набор уже изменился. Откройте его из библиотеки.' }, 409);
  }
  return c.json({ id: input.id }, 201);
});

app.put('/decks/:id', async (c) => {
  const input = deckInput(await readJson(c));
  if (!input || !Number.isSafeInteger(input.revision)) return c.json({ error: 'Проверьте данные набора.' }, 400);
  const db = c.env.DB;
  const id = c.req.param('id');
  const owner = c.get('userId');
  const payload = JSON.stringify(input.cards);
  const result = await db.prepare(`UPDATE decks SET title = ?1, description = ?2, cards_json = ?3, card_count = ?4,
    cards_revision = CASE WHEN cards_json = ?3 THEN cards_revision ELSE revision + 1 END,
    revision = revision + 1, updated_at = ?5 WHERE id = ?6 AND owner_id = ?7 AND revision = ?8
    AND (title <> ?1 OR description <> ?2 OR cards_json <> ?3)`)
    .bind(input.title, input.description, payload, input.cards.length, Date.now(), id, owner, input.revision).run();
  if (!result.meta.changes) {
    const existing = await db.prepare('SELECT title, description, cards_json FROM decks WHERE id = ? AND owner_id = ?')
      .bind(id, owner).first<{ title: string; description: string; cards_json: string }>();
    if (!existing) return c.json({ error: 'Набор не найден.' }, 404);
    if (existing.title !== input.title || existing.description !== input.description || existing.cards_json !== payload) {
      return c.json({ error: 'Набор изменился. Откройте его заново перед сохранением.' }, 409);
    }
  }
  return c.json({ id });
});

app.delete('/decks/:id', async (c) => {
  const value = await readJson(c) as { revision?: unknown } | null;
  if (typeof value?.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1) {
    return c.json({ error: 'Откройте набор заново перед удалением.' }, 400);
  }
  const db = c.env.DB;
  const id = c.req.param('id');
  const owner = c.get('userId');
  const result = await db.prepare('DELETE FROM decks WHERE id = ? AND owner_id = ? AND revision = ?')
    .bind(id, owner, value.revision).run();
  if (!result.meta.changes) {
    const exists = await db.prepare('SELECT id FROM decks WHERE id = ? AND owner_id = ?').bind(id, owner).first();
    if (!exists) return c.json({ error: 'Набор не найден.' }, 404);
    return c.json({ error: 'Набор изменился. Откройте его заново перед удалением.' }, 409);
  }
  return c.json({ ok: true });
});

app.get('/decks/:id/study', async (c) => {
  const db = c.env.DB;
  const learner = c.get('userId');
  const id = c.req.param('id');
  const [access, history] = await db.batch([
    db.prepare(`SELECT d.id FROM decks d WHERE d.id = ?2 AND ${deckAccess}`).bind(learner, id),
    db.prepare(`SELECT s.id, s.known, s.total, s.completed_at AS completedAt, s.revision
      FROM study_runs s JOIN decks d ON d.id = s.deck_id
      WHERE s.learner_id = ?1 AND d.id = ?2 AND ${deckAccess}
      ORDER BY s.completed_at DESC, s.id DESC LIMIT 10`).bind(learner, id),
  ]);
  if (!access.results.length) return c.json({ error: 'Набор не найден.' }, 404);
  return c.json({ runs: history.results as StudyResult[] });
});

app.post('/decks/:id/study', async (c) => {
  const value = await readJson(c) as { id?: unknown; known?: unknown; revision?: unknown; total?: unknown; answers?: unknown } | null;
  if (!value || !isUuid(value.id) || typeof value.known !== 'number' || !Number.isInteger(value.known) ||
      value.known < 0 || !Number.isSafeInteger(value.revision)) {
    return c.json({ error: 'Проверьте результат тренировки.' }, 400);
  }
  const total = value.total;
  if (total !== undefined && (typeof total !== 'number' || !Number.isInteger(total) || total < 1 || total > 100 || value.known > total)) {
    return c.json({ error: 'Проверьте количество карточек в тренировке.' }, 400);
  }
  const db = c.env.DB;
  const id = c.req.param('id');
  const learner = c.get('userId');
  const answers = value.answers === undefined ? undefined : deckAnswers(id, value.answers, total, value.known);
  if (answers === null) return c.json({ error: 'Проверьте ответы на карточки.' }, 400);
  const now = Date.now();
  const receipt = crypto.randomUUID();
  const fingerprint = answers ? await hashToken(JSON.stringify(answers)) : null;
  const highestIndex = answers ? Math.max(...answers.map(answer => Number(answer.key))) : -1;
  const insert = db.prepare(`INSERT INTO study_runs
      (id, deck_id, revision, known, total, completed_at, learner_id, receipt, answer_hash)
    SELECT ?2, d.id, d.cards_revision, ?3, COALESCE(?7, d.card_count), ?4, ?1, ?8, ?9 FROM decks d
    WHERE d.id = ?5 AND ${deckAccess} AND ?6 BETWEEN d.cards_revision AND d.revision
    AND d.card_count >= COALESCE(?7, ?3) AND d.card_count > ?10 ON CONFLICT (id) DO NOTHING`)
    .bind(learner, value.id, value.known, now, id, value.revision, total ?? null, receipt, fingerprint, highestIndex);
  const [result, updated] = answers ? await db.batch([insert, schedule(db, learner, value.id, receipt, now, answers, 'study_runs')])
    : [await insert.run()];
  if (!result.meta.changes) {
    const previous = await db.prepare(`SELECT s.id FROM study_runs s JOIN decks d ON d.id = s.deck_id
      WHERE s.learner_id = ?1 AND d.id = ?2 AND s.id = ?3 AND s.known = ?4 AND ${deckAccess}
      AND (s.revision = ?5 OR (s.revision = d.cards_revision AND ?5 BETWEEN d.cards_revision AND d.revision))
      AND s.total = COALESCE(?6, s.total) AND s.answer_hash IS ?7`)
      .bind(learner, id, value.id, value.known, value.revision, total ?? null, fingerprint).first();
    if (!previous) {
      const owned = await db.prepare(`SELECT d.id FROM decks d WHERE d.id = ?2 AND ${deckAccess}`).bind(learner, id).first();
      if (!owned) return c.json({ error: 'Набор не найден.' }, 404);
      return c.json({ error: 'Результат не подходит к текущей версии набора.' }, 409);
    }
  }
  return c.json(studyReceipt(now, updated));
});

// The browser may retain this static content when navigating between lessons.
// Per-learner scores and schedules are always requested separately.
app.get(learningPathApi + '/:courseId/content', (c) => {
  const course = courses.find(({ id }) => id === c.req.param('courseId'));
  if (!course) return c.json({ error: 'Курс не найден.' }, 404);
  return c.json(course.content);
});

app.get(`${learningPathApi}/:courseId/oxford/:topic`, c => {
  const topic = bookmarkedTopic(c.req.param('courseId'), c.req.param('topic'));
  if (!topic) return c.json({ error: 'Тема не найдена.' }, 404);
  return c.json(topic);
});

app.get(learningPathApi + '/:courseId', async (c) => {
  const courseId = c.req.param('courseId');
  if (!courses.some(({ id }) => id === courseId)) return c.json({ error: 'Курс не найден.' }, 404);

  const { results } = await c.env.DB.prepare(`SELECT lesson_id AS lessonId, best_score AS bestScore
    FROM learning_path_progress WHERE learner_id = ? AND course_id = ?`)
    .bind(c.get('userId'), courseId).all<LessonProgress>();
  return c.json({ progress: results });
});

const dailyLimit = 5;
const dailyRoute = dailyStudyPath(':courseId');

app.get(dailyRoute, async (c) => {
  const course = courses.find(({ id }) => id === c.req.param('courseId'));
  if (!course) return c.json({ error: 'Курс не найден.' }, 404);
  const now = Date.now();
  const { results } = await c.env.DB.prepare(`SELECT term, due_at AS dueAt FROM learning_path_word_progress
    WHERE learner_id = ? AND course_id = ? ORDER BY due_at, term`)
    .bind(c.get('userId'), course.id).all<{ term: string; dueAt: number }>();

  const cards: DailyStudyCard[] = [];
  for (const { term, dueAt } of results) {
    if (dueAt > now || cards.length === dailyLimit) break;
    const card = course.cards.get(term);
    if (card) cards.push({ ...card, isNew: false });
  }
  if (cards.length < dailyLimit) {
    const seen = new Set(results.map(({ term }) => term));
    for (const card of course.cards.values()) {
      if (seen.has(card.term)) continue;
      cards.push({ ...card, isNew: true });
      if (cards.length === dailyLimit) break;
    }
  }
  return c.json({ cards });
});

app.post(dailyRoute, async (c) => {
  const course = courses.find(({ id }) => id === c.req.param('courseId'));
  if (!course) return c.json({ error: 'Курс не найден.' }, 404);
  const value = await readJson(c) as { id?: unknown; answers?: unknown } | null;
  if (!isUuid(value?.id)) return c.json({ error: 'Проверьте результат занятия.' }, 400);
  const answers = readWordAnswers(value.answers, course.cards.keys(), dailyLimit);
  if (!answers?.length) return c.json({ error: 'Проверьте ответы на карточки.' }, 400);

  return saveActivity(c, { kind: 'daily', id: value.id, answers: wordAnswers(course.id, answers) });
});

function readLessonTest(value: unknown, lesson: Lesson, known: number) {
  if (!value || typeof value !== 'object') return null;
  const { id, answers } = value as { id?: unknown; answers?: unknown };
  if (!isUuid(id)) return null;
  const wordAnswers = readWordAnswers(answers, lesson.words.map(([term]) => term), lesson.words.length);
  if (!wordAnswers || wordAnswers.filter(({ correct }) => correct).length !== known) return null;
  // Older clients omitted skipped questions. Schedule those words as missed too.
  if (wordAnswers.length < lesson.words.length) {
    const submitted = new Set(wordAnswers.map(({ term }) => term));
    for (const [term] of lesson.words) {
      if (!submitted.has(term)) wordAnswers.push({ term, correct: false });
    }
  }
  return { id, answers: wordAnswers };
}

app.post(learningPathApi + '/:courseId/:lessonId/practice', async c => {
  const course = courses.find(({ id }) => id === c.req.param('courseId'));
  if (!course) return c.json({ error: 'Курс не найден.' }, 404);
  const index = course.lessons.findIndex(({ id }) => id === c.req.param('lessonId'));
  const lesson = course.lessons[index];
  if (!lesson) return c.json({ error: 'Урок не найден.' }, 404);
  const body = await readJson(c) as { id?: unknown; answers?: unknown } | null;
  if (!isUuid(body?.id)) return c.json({ error: 'Проверьте результат тренировки.' }, 400);
  const answers = readWordAnswers(body.answers, lesson.words.map(([term]) => term), lesson.words.length);
  if (!answers?.length) return c.json({ error: 'Проверьте ответы на карточки.' }, 400);
  return saveActivity(c, {
    kind: 'practice', id: body.id, course: course.id, lesson: lesson.id,
    previous: prerequisite(course.id, course.lessons, index), answers: wordAnswers(course.id, answers),
  });
});

app.put(learningPathApi + '/:courseId/:lessonId', async (c) => {
  const courseId = c.req.param('courseId');
  const course = courses.find(({ id }) => id === courseId);
  if (!course) return c.json({ error: 'Курс не найден.' }, 404);

  const lessonId = c.req.param('lessonId');
  const index = course.lessons.findIndex((lesson) => lesson.id === lessonId);
  const lesson = course.lessons[index];
  if (!lesson) return c.json({ error: 'Урок не найден.' }, 404);

  const value = await readJson(c) as { known?: unknown; total?: unknown; test?: unknown } | null;
  if (!value || typeof value.known !== 'number' || !Number.isInteger(value.known) ||
      value.total !== lesson.words.length || value.known < 0 || value.known > lesson.words.length) {
    return c.json({ error: 'Проверьте результат урока.' }, 400);
  }
  const test = value.test === undefined ? undefined : readLessonTest(value.test, lesson, value.known);
  if (test === null) return c.json({ error: 'Проверьте ответы на вопросы урока.' }, 400);

  const db = c.env.DB;
  const learner = c.get('userId');
  const previousId = prerequisite(course.id, course.lessons, index);
  if (test) return saveActivity(c, {
    kind: 'lesson', id: test.id, course: course.id, lesson: lesson.id, previous: previousId,
    answers: wordAnswers(course.id, test.answers),
  });
  // Legacy clients may submit an aggregate score without per-word answers.
  const result = await db.prepare(`INSERT INTO learning_path_progress (learner_id, course_id, lesson_id, best_score)
    SELECT ?1, ?2, ?3, ?4 WHERE ?5 IS NULL OR EXISTS (
      SELECT 1 FROM learning_path_progress WHERE learner_id = ?1 AND course_id = ?2 AND lesson_id IN (?3, ?5)
    )
    ON CONFLICT (learner_id, course_id, lesson_id) DO UPDATE
    SET best_score = MAX(learning_path_progress.best_score, excluded.best_score)`)
    .bind(learner, course.id, lesson.id, value.known, previousId).run();
  if (!result.meta.changes) return c.json({ error: 'Сначала пройдите предыдущий урок.' }, 409);
  return c.json({ ok: true });
});

app.get('/groups', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT g.id, g.name, g.owner_id = ?1 AS isOwner
    FROM study_groups g WHERE g.owner_id = ?1
    UNION ALL
    SELECT g.id, g.name, 0 AS isOwner FROM group_members gm JOIN study_groups g ON g.id = gm.group_id
    WHERE gm.user_id = ?1 ORDER BY name, id`).bind(c.get('userId')).all<StudyGroupSummary>();
  return c.json({ groups: results.map((group) => ({ ...group, isOwner: Boolean(group.isOwner) })) });
});

app.post('/groups', async (c) => {
  const value = await readJson(c) as { id?: unknown; name?: unknown } | null;
  const name = typeof value?.name === 'string' ? value.name.trim() : '';
  if (!isUuid(value?.id) || !name || name.length > 100) return c.json({ error: 'Укажите название группы.' }, 400);
  const db = c.env.DB;
  const owner = c.get('userId');
  const result = await db.prepare('INSERT INTO study_groups (id, owner_id, name, invite_token) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING')
    .bind(value.id, owner, name, randomToken()).run();
  if (!result.meta.changes && !await db.prepare('SELECT id FROM study_groups WHERE id = ? AND owner_id = ? AND name = ?')
    .bind(value.id, owner, name).first()) return c.json({ error: 'Не удалось создать группу.' }, 409);
  return c.json({ id: value.id }, 201);
});

app.post('/groups/join', async (c) => {
  const value = await readJson(c) as { token?: unknown } | null;
  const token = value?.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    return c.json({ error: 'Приглашение недействительно.' }, 404);
  }
  const db = c.env.DB;
  const user = c.get('userId');
  const group = await db.prepare('SELECT id, owner_id FROM study_groups WHERE invite_token = ?')
    .bind(token).first<{ id: string; owner_id: string }>();
  if (!group) return c.json({ error: 'Приглашение недействительно.' }, 404);
  if (group.owner_id !== user) {
    const result = await db.prepare(`INSERT INTO group_members (group_id, user_id, membership_id)
      SELECT id, ?, ? FROM study_groups WHERE id = ? AND invite_token = ? ON CONFLICT DO NOTHING`)
      .bind(user, crypto.randomUUID(), group.id, token).run();
    if (!result.meta.changes && !await db.prepare('SELECT group_id FROM group_members WHERE group_id = ? AND user_id = ?')
      .bind(group.id, user).first()) return c.json({ error: 'Приглашение недействительно.' }, 404);
  }
  return c.json({ id: group.id });
});

app.get('/groups/:id', async (c) => {
  const db = c.env.DB;
  const user = c.get('userId');
  const groupId = c.req.param('id');
  const [groups, members, decks] = await db.batch([
    db.prepare(`SELECT g.id, g.name, g.owner_id = ?1 AS isOwner,
      CASE WHEN g.owner_id = ?1 THEN g.invite_token END AS inviteToken
      FROM study_groups g WHERE g.id = ?2 AND ${groupAccess}`).bind(user, groupId),
    db.prepare(`SELECT COALESCE(u.display_name, u.name) AS memberName, 1 AS isOwner, NULL AS membershipId
      FROM study_groups g JOIN users u ON u.id = g.owner_id WHERE g.id = ?2 AND ${groupAccess}
      UNION ALL
      SELECT COALESCE(u.display_name, u.name), 0 AS isOwner, CASE WHEN g.owner_id = ?1 THEN gm.membership_id END
      FROM study_groups g JOIN group_members gm ON gm.group_id = g.id
      JOIN users u ON u.id = gm.user_id WHERE g.id = ?2 AND ${groupAccess}
      ORDER BY isOwner DESC, memberName`).bind(user, groupId),
    db.prepare(`SELECT ${deckColumns} FROM group_decks gd JOIN study_groups g ON g.id = gd.group_id
      JOIN decks d ON d.id = gd.deck_id ${latestStudyJoin} WHERE g.id = ?2 AND ${groupAccess}
      ORDER BY d.updated_at DESC, d.id DESC`).bind(user, groupId),
  ]);
  const group = groups.results[0] as (Omit<StudyGroup, 'members' | 'decks' | 'isOwner'> & { isOwner: number }) | undefined;
  if (!group) return c.json({ error: 'Группа не найдена.' }, 404);
  const memberRows = members.results as { memberName: string; isOwner: number; membershipId: string | null }[];
  return c.json({
    ...group, isOwner: Boolean(group.isOwner),
    members: memberRows.map(({ memberName, isOwner, membershipId }) => ({
      name: memberName, isOwner: Boolean(isOwner), ...(membershipId && { membershipId }),
    })),
    decks: decks.results as DeckSummary[],
  } satisfies StudyGroup);
});

app.delete('/groups/:id/members/:membership', async (c) => {
  const db = c.env.DB;
  const params = [c.req.param('id'), c.req.param('membership'), c.get('userId')];
  const inviteToken = randomToken();
  // Invalidate the shared invitation in the same transaction that removes access.
  const [, removed] = await db.batch([
    db.prepare(`UPDATE study_groups SET invite_token = ?4 WHERE id = ?1 AND owner_id = ?3
      AND EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND membership_id = ?2)`)
      .bind(...params, inviteToken),
    db.prepare(`DELETE FROM group_members WHERE group_id = ?1 AND membership_id = ?2
      AND EXISTS (SELECT 1 FROM study_groups WHERE id = ?1 AND owner_id = ?3)`).bind(...params),
  ]);
  if (!removed.meta.changes) return c.json({ error: 'Участник не найден.' }, 404);
  return c.json({ inviteToken });
});

app.delete('/groups/:id/membership', async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId')).run();
  if (!result.meta.changes) return c.json({ error: 'Участие в группе не найдено.' }, 404);
  return c.json({ ok: true });
});

app.delete('/groups/:id', async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM study_groups WHERE id = ? AND owner_id = ?')
    .bind(c.req.param('id'), c.get('userId')).run();
  if (!result.meta.changes) return c.json({ error: 'Группа не найдена.' }, 404);
  return c.json({ ok: true });
});

app.post('/groups/:id/decks', async (c) => {
  const value = await readJson(c) as { deckId?: unknown } | null;
  if (!isUuid(value?.deckId)) return c.json({ error: 'Выберите набор.' }, 400);
  const result = await c.env.DB.prepare(`INSERT INTO group_decks (group_id, deck_id)
    SELECT g.id, d.id FROM study_groups g JOIN decks d ON d.id = ?3 AND d.owner_id = ?1
    WHERE g.id = ?2 AND g.owner_id = ?1 ON CONFLICT DO NOTHING`)
    .bind(c.get('userId'), c.req.param('id'), value.deckId).run();
  if (!result.meta.changes && !await c.env.DB.prepare(`SELECT gd.deck_id FROM group_decks gd
    JOIN study_groups g ON g.id = gd.group_id WHERE g.owner_id = ? AND g.id = ? AND gd.deck_id = ?`)
    .bind(c.get('userId'), c.req.param('id'), value.deckId).first()) {
    return c.json({ error: 'Группа или набор не найдены.' }, 404);
  }
  return c.json({ ok: true });
});

app.delete('/groups/:id/decks/:deckId', async (c) => {
  const result = await c.env.DB.prepare(`DELETE FROM group_decks WHERE group_id = ?2 AND deck_id = ?3
    AND EXISTS (SELECT 1 FROM study_groups WHERE id = ?2 AND owner_id = ?1)`)
    .bind(c.get('userId'), c.req.param('id'), c.req.param('deckId')).run();
  if (!result.meta.changes) return c.json({ error: 'Общий набор не найден.' }, 404);
  return c.json({ ok: true });
});

app.post('/groups/:id/invite', async (c) => {
  const inviteToken = randomToken();
  const result = await c.env.DB.prepare('UPDATE study_groups SET invite_token = ? WHERE id = ? AND owner_id = ?')
    .bind(inviteToken, c.req.param('id'), c.get('userId')).run();
  if (!result.meta.changes) return c.json({ error: 'Группа не найдена.' }, 404);
  return c.json({ inviteToken });
});

app.notFound((c) => c.json({ error: 'Страница не найдена.' }, 404));
app.onError((error, c) => {
  if (error.message.includes('cardly_photo_unavailable')) {
    return c.json({ error: 'Одно из фото недоступно в вашем аккаунте. Замените его или уберите с карточки.' }, 400);
  }
  console.error('Cardly request failed', { requestId: c.get('requestId'), error: error.name });
  return c.json({ error: 'Сервис временно недоступен. Попробуйте ещё раз.', requestId: c.get('requestId') }, 500);
});

async function scheduled(controller: ScheduledController, env: Env['Bindings']) {
  if (!env.CARD_PHOTOS) throw new Error('Missing CARD_PHOTOS binding');
  await cleanUpPhotos(env.DB, env.CARD_PHOTOS, controller.scheduledTime);
}

export default Object.assign(app, { scheduled });
