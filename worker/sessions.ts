import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { hashToken, loopbackHost, randomToken } from './context';
import type { Account, RequestContext } from './context';

const sessionLifetime = 60 * 60 * 24 * 30;
// Older databases can still contain sessions for the retired shared account.
export const retiredAccountId = 'local-development';

export function cookieOptions(c: RequestContext) {
  return { httpOnly: true, sameSite: 'Lax' as const, secure: new URL(c.req.url).protocol === 'https:', path: '/' };
}

export function accountScope(id: string) {
  return hashToken('cardly-drafts:' + id);
}

export function isAdmin(c: RequestContext, scope: string | null) {
  return !!scope && scope === c.env.CARDLY_ADMIN_ACCOUNT?.trim();
}

export async function secureTransport(c: RequestContext, next: () => Promise<void>) {
  const url = new URL(c.req.url);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopbackHost(url.hostname))) {
    return c.json({ error: 'Для входа откройте Cardly по HTTPS.' }, 403);
  }
  await next();
}

export async function readSession(c: RequestContext) {
  const token = getCookie(c, 'cardly_session');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const account = await c.env.DB.prepare(`SELECT u.id, COALESCE(u.display_name, u.name) AS name, u.email,
    u.avatar, u.daily_goal AS dailyGoal, u.registered_at AS registeredAt, u.password_hash IS NOT NULL AS hasPassword,
    u.email_verified_at AS verifiedAt, s.token_hash AS sessionHash, s.authenticated_at AS authenticatedAt
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await hashToken(token), Date.now()).first<Account>();
  return account?.id === retiredAccountId ? null : account;
}

export async function requireUser(c: RequestContext, next: () => Promise<void>) {
  const user = await readSession(c);
  if (!user) return c.json({ error: 'Войдите в аккаунт.' }, 401);
  const scope = c.req.header('X-Cardly-Account');
  if (scope && scope !== await accountScope(user.id)) return c.json({ error: 'Аккаунт изменился. Обновите страницу.' }, 401);
  c.set('userId', user.id);
  c.set('account', user);
  await next();
}

// Keep only a coarse display label. Authentication never depends on this hint.
function deviceName(agent: string) {
  const browser = /Edg[AiOS]*\//.test(agent) ? 'Edge' : /Firefox|FxiOS/.test(agent) ? 'Firefox'
    : /Chrome|CriOS/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'Браузер';
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS'
    : /Windows/.test(agent) ? 'Windows' : /Macintosh/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? browser + ' · ' + system : browser;
}

export async function startSession(c: RequestContext, userId: string, passwordHash: string | null = null,
  accountWrites: D1PreparedStatement[] = []) {
  const db = c.env.DB;
  const token = randomToken();
  const oldToken = getCookie(c, 'cardly_session');
  const hash = await hashToken(token);
  const now = Date.now();
  // Create or update the account and its session in one D1 transaction.
  // Recheck the exact password revision so an in-flight login cannot outlive a reset.
  const statements = [
    ...accountWrites,
    db.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at <= ? LIMIT 25)').bind(now),
    db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at, public_id, device, authenticated_at)
      SELECT ?, id, ?, ?, ?, ? FROM users WHERE id = ? AND password_hash IS ?`)
      .bind(hash, now + sessionLifetime * 1000, crypto.randomUUID(), deviceName(c.req.header('User-Agent') ?? ''), now, userId, passwordHash),
  ];
  if (oldToken) statements.push(db.prepare(`DELETE FROM sessions WHERE token_hash = ?
    AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)`).bind(await hashToken(oldToken), hash));
  const results = await db.batch(statements);
  if (!results[accountWrites.length + 1].meta.changes) return false;
  setCookie(c, 'cardly_session', token, { ...cookieOptions(c), maxAge: sessionLifetime });
  return true;
}

export async function logout(c: RequestContext) {
  const token = getCookie(c, 'cardly_session');
  const scope = c.req.header('X-Cardly-Account');
  if (scope) {
    const user = await readSession(c);
    if (user && scope !== await accountScope(user.id)) return c.json({ error: 'Аккаунт изменился. Обновите страницу.' }, 401);
  }
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hashToken(token)).run();
  deleteCookie(c, 'cardly_session', cookieOptions(c));
  return c.json({ ok: true });
}
