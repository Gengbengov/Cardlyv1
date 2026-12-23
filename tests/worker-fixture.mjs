import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { loadModule } from './load-module.mjs';

const sqlite = process.getBuiltinModule('node:sqlite');
export const sqliteTest = { skip: !sqlite && 'Requires node:sqlite' };
const origin = 'https://cardly.test';

let worker;
function loadWorker() {
  worker ??= loadModule('worker/index.ts').then(({ default: app }) => app);
  return worker;
}

export async function workerApp(t, beforeMigration) {
  const db = new sqlite.DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrations = new URL('../migrations/', import.meta.url);
  const files = (await readdir(migrations)).sort();
  for (const file of files) {
    beforeMigration?.(db, file);
    db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }

  const DB = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return { bind(...values) {
        // SQLite treats numbered parameters as named, D1 binds them in order.
        const args = sql.includes('?1') ? [Object.fromEntries(values.map((v, i) => [i + 1, v]))] : values;
        return {
          execute: () => /^\s*SELECT\b|\bRETURNING\b/i.test(sql) ? { results: statement.all(...args) } : { meta: statement.run(...args) },
          first: () => statement.get(...args),
          run: () => ({ meta: statement.run(...args) }),
          all: () => ({ results: statement.all(...args) }),
        };
      } };
    },
    batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.execute());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const app = await loadWorker();
  async function request(path, { method = 'GET', body, cookie, site = origin, headers = {}, env = {} } = {}) {
    const background = [];
    const response = await app.request(site + '/api' + path, {
      method,
      headers: { Origin: site, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, { DB, ...env }, { waitUntil: task => background.push(task) });
    await Promise.all(background);
    return response;
  }
  return { db, request };
}

export function sessionCookie(response) {
  const header = response.headers.get('Set-Cookie');
  assert.match(header, /^cardly_session=[a-f0-9]{64};/);
  assert.match(header, /;\s*HttpOnly/i);
  assert.match(header, /;\s*SameSite=Lax/i);
  return header.split(';')[0];
}
