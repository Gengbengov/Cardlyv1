import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { deploy, deploymentUrl } from '../scripts/deploy.mjs';
import { checkSite } from '../scripts/check-live.mjs';
import { sqliteTest, workerApp } from './worker-fixture.mjs';

const accountId = 'a'.repeat(32);
const database = { name: 'cardly', uuid: '22000000-0000-4000-8000-000000000000' };
const address = 'https://cardly.test-account.workers.dev';
const event = { type: 'deploy', worker_name: 'cardly', version_id: 'test', targets: ['schedule: 0 22 * * *', address] };
const asset = '/assets/index-test.js';
const html = '<script src="' + asset + '"></script>';
const migrations = readdirSync(new URL('../migrations', import.meta.url)).filter(name => name.endsWith('.sql'));
const rows = names => JSON.stringify([{ success: true, results: names.map(name => ({ name })) }]);

function fixture(options = {}) {
  const calls = [];
  const messages = [];
  const files = new Set();
  let config;
  let exists = options.exists;
  let loggedIn = !options.login;
  function run(args, { env } = {}) {
    const command = args.join(' ');
    calls.push(command);
    if (command === 'whoami --json') return JSON.stringify({ loggedIn, accounts: options.accounts ?? [{ id: accountId }] });
    if (args[0] === 'login') {
      loggedIn = true;
      return;
    }
    if (!args.includes('--dry-run')) assert.equal(env.CLOUDFLARE_ACCOUNT_ID, accountId);
    if (command === 'r2 bucket list') {
      if (options.r2Error) throw new Error(options.r2Error);
      return options.bucket ? 'Listing buckets...\nname:     cardly-private-photos\ncreation_date:    2026' : 'Listing buckets...';
    }
    if (command.startsWith('r2 bucket create ')) return;
    if (command.startsWith('r2 bucket dev-url get ')) return options.publicBucket ? 'Public access is enabled.' : 'Public access via the r2.dev URL is disabled.';
    if (command.startsWith('r2 bucket domain list ')) return 'There are no custom domains connected to this bucket.';
    if (command === 'd1 list --json') return JSON.stringify(exists ? [database] : []);
    if (command === 'd1 create cardly --no-update-config') {
      exists = true;
      return;
    }
    assert.ok(args.includes('--config'));
    const file = args[args.indexOf('--config') + 1];
    files.add(file);
    config = JSON.parse(readFileSync(file, 'utf8'));
    if (args.includes('--dry-run')) return;
    assert.equal(config.account_id, accountId);
    assert.equal(config.d1_databases[0].database_id, database.uuid);
    if (command.startsWith('d1 execute cardly --remote')) {
      if (command.includes('sqlite_schema')) return rows(options.tables ?? ['_cf_KV']);
      return rows(options.pending ? migrations.slice(0, -1) : migrations);
    }
    if (command.startsWith('d1 migrations apply cardly --remote')) {
      if (options.fail) throw new Error('D1 failure');
      return;
    }
    if (command.startsWith('deploy --keep-vars')) {
      files.add(env.WRANGLER_OUTPUT_FILE_PATH);
      writeFileSync(env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify(event) + '\n');
      return;
    }
    assert.fail('Unexpected command ' + command);
  }
  return {
    calls, files, messages,
    get config() { return config; },
    release: args => deploy(args, { run, accountId: '', html, log: message => messages.push(message), verify: (url, script) => {
      assert.equal(url, address);
      assert.equal(script, asset);
      calls.push('verified');
    } }),
  };
}

test('first publication signs in, creates D1, applies migrations, and publishes without an R2 subscription', async () => {
  const app = fixture({ login: true, r2Error: 'Please enable R2 [code: 10042]' });
  const original = readFileSync('wrangler.jsonc', 'utf8');
  assert.equal(await app.release([]), address);
  assert.ok(app.calls.includes('login --device --browser=false'));
  assert.ok(app.calls.includes('d1 create cardly --no-update-config'));
  assert.equal(app.calls.some(c => c.startsWith('r2 bucket create')), false);
  assert.ok(app.calls.findIndex(c => c.startsWith('d1 migrations apply')) > app.calls.indexOf('d1 create cardly --no-update-config'));
  assert.equal(app.calls.at(-1), 'verified');
  assert.equal(app.messages.filter(line => line.includes(address)).length, 1);
  assert.equal(app.config.workers_dev, true);
  assert.equal(app.config.preview_urls, false);
  for (const field of ['images', 'r2_buckets', 'triggers']) assert.equal(app.config[field], undefined);
  for (const file of app.files) assert.equal(existsSync(file), false);
  assert.equal(readFileSync('wrangler.jsonc', 'utf8'), original);
});

test('redeploy uses the existing Cardly database and private photo storage', async () => {
  const app = fixture({ bucket: true, exists: true, tables: ['users', 'sessions', 'decks', 'study_runs', 'd1_migrations'] });
  await app.release([]);
  assert.equal(app.calls.some(c => c.includes(' create ')), false);
  assert.equal(app.config.images.binding, 'IMAGES');
  assert.equal(app.config.r2_buckets[0].binding, 'CARD_PHOTOS');
  assert.deepEqual(app.config.triggers.crons, ['0 22 * * *']);
});

test('R2 creation is opt-in, and access errors or public buckets stop deployment', async () => {
  const first = fixture();
  await first.release([]);
  assert.equal(first.calls.some(c => c.includes('r2 bucket create')), false);
  const enabled = fixture();
  await enabled.release(['--with-photos']);
  assert.ok(enabled.calls.includes('r2 bucket create cardly-private-photos --no-update-config'));
  for (const options of [{ publicBucket: true, bucket: true }, { r2Error: 'Network failure' }]) {
    const app = fixture(options);
    await assert.rejects(app.release([]), /закрытый бакет|Network failure/);
    assert.equal(app.calls.some(c => c.startsWith('deploy ')), false);
  }
});

test('failed or cancelled migrations and a non-Cardly database stop publication and remove temporary files', async () => {
  for (const options of [{ fail: true }, { pending: true }, { tables: ['other_app'] }]) {
    const app = fixture({ ...options, exists: true });
    await assert.rejects(app.release(['--without-photos']), /D1 failure|миграции D1|отличается от Cardly/);
    assert.equal(app.calls.some(c => c.startsWith('deploy ') || c.startsWith('r2 ')), false);
    if (options.tables) assert.equal(app.calls.some(c => c.includes('migrations apply')), false);
    for (const file of app.files) assert.equal(existsSync(file), false);
  }
});

test('dry run, migrations only, invalid flags and ambiguous accounts cannot silently publish', async () => {
  const dry = fixture();
  await dry.release(['--without-photos', '--dry-run']);
  assert.equal(dry.calls.length, 1);
  assert.match(dry.calls[0], /^deploy --dry-run/);
  assert.equal(dry.messages.length, 1);
  assert.match(dry.messages[0], /Пробная сборка без R2/);
  assert.ok(!dry.messages[0].includes('workers.dev'));
  assert.equal(dry.config.r2_buckets, undefined);
  const updates = fixture({ exists: true });
  await updates.release(['--migrate-only']);
  assert.ok(updates.calls.some(c => c.includes('migrations apply')));
  assert.ok(updates.calls.every(c => !c.startsWith('deploy ') && !c.startsWith('r2 ')));
  const accounts = fixture({ accounts: [{ id: accountId }, { id: 'b'.repeat(32) }] });
  await assert.rejects(accounts.release(['--typo']), /npm run deploy/);
  await assert.rejects(accounts.release([]), /CLOUDFLARE_ACCOUNT_ID/);
  assert.deepEqual(accounts.calls, ['whoami --json']);
});

test('only the confirmed workers.dev target of this Worker is accepted', () => {
  assert.equal(deploymentUrl('{}\n' + JSON.stringify(event), 'cardly'), address);
  for (const target of [address + '.example.com', 'http://cardly.test.workers.dev', 'https://something.test.workers.dev', address + '/path']) {
    assert.throws(() => deploymentUrl(JSON.stringify({ ...event, targets: [target] }), 'cardly'), /workers.dev/);
  }
  assert.throws(() => deploymentUrl(JSON.stringify({ ...event, version_id: null }), 'cardly'), /workers.dev/);
});

test('standalone checks distinguish DNS, TLS, timeouts and HTTP failures', async () => {
  for (const [code, expected] of [
    ['EAI_AGAIN', /GET \/ .*DNS.*EAI_AGAIN/],
    ['ENOTFOUND', /DNS.*ENOTFOUND/],
    ['ERR_TLS_CERT_ALTNAME_INVALID', /TLS.*ERR_TLS_CERT_ALTNAME_INVALID/],
    ['UND_ERR_CONNECT_TIMEOUT', /время ожидания/],
    ['ECONNRESET', /соединения.*ECONNRESET/],
  ]) {
    await assert.rejects(checkSite(address, undefined, async () => {
      throw new TypeError('fetch failed', { cause: { code } });
    }), expected);
  }
  await assert.rejects(checkSite(address, undefined, async () => new Response('', { status: 503 })), /HTTP 503/);
});

test('publication check loads the expected frontend and tests the real anonymous Hono API without creating an account', sqliteTest, async t => {
  const { request, db } = await workerApp(t);
  const fetchPage = async (url, opts) => {
    assert.equal(opts.redirect, 'error');
    assert.match(opts.headers['User-Agent'], /^Cardly-Release\//);
    assert.equal(opts.method ?? 'GET', 'GET');
    assert.equal(opts.headers.Cookie, undefined);
    const path = new URL(url).pathname;
    if (path === '/') return new Response(html);
    if (path === asset) return new Response('/* JS */', { headers: { 'Content-Type': 'application/javascript' } });
    return request(path.slice('/api'.length), { site: address });
  };
  assert.equal((await checkSite(address, asset, fetchPage)).mail, 'off');
  assert.equal((await checkSite(address, undefined, fetchPage)).user, null);
  assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 0);
  await assert.rejects(checkSite(address, '/assets/index-previous.js', fetchPage), /страница/);
  await assert.rejects(checkSite(address, asset, (url, opts) => url.endsWith('/decks') ? Response.json([]) : fetchPage(url, opts)), /decks.*HTTP 200.*401/);
});
