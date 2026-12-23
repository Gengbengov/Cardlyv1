import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AdminOverview, AdminUser, AdminUsers } from '../src/admin-data';
import { readJson } from './context';
import type { Env } from './context';
import { accountScope, isAdmin, retiredAccountId, secureTransport } from './sessions';

export const adminRoutes = new Hono<Env>();
const accessWindow = 60 * 60 * 1000;
const pageSize = 20;

// requireUser has already resolved the session from the cookie. Never take
// the administrator identity from the request body, path or account header.
adminRoutes.use('*', secureTransport, async (c, next) => {
  const account = c.get('account');
  if (!isAdmin(c, await accountScope(account.id))) return c.json({ error: 'Страница не найдена.' }, 404);
  const now = Date.now();
  if (!account.authenticatedAt || account.authenticatedAt > now || account.authenticatedAt + accessWindow <= now) {
    return c.json({ error: 'Для доступа к панели выйдите из аккаунта и войдите снова. Доступ действует час после входа.' }, 403);
  }
  await next();
});
adminRoutes.use('*', bodyLimit({ maxSize: 4096, onError: c => c.json({ error: 'Слишком большой запрос.' }, 413) }));

adminRoutes.get('/overview', async c => {
  const now = Date.now();
  const totals = await c.env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM users WHERE id <> ?1) AS users,
    (SELECT COUNT(*) FROM decks WHERE owner_id <> ?1) AS decks,
    (SELECT COUNT(*) FROM study_groups WHERE owner_id <> ?1) AS groups,
    COUNT(DISTINCT learner_id) AS learners, COUNT(*) AS workouts
    FROM (
      SELECT learner_id FROM study_activity WHERE completed_at BETWEEN ?2 AND ?3
      UNION ALL
      SELECT learner_id FROM study_runs WHERE completed_at BETWEEN ?2 AND ?3
    ) WHERE learner_id <> ?1`).bind(retiredAccountId, now - 7 * 86400000, now)
    .first<Omit<AdminOverview, 'remainingMs'>>();
  if (!totals) return c.json({ error: 'Не удалось загрузить статистику.' }, 503);
  const remainingMs = c.get('account').authenticatedAt! + accessWindow - Date.now();
  return c.json({ ...totals, remainingMs } satisfies AdminOverview);
});

// Keep email searches and user identifiers out of request URLs and access logs.
adminRoutes.post('/users', async c => {
  const input = await readJson(c) as { email?: unknown; page?: unknown } | null;
  const page = input?.page;
  if (typeof input?.email !== 'string' || input.email.length > 254 || typeof page !== 'number' ||
      !Number.isInteger(page) || page < 1 || page > 100000) {
    return c.json({ error: 'Проверьте поисковый запрос и номер страницы.' }, 400);
  }
  const { results } = await c.env.DB.prepare(`SELECT u.id, COALESCE(u.display_name, u.name) AS name, u.email, u.registered_at AS registeredAt,
    CASE WHEN u.password_hash IS NULL THEN 'google' ELSE 'password' END AS provider,
    (u.password_hash IS NULL OR u.email_verified_at IS NOT NULL) AS verified,
    (SELECT COUNT(*) FROM decks WHERE owner_id = u.id) AS decks,
    (SELECT COUNT(*) FROM sessions WHERE user_id = u.id AND expires_at > ?1) AS sessions
    FROM users u WHERE u.id <> ?2 AND (?3 = '' OR instr(lower(u.email), ?3) > 0)
    ORDER BY u.registered_at DESC, u.id LIMIT ?4 OFFSET ?5`)
    .bind(Date.now(), retiredAccountId, input.email.trim().toLowerCase(), pageSize + 1, (page - 1) * pageSize)
    .all<Omit<AdminUser, 'self' | 'verified'> & { verified: number }>();
  const users = results.slice(0, pageSize).map(row => ({
    ...row, verified: Boolean(row.verified), self: row.id === c.get('userId'),
  }));
  return c.json({ users, hasMore: results.length > pageSize } satisfies AdminUsers);
});

adminRoutes.post('/revoke-sessions', async c => {
  const input = await readJson(c) as { id?: unknown } | null;
  const id = input?.id;
  const admin = c.get('account');
  if (typeof id !== 'string' || !id || id.length > 255 || id === retiredAccountId || id === admin.id) {
    return c.json({ error: 'Выберите другой аккаунт.' }, 400);
  }
  const now = Date.now();
  // Recheck the administrator session atomically with the write.
  const result = await c.env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND expires_at > ?
    AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND user_id = ? AND expires_at > ? AND authenticated_at > ?)`)
    .bind(id, now, admin.sessionHash, admin.id, now, now - accessWindow).run();
  if (!result.meta.changes) return c.json({ error: 'Нет доступных сеансов. Обновите список.' }, 409);
  return c.json({ revoked: result.meta.changes });
});
