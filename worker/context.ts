import type { Context } from 'hono';
import type { User } from '../src/model';
import type { ProfileSettings } from '../src/profile-settings';
import { allowAuthAttempt } from './password-auth';

export type Account = User & ProfileSettings & {
  id: string; hasPassword: number; verifiedAt: number | null; sessionHash: string; authenticatedAt: number | null;
};
export type Env = {
  Bindings: { DB: D1Database; CARDLY_VOICE?: string; IMAGES?: ImagesBinding; CARD_PHOTOS?: R2Bucket;
    GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; CARDLY_LOCAL_MAIL?: string;
    RESEND_API_KEY?: string; CARDLY_EMAIL_FROM?: string; CARDLY_ADMIN_ACCOUNT?: string;
    OPENAI_API_KEY?: string; SERPAPI_KEY?: string };
  Variables: { userId: string; account: Account; requestId: string };
};
export type RequestContext = Context<Env>;

export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function digest(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

export async function hashToken(token: string) {
  return Array.from(await digest(token), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function loopbackHost(hostname: string) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

export function readJson(c: RequestContext) {
  return c.req.json<unknown>().catch(() => null);
}

export async function throttle(c: RequestContext, action: Parameters<typeof allowAuthAttempt>[1], email: string) {
  const ip = c.req.header('CF-Connecting-IP') ?? '';
  const attempt = await allowAuthAttempt(c.env.DB, action, email, /^[a-f0-9:.]{3,45}$/i.test(ip) ? ip : 'unknown');
  if (attempt.allowed) return;
  c.header('Retry-After', String(attempt.retryAfter));
  const wait = attempt.retryAfter < 60 ? attempt.retryAfter + ' с' : Math.ceil(attempt.retryAfter / 60) + ' мин';
  return c.json({ error: 'Слишком много попыток. Повторите через ' + wait + '.' }, 429);
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}
