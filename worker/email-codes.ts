import { randomInt } from 'node:crypto';
import type { RequestContext } from './context';
import { hashToken, loopbackHost, randomToken, throttle } from './context';

type Purpose = 'register' | 'verify' | 'reset';
const subjects = {
  register: 'Регистрация в Cardly',
  verify: 'Подтверждение почты в Cardly',
  reset: 'Сброс пароля в Cardly',
};
const lifetime = 10 * 60_000;
const cooldown = 60_000;

export function mailMode(c: RequestContext) {
  const { RESEND_API_KEY, CARDLY_EMAIL_FROM } = c.env;
  if (RESEND_API_KEY && CARDLY_EMAIL_FROM) return 'email';
  if (RESEND_API_KEY || CARDLY_EMAIL_FROM) return 'unavailable';
  return c.env.CARDLY_LOCAL_MAIL === 'enabled' && loopbackHost(new URL(c.req.url).hostname) ? 'local' : 'off';
}

async function deliver(c: RequestContext, purpose: Purpose, email: string, code: string) {
  if (mailMode(c) === 'local') {
    console.info('[Cardly local]', subjects[purpose], email, code);
    return true;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + c.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: c.env.CARDLY_EMAIL_FROM, to: [email], subject: subjects[purpose],
        text: subjects[purpose] + '\n\nВаш одноразовый код — ' + code +
          '\n\nВведите его в Cardly в течение 10 минут. Никому не сообщайте код. Если вы не запрашивали его, проигнорируйте письмо.',
      }),
    });
    if (response.ok) return true;
    console.warn('Cardly email delivery failed', response.status);
  } catch {
    console.warn('Cardly email service unavailable');
  }
  return false;
}

function codeKey(purpose: Purpose, email: string) {
  return hashToken('cardly-code:' + purpose + ':' + email);
}

export async function issueCode(c: RequestContext, purpose: Purpose, email: string, userId?: string) {
  const mode = mailMode(c);
  if (mode === 'off' || mode === 'unavailable') return c.json({ error: 'Отправка писем пока недоступна.' }, 503);
  const denied = await throttle(c, 'mail', email);
  if (denied) return denied;
  const db = c.env.DB;
  const now = Date.now();
  const key = await codeKey(purpose, email);
  const challenge = randomToken();
  const code = String(randomInt(100_000_000)).padStart(8, '0');
  const [challengeHash, codeHash] = await Promise.all([hashToken(challenge), hashToken(challenge + ':' + code)]);

  // Reserve an identical challenge even for an unknown address. Only a verified
  // password account can receive and redeem a recovery code.
  if (purpose === 'reset') {
    const account = await db.prepare(`SELECT id FROM users WHERE email = ? COLLATE NOCASE
      AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL`).bind(email).first<{ id: string }>();
    userId = account?.id;
  }
  const [, issued] = await db.batch([
    db.prepare('DELETE FROM auth_codes WHERE key_hash IN (SELECT key_hash FROM auth_codes WHERE expires_at <= ? LIMIT 50)').bind(now),
    db.prepare(`INSERT INTO auth_codes (key_hash, user_id, challenge_hash, code_hash, issued_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (key_hash) DO UPDATE SET
        user_id = excluded.user_id, challenge_hash = excluded.challenge_hash, code_hash = excluded.code_hash,
        issued_at = excluded.issued_at, expires_at = excluded.expires_at, attempts = 0
      WHERE auth_codes.issued_at <= ?`).bind(key, userId ?? null, challengeHash, codeHash, now, now + lifetime, now - cooldown),
  ]);
  if (!issued.meta.changes) {
    const previous = await db.prepare('SELECT issued_at FROM auth_codes WHERE key_hash = ?')
      .bind(key).first<{ issued_at: number }>();
    const seconds = Math.max(1, Math.ceil(((previous?.issued_at ?? now) + cooldown - Date.now()) / 1000));
    c.header('Retry-After', String(seconds));
    return c.json({ error: 'Код можно запросить повторно через ' + seconds + ' с.' }, 429);
  }

  const discard = () => db.prepare('DELETE FROM auth_codes WHERE key_hash = ? AND challenge_hash = ?').bind(key, challengeHash).run();
  if (mode === 'email') {
    const quota = await db.prepare(`INSERT INTO auth_mail_quota (id, day, uses) VALUES (1, ?, 1)
      ON CONFLICT (id) DO UPDATE SET day = excluded.day,
      uses = CASE WHEN day = excluded.day THEN uses + 1 ELSE 1 END
      WHERE day < excluded.day OR uses < 80`).bind(Math.floor(now / 86_400_000)).run();
    if (!quota.meta.changes) {
      await discard();
      return c.json({ error: 'Дневной лимит писем исчерпан. Попробуйте завтра.' }, 429);
    }
  }

  if (purpose === 'reset') {
    // Do not let delivery time or a provider error reveal whether the account exists.
    if (userId) c.executionCtx.waitUntil(deliver(c, purpose, email, code));
  } else if (!await deliver(c, purpose, email, code)) {
    await discard();
    return c.json({ error: 'Не удалось отправить код. Проверьте адрес и повторите попытку.' }, 502);
  }
  return c.json({ challenge, retryAfter: cooldown / 1000 });
}

// Recheck this predicate inside the final write, including after slow scrypt work.
export const validCode = 'key_hash = ? AND challenge_hash = ? AND code_hash = ? AND expires_at > ? AND attempts < 5';

export async function checkCode(db: D1Database, purpose: Purpose, email: string, body: unknown) {
  const fields = body as { challenge?: unknown; code?: unknown } | null;
  if (typeof fields?.challenge !== 'string' || !/^[a-f0-9]{64}$/.test(fields.challenge) ||
      typeof fields.code !== 'string' || !/^\d{8}$/.test(fields.code)) return null;
  const [key, challenge, code] = await Promise.all([codeKey(purpose, email), hashToken(fields.challenge),
    hashToken(fields.challenge + ':' + fields.code)]);
  const params = () => [key, challenge, code, Date.now()];
  const [, match] = await db.batch([
    db.prepare(`UPDATE auth_codes SET attempts = attempts + 1 WHERE key_hash = ? AND challenge_hash = ?
      AND code_hash <> ? AND expires_at > ? AND attempts < 5`).bind(...params()),
    db.prepare('SELECT user_id FROM auth_codes WHERE ' + validCode).bind(...params()),
  ]);
  if (!match.results.length) return null;
  return {
    userId: (match.results[0] as { user_id: string | null }).user_id,
    params,
    consume: db.prepare('DELETE FROM auth_codes WHERE key_hash = ? AND challenge_hash = ?').bind(key, challenge),
  };
}
