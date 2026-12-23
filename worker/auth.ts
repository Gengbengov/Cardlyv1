import { isVoiceLibrary } from '../src/voice-files.mjs';
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { bodyLimit } from 'hono/body-limit';
import type { AccountDetails, Session } from '../src/model';
import { avatars, dailyGoals } from '../src/profile-settings';
import type { Learner } from '../src/profile-settings';
import { digest, randomToken, readJson, throttle } from './context';
import type { Env, RequestContext } from './context';
import { checkCode, issueCode, mailMode, validCode } from './email-codes';
import { clearLoginLimit, hashPassword, readCredentials, readEmail, readPassword, readPasswordKey, strongPassword, validName, verifyPassword } from './password-auth';
import { accountScope, cookieOptions, isAdmin, logout, readSession, requireUser, retiredAccountId, secureTransport, startSession } from './sessions';

const app = new Hono<Env>();
export { app as authRoutes };
const callbackPath = '/api/auth/google/callback';
const passwordHint = 'Выберите пароль из 15–128 символов. Подойдёт длинная фраза из нескольких слов.';
const invalidCode = 'Код неверный или устарел. Проверьте его или запросите новый.';
const loginFailed = 'Неверная почта или пароль.';

function configured(c: RequestContext) {
  return Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
}

const passwordBodyLimit = bodyLimit({
  maxSize: 4096,
  onError: (c) => c.json({ error: 'Данные для входа слишком длинные.' }, 413),
});

app.use('/auth/*', secureTransport, passwordBodyLimit);
app.use('/account/*', secureTransport, passwordBodyLimit, requireUser);

app.get('/session', async (c) => {
  const account = await readSession(c);
  const user = account ? { name: account.name, email: account.email } : null;
  const draftScope = account ? await accountScope(account.id) : null;
  const mail = mailMode(c);
  const verificationPending = Boolean(account?.hasPassword && account.verifiedAt === null && (mail === 'local' || mail === 'email'));
  return c.json({ user, draftScope, mail, verificationPending, googleEnabled: configured(c),
    ...(account && { profile: { avatar: account.avatar, dailyGoal: account.dailyGoal, registeredAt: account.registeredAt } }),
    ...(isAdmin(c, draftScope) && { isAdmin: true }),
    voiceLibrary: isVoiceLibrary(c.env.CARDLY_VOICE) ? c.env.CARDLY_VOICE : null,
    photoUploads: Boolean(user && c.env.IMAGES && c.env.CARD_PHOTOS),
    imageAI: Boolean(user && c.env.OPENAI_API_KEY), googleImages: Boolean(user && c.env.SERPAPI_KEY) } satisfies Session);
});

app.post('/auth/:action{registration-code|forgot-password}', async (c) => {
  const body = await readJson(c) as { email?: unknown } | null;
  const email = readEmail(body?.email);
  if (!email) return c.json({ error: 'Проверьте адрес почты.' }, 400);
  return issueCode(c, c.req.param('action') === 'registration-code' ? 'register' : 'reset', email);
});

app.post('/auth/register', async (c) => {
  const body = await readJson(c);
  const credentials = readCredentials(body);
  if (!credentials) return c.json({ error: 'Проверьте адрес почты и пароль.' }, 400);
  const { email, password, name } = credentials;
  if (!validName(name)) return c.json({ error: 'Введите имя длиной до 80 символов.' }, 400);
  if (!strongPassword(password, email)) return c.json({ error: passwordHint }, 400);
  const mode = mailMode(c);
  if (mode === 'unavailable') return c.json({ error: 'Регистрация по почте временно недоступна.' }, 503);
  const db = c.env.DB;
  const proof = mode === 'off' ? null : await checkCode(db, 'register', email, body);
  if (mode !== 'off' && !proof) return c.json({ error: invalidCode }, 400);
  const denied = await throttle(c, 'register', email);
  if (denied) return denied;
  const id = 'password-' + crypto.randomUUID();
  const encoded = await hashPassword(password, credentials.passwordKey);
  const now = Date.now();
  const insert = db.prepare(`INSERT INTO users (id, email, name, password_hash, email_verified_at, registered_at)
    SELECT ?, ?, ?, ?, ?, ? WHERE ${proof ? 'EXISTS (SELECT 1 FROM auth_codes WHERE ' + validCode + ')' : '1'}
    ON CONFLICT DO NOTHING`).bind(id, email, name, encoded, proof ? now : null, now, ...(proof?.params() ?? []));
  const created = await startSession(c, id, encoded, proof ? [insert, proof.consume] : [insert]);
  if (!created) return c.json({ error: 'Не удалось создать аккаунт. Попробуйте войти или запросить новый код.' }, 409);
  return c.json({ ok: true }, 201);
});

app.post('/auth/login', async (c) => {
  const credentials = readCredentials(await readJson(c));
  if (!credentials) return c.json({ error: 'Проверьте адрес почты и пароль.' }, 400);
  const { email, password } = credentials;
  const denied = await throttle(c, 'login', email);
  if (denied) return denied;
  const account = await c.env.DB.prepare(`SELECT id, password_hash FROM users
    WHERE email = ? COLLATE NOCASE AND password_hash IS NOT NULL`).bind(email).first<{ id: string; password_hash: string }>();
  const valid = await verifyPassword(password, account?.password_hash ?? null, credentials.passwordKey);
  if (!account || !valid || !await startSession(c, account.id, account.password_hash)) {
    return c.json({ error: loginFailed }, 401);
  }
  return c.json({ ok: true });
});

app.post('/auth/reset-password', async (c) => {
  const body = await readJson(c) as { email?: unknown; newPassword?: unknown; passwordKey?: unknown } | null;
  const email = readEmail(body?.email);
  const password = readPassword(body?.newPassword);
  const key = readPasswordKey(body?.passwordKey);
  if (key === null) return c.json({ error: 'Обновите страницу и повторите сброс пароля.' }, 400);
  if (!email) return c.json({ error: 'Проверьте адрес почты.' }, 400);
  if (!password || !strongPassword(password, email)) return c.json({ error: passwordHint }, 400);
  const db = c.env.DB;
  const proof = await checkCode(db, 'reset', email, body);
  if (!proof?.userId) return c.json({ error: invalidCode }, 400);
  const encoded = await hashPassword(password, key);
  const clearLimit = await clearLoginLimit(db, email, proof.userId, encoded);
  const [updated] = await db.batch([
    db.prepare(`UPDATE users SET password_hash = ?
      WHERE id = ? AND email = ? COLLATE NOCASE AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL
      AND EXISTS (SELECT 1 FROM auth_codes WHERE user_id = users.id AND ${validCode})`)
      .bind(encoded, proof.userId, email, ...proof.params()),
    clearLimit,
  ]);
  if (!updated.meta.changes) return c.json({ error: invalidCode }, 400);
  return c.json({ ok: true });
});

app.post('/auth/logout', logout);

app.get('/account', async (c) => {
  const user = c.get('account');
  const provider = user.hasPassword ? 'password' : 'google';
  const { results } = await c.env.DB.prepare(`SELECT public_id AS id, token_hash = ? AS current,
    device, expires_at AS expiresAt FROM sessions WHERE user_id = ? AND expires_at > ?
    ORDER BY current DESC, expires_at DESC`).bind(user.sessionHash, user.id, Date.now())
    .all<{ id: string; current: number; device: string | null; expiresAt: number }>();
  return c.json({
    provider, emailVerified: provider === 'google' || user.verifiedAt !== null,
    sessions: results.map((session) => ({ ...session, current: Boolean(session.current) })),
  } satisfies AccountDetails);
});

app.patch('/account/profile', async (c) => {
  const body = await readJson(c);
  if (!body || typeof body !== 'object' || !Object.keys(body).length ||
      Object.keys(body).some(key => !['name', 'avatar', 'dailyGoal'].includes(key))) {
    return c.json({ error: 'Проверьте настройки профиля.' }, 400);
  }
  const { name, avatar, dailyGoal } = body as Record<string, unknown>;
  const displayName = typeof name === 'string' ? name.trim().normalize('NFC') : '';
  if (name !== undefined && !validName(displayName)) return c.json({ error: 'Введите имя длиной до 80 символов.' }, 400);
  if (avatar !== undefined && (typeof avatar !== 'string' || !Object.hasOwn(avatars, avatar))) {
    return c.json({ error: 'Выберите аватар из списка.' }, 400);
  }
  if (dailyGoal !== undefined && (typeof dailyGoal !== 'number' || !dailyGoals.includes(dailyGoal))) {
    return c.json({ error: 'Выберите дневную цель из списка.' }, 400);
  }
  // Update only the submitted fields so editing the daily goal in a second
  // tab cannot undo a name or avatar change.
  const saved = await c.env.DB.prepare(`UPDATE users SET display_name = COALESCE(?2, display_name),
    avatar = COALESCE(?3, avatar), daily_goal = COALESCE(?4, daily_goal)
    WHERE id = ?1 RETURNING COALESCE(display_name, name) AS name, avatar, daily_goal AS dailyGoal, registered_at AS registeredAt`)
    .bind(c.get('userId'), displayName || null, avatar ?? null, dailyGoal ?? null).first<Learner>();
  if (!saved) return c.json({ error: 'Войдите в аккаунт.' }, 401);
  return c.json(saved);
});

app.delete('/account/sessions/:id', async (c) => {
  const user = c.get('account');
  const id = c.req.param('id');
  const result = await c.env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?
    AND (? = 'others' OR public_id = ?)`).bind(user.id, user.sessionHash, id, id).run();
  if (id !== 'others' && !result.meta.changes) return c.json({ error: 'Сеанс не найден.' }, 404);
  return c.json({ ok: true });
});

app.post('/account/verification-code', async (c) => {
  const user = c.get('account');
  if (!user.hasPassword || user.verifiedAt !== null) return c.json({ error: 'Подтверждение почты не требуется.' }, 409);
  return issueCode(c, 'verify', user.email, user.id);
});

app.post('/account/verify-email', async (c) => {
  const user = c.get('account');
  if (!user.hasPassword || user.verifiedAt !== null) return c.json({ error: 'Подтверждение почты не требуется.' }, 409);
  const db = c.env.DB;
  const proof = await checkCode(db, 'verify', user.email, await readJson(c));
  if (!proof || proof.userId !== user.id) return c.json({ error: invalidCode }, 400);
  const [updated] = await db.batch([
    db.prepare(`UPDATE users SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL
      AND EXISTS (SELECT 1 FROM auth_codes WHERE user_id = users.id AND ${validCode})`)
      .bind(Date.now(), user.id, ...proof.params()),
    proof.consume,
  ]);
  if (!updated.meta.changes) return c.json({ error: invalidCode }, 400);
  return c.json({ ok: true });
});

app.post('/account/password', async (c) => {
  const user = c.get('account');
  if (!user.hasPassword) return c.json({ error: 'Этот аккаунт не использует пароль Cardly.' }, 403);
  const body = await readJson(c) as Record<string, unknown> | null;
  const key = readPasswordKey(body?.passwordKey);
  const currentKey = readPasswordKey(body?.currentPasswordKey);
  if (key === null || currentKey === null || Boolean(key) !== Boolean(currentKey)) {
    return c.json({ error: 'Обновите страницу и повторите смену пароля.' }, 400);
  }
  const current = readPassword(body?.currentPassword);
  const password = readPassword(body?.newPassword);
  if (!current) return c.json({ error: 'Введите текущий пароль.' }, 400);
  if (!password || !strongPassword(password, user.email)) return c.json({ error: passwordHint }, 400);
  if (current === password) return c.json({ error: 'Новый пароль должен отличаться от текущего.' }, 400);
  const denied = await throttle(c, 'change', user.email);
  if (denied) return denied;
  const db = c.env.DB;
  const account = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>();
  if (!account || !await verifyPassword(current, account.password_hash, currentKey)) return c.json({ error: 'Неверный текущий пароль.' }, 400);
  const encoded = await hashPassword(password, key);
  const update = db.prepare(`UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?
    AND EXISTS (SELECT 1 FROM sessions WHERE user_id = users.id AND token_hash = ? AND expires_at > ?)`)
    .bind(encoded, user.id, account.password_hash, user.sessionHash, Date.now());
  if (!await startSession(c, user.id, encoded, [update])) return c.json({ error: 'Войдите в аккаунт заново.' }, 401);
  return c.json({ ok: true });
});

app.get('/auth/google', async (c) => {
  const state = randomToken();
  const verifier = randomToken();
  const mode = c.req.query('mode') === 'register' ? 'register' : 'login';
  const invite = c.req.query('invite') ?? '';
  const returnInvite = /^[a-f0-9]{64}$/.test(invite) ? invite : '';
  if (!configured(c)) return c.redirect('/?auth=configuration' + (returnInvite ? '#/join/' + returnInvite : ''));
  setCookie(c, 'cardly_oauth', `${state}.${verifier}.${mode}.${returnInvite}`, { ...cookieOptions(c), maxAge: 600, path: callbackPath });
  const challenge = btoa(String.fromCharCode(...await digest(verifier))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID!,
    redirect_uri: new URL(callbackPath, c.req.url).href,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return c.redirect(url.href);
});

app.get('/auth/google/callback', async (c) => {
  const [state, verifier, mode, invite] = (getCookie(c, 'cardly_oauth') ?? '').split('.');
  deleteCookie(c, 'cardly_oauth', { ...cookieOptions(c), path: callbackPath });
  const code = c.req.query('code');
  const destination = invite && /^[a-f0-9]{64}$/.test(invite) ? `#/join/${invite}` : '';
  if (!configured(c) || !code || !/^[a-f0-9]{64}$/.test(state) ||
      !/^[a-f0-9]{64}$/.test(verifier) || (mode !== 'register' && mode !== 'login') || state !== c.req.query('state')) {
    return c.redirect(`/?auth=cancelled${destination}`);
  }

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(8000), redirect: 'error',
      body: new URLSearchParams({
        client_id: c.env.GOOGLE_CLIENT_ID!,
        client_secret: c.env.GOOGLE_CLIENT_SECRET!,
        code,
        code_verifier: verifier,
        redirect_uri: new URL(callbackPath, c.req.url).href,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenResponse.ok) return c.redirect(`/?auth=provider${destination}`);
    const token = await tokenResponse.json() as { access_token?: string };
    if (!token.access_token) return c.redirect(`/?auth=provider${destination}`);

    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      signal: AbortSignal.timeout(8000), redirect: 'error',
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!profileResponse.ok) return c.redirect(`/?auth=provider${destination}`);
    const profile = await profileResponse.json() as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (typeof profile.sub !== 'string' || !profile.sub || profile.sub.length > 255 ||
        profile.sub === retiredAccountId || profile.sub.startsWith('password-') ||
        typeof profile.email !== 'string' || !profile.email || profile.email_verified !== true) {
      return c.redirect(`/?auth=provider${destination}`);
    }

    const db = c.env.DB;
    if (mode === 'register') {
      await db.prepare('INSERT INTO users (id, email, name, registered_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING')
        .bind(profile.sub, profile.email, profile.name || profile.email, Date.now()).run();
    }
    // The provider subject is stable even if the user changes their Google address.
    await db.prepare(`UPDATE users SET email = ?, name = ? WHERE id = ? AND password_hash IS NULL
      AND (email <> ? OR name <> ?)`).bind(profile.email, profile.name || profile.email, profile.sub,
      profile.email, profile.name || profile.email).run();
    if (!await startSession(c, profile.sub)) return c.redirect(`/?auth=missing${destination}`);
    return c.redirect('/' + destination);
  } catch {
    return c.redirect(`/?auth=provider${destination}`);
  }
});
