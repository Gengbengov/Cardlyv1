import { Buffer } from 'node:buffer';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const legacyOptions = { N: 32_768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
// Only after the browser's PBKDF2 stage. Never use these settings on a
// standalone password, including when an old client omits the second input.
const postHashOptions = { N: 1024, r: 8, p: 1, maxmem: 4 * 1024 * 1024 };
const hashLength = 32;
const storedHash = /^(scrypt-v1|pbkdf2-scrypt-v2)\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const commonPasswords = new Set([
  '123456789012345', '1234567890123456', '0123456789012345', '123456789123456789',
  'passwordpassword', 'password123456789', 'qwertyuiopasdfgh', 'qwertyuiopasdfghjkl',
]);

export function readEmail(email: unknown) {
  if (typeof email !== 'string' || email.length > 320) return null;
  const address = email.trim().toLowerCase();
  const localPart = address.split('@', 1)[0];
  if (address.length > 254 || localPart.length > 64 || !emailPattern.test(address) ||
    localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) return null;
  return address;
}

export function readPassword(password: unknown) {
  if (typeof password !== 'string' || password.length > 256) return null;
  const normalizedPassword = password.normalize('NFC');
  if ([...normalizedPassword].length > 128 || !normalizedPassword.length ||
    /[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(normalizedPassword)) return null;
  return normalizedPassword;
}

export function readCredentials(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const fields = value as Record<string, unknown>;
  const email = readEmail(fields.email);
  const password = readPassword(fields.password);
  const passwordKey = readPasswordKey(fields.passwordKey);
  if (!email || !password || passwordKey === null) return null;
  return { email, password, passwordKey, name: typeof fields.name === 'string' ? fields.name.trim().normalize('NFC') : '' };
}

export function readPasswordKey(value: unknown) {
  if (value === undefined) return undefined; // Legacy application.
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export function validName(name: string) {
  return Boolean(name.length && [...name].length <= 80 && !/[\x00-\x1f\x7f]/.test(name));
}

export function strongPassword(password: string, email: string) {
  const comparison = password.toLowerCase();
  return [...password].length >= 15 && !commonPasswords.has(comparison) && !/^(.)\1*$/su.test(password) &&
    comparison !== email && comparison !== email.split('@', 1)[0];
}

function derivePassword(password: string, salt: Buffer, passwordKey?: string) {
  // Bind both inputs. The browser key alone cannot authenticate, and the
  // plaintext is still subject to the same server-side password policy.
  const material = passwordKey ? password + '\0' + passwordKey : password;
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(material, salt, hashLength, passwordKey ? postHashOptions : legacyOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string, passwordKey?: string) {
  const salt = randomBytes(16);
  const key = await derivePassword(password, salt, passwordKey);
  return [passwordKey ? 'pbkdf2-scrypt-v2' : 'scrypt-v1', salt.toString('hex'), key.toString('hex')].join('$');
}

export async function verifyPassword(password: string, encoded: string | null, passwordKey?: string) {
  const hash = encoded?.match(storedHash);
  const salt = hash ? Buffer.from(hash[2], 'hex') : Buffer.alloc(16);
  const expected = hash ? Buffer.from(hash[3], 'hex') : Buffer.alloc(hashLength);
  // The stored version chooses the algorithm. Missing accounts still run a
  // dummy derivation, matching the request format.
  const legacy = hash ? hash[1] === 'scrypt-v1' : !passwordKey;
  const actual = await derivePassword(password, salt, legacy ? undefined : passwordKey ?? '0'.repeat(64));
  return timingSafeEqual(expected, actual) && Boolean(hash && (legacy || passwordKey));
}

const windowMs = 15 * 60 * 1000;

const limits = {
  login: { ip: 60, email: 8 },
  register: { ip: 12, email: 5 },
  change: { ip: 20, email: 5 },
  mail: { ip: 12, email: 4 },
};

export async function allowAuthAttempt(db: D1Database, action: keyof typeof limits, email: string, ip: string) {
  const now = Date.now();
  const window = Math.floor(now / windowMs);
  const retryAfter = Math.ceil(((window + 1) * windowMs - now) / 1000);
  const [ipKey, emailKey] = await Promise.all([authKey(action, 'ip', ip), authKey(action, 'email', email)]);
  const [byIp] = await db.batch([
    authAttempt(db, ipKey, window, limits[action].ip),
    db.prepare('DELETE FROM auth_attempts WHERE key_hash IN (SELECT key_hash FROM auth_attempts WHERE window < ? LIMIT 50)')
      .bind(window - 1),
  ]);
  if (!byIp.meta.changes) return { allowed: false, retryAfter };
  const byEmail = await authAttempt(db, emailKey, window, limits[action].email).run();
  return { allowed: Boolean(byEmail.meta.changes), retryAfter };
}

async function authKey(action: string, kind: string, value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${action}:${kind}:${value}`));
  return Buffer.from(hash).toString('hex');
}

// Run directly after the reset in the same D1 batch. Only the newly stored
// password revision can clear this address's failed logins. Keep the IP limit.
export async function clearLoginLimit(db: D1Database, email: string, userId: string, passwordHash: string) {
  const key = await authKey('login', 'email', email);
  return db.prepare(`DELETE FROM auth_attempts WHERE key_hash = ?
    AND EXISTS (SELECT 1 FROM users WHERE id = ? AND password_hash = ?)`).bind(key, userId, passwordHash);
}

function authAttempt(db: D1Database, key: string, window: number, limit: number) {
  return db.prepare(`INSERT INTO auth_attempts (key_hash, window, uses) VALUES (?, ?, 1)
    ON CONFLICT (key_hash) DO UPDATE SET window = excluded.window,
      uses = CASE WHEN auth_attempts.window = excluded.window THEN auth_attempts.uses + 1 ELSE 1 END
    WHERE auth_attempts.window < excluded.window OR
      (auth_attempts.window = excluded.window AND auth_attempts.uses < ?)`).bind(key, window, limit);
}
