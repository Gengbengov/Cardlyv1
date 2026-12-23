import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { checkSpeechIndex, verifySite } from './check-live.mjs';
import { releaseVoice } from './voice-packs.mjs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const localId = '00000000-0000-0000-0000-000000000000';
const read = path => readFileSync(resolve(root, path), 'utf8');

function wrangler(args, { capture, env } = {}) {
  // File descriptors also work in terminals that cannot create subprocess pipes.
  const dir = capture && mkdtempSync(resolve(tmpdir(), 'cardly-wrangler-'));
  const fds = [];
  try {
    if (capture) {
      for (const name of ['out', 'err']) fds.push(openSync(resolve(dir, name), 'wx', 0o600));
    }
    const result = spawnSync(process.execPath, [resolve(root, 'node_modules/wrangler/bin/wrangler.js'), ...args], {
      cwd: root, stdio: capture ? ['inherit', ...fds] : 'inherit',
      env: { ...process.env, ...env, ...(capture && { NO_COLOR: '1' }) },
    });
    if (result.error) throw result.error;
    const output = capture && read(resolve(dir, 'out'));
    // Wrangler reports an unauthenticated whoami as JSON and exits with status 1.
    if (result.status === 1 && args[0] === 'whoami' && /"loggedIn":\s*false/.test(output)) return output;
    if (result.status !== 0) {
      const error = capture && read(resolve(dir, 'err')).trim();
      throw new Error(error || 'Не удалось выполнить wrangler ' + args.slice(0, 2).join(' '));
    }
    return output;
  } finally {
    for (const fd of fds) closeSync(fd);
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

function signIn(run, accountId, log) {
  const whoami = () => JSON.parse(run(['whoami', '--json'], { capture: true }));
  let user;
  try { user = whoami(); }
  catch (error) {
    // An expired OAuth login can be reported on stderr instead of as JSON.
    if (/Cloudflare auth server could not be reached/i.test(error.message))
      throw new Error('Wrangler не смог подключиться к Cloudflare для обновления входа. Повторите команду в терминале с доступом к сети.', { cause: error });
    if (!/auth token has expired and could not be refreshed, and the environment is non-interactive/i.test(error.message)) throw error;
    user = { loggedIn: false };
  }
  if (!user.loggedIn) {
    log('Подтвердите вход на странице Cloudflare по инструкции Wrangler. Никому не отправляйте код.');
    run(['login', '--device', '--browser=false']);
    user = whoami();
  }
  if (!user.loggedIn) throw new Error('Вход в Cloudflare не завершён.');
  const accounts = user.accounts ?? [];
  if (accountId && accounts.length && !accounts.some(account => account.id === accountId)) {
    throw new Error('Нет доступа к выбранному аккаунту Cloudflare.');
  }
  if (!accountId && accounts.length !== 1) {
    throw new Error('Выберите аккаунт через CLOUDFLARE_ACCOUNT_ID. Список доступен в npx wrangler whoami.');
  }
  return accountId || accounts[0].id;
}

function preparePhotos(run, config, args) {
  const bucket = config.r2_buckets[0].bucket_name;
  const query = (...params) => run(['r2', 'bucket', ...params], { capture: true });
  let enabled = false;
  if (!args.includes('--without-photos')) {
    try {
      const list = query('list');
      enabled = [...list.matchAll(/^\s*name:\s+(\S+)/gm)].some(match => match[1] === bucket);
      if (!enabled && args.includes('--with-photos')) {
        run(['r2', 'bucket', 'create', bucket, '--no-update-config']);
        enabled = true;
      }
    } catch (error) {
      if (args.includes('--with-photos') || !/10042\b|please enable r2/i.test(error.message)) throw error;
    }
  }
  if (enabled) {
    if (!query('dev-url', 'get', bucket).includes('r2.dev URL is disabled') ||
        !query('domain', 'list', bucket).includes('no custom domains connected')) {
      throw new Error('Для фотографий нужен закрытый бакет R2 без публичного адреса и доменов.');
    }
  } else {
    delete config.r2_buckets;
    delete config.images;
    delete config.triggers;
  }
}

function resolveDatabase(run, db, migrateOnly) {
  const name = db.database_name;
  const lookup = () => JSON.parse(run(['d1', 'list', '--json'], { capture: true })).find(item => item.name === name);
  let database = lookup();
  if (db.database_id && db.database_id !== localId && db.database_id !== database?.uuid) {
    throw new Error('ID базы D1 в wrangler.jsonc не совпадает с базой в выбранном аккаунте.');
  }
  if (!database && !migrateOnly) {
    run(['d1', 'create', name, '--no-update-config']);
    database = lookup();
  }
  if (!database?.uuid || database.uuid === localId) throw new Error('Не удалось найти базу D1 ' + name + '.');
  db.database_id = database.uuid;
}

function migrate(run, db, file) {
  const options = [db.database_name, '--remote', '--config', file];
  const query = sql => {
    const [data] = JSON.parse(run(['d1', 'execute', ...options, '--json', '--command', sql], { capture: true }));
    if (!data?.success || !Array.isArray(data.results)) throw new Error('Не удалось проверить структуру D1.');
    return data.results.map(row => row.name);
  };
  const tables = query("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .filter(name => !name.startsWith('_cf_') && !name.startsWith('sqlite_') && name !== 'd1_migrations');
  if (tables.length && !['users', 'sessions', 'decks', 'study_runs'].every(name => tables.includes(name))) {
    throw new Error('В выбранном аккаунте уже есть база с этим именем. Структура отличается от Cardly.');
  }
  run(['d1', 'migrations', 'apply', ...options]);
  // Declining Wrangler's migration prompt also returns exit code 0.
  const applied = query('SELECT name FROM d1_migrations');
  const pending = readdirSync(resolve(root, 'migrations')).filter(name => name.endsWith('.sql') && !applied.includes(name));
  if (pending.length) throw new Error('Остались неприменённые миграции D1 — ' + pending.join(', '));
}

export function deploymentUrl(log, name) {
  const events = log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const deployment = events.findLast(item => item.type === 'deploy' && item.worker_name === name && item.version_id);
  const address = deployment?.targets?.find(target => /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/?$/.test(target)
    && target.startsWith('https://' + name + '.'));
  if (!address) throw new Error('Wrangler не подтвердил адрес workers.dev. Проверьте публикацию в панели Cloudflare.');
  return new URL(address).origin;
}

export async function deploy(args, {
  run = wrangler, verify = verifySite, readVoice = releaseVoice, log = console.log, html, javascript, accountId = process.env.CLOUDFLARE_ACCOUNT_ID,
} = {}) {
  const dryRun = args.includes('--dry-run');
  const migrateOnly = args.includes('--migrate-only');
  const withoutVoice = args.includes('--without-voice');
  if (args.some(flag => !['--dry-run', '--migrate-only', '--with-photos', '--without-photos', '--with-voice', '--without-voice'].includes(flag))
    || (withoutVoice && args.includes('--with-voice'))
    || (args.includes('--with-photos') && args.includes('--without-photos')) || (migrateOnly && args.length !== 1)) {
    throw new Error('Используйте npm run deploy [-- --dry-run] [--with-photos | --without-photos] [--without-voice | --with-voice] или npm run db:remote.');
  }
  const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', read('wrangler.jsonc'));
  if (error) throw new Error('Проверьте синтаксис wrangler.jsonc.');
  delete config.ai;
  const library = migrateOnly || withoutVoice ? null : readVoice(resolve(root, config.assets.directory));
  if (args.includes('--with-voice') && !library)
    throw new Error('Аудиофайлы не подготовлены. Сначала выполните npm run voice:prepare.');
  if (!migrateOnly) config.vars = { ...config.vars, CARDLY_VOICE: library ?? 'off' };
  const description = library
    ? 'Kokoro Heart' + (library.includes('-full-') ? ' для всего словаря.' : ' для слов из курсов.')
    : 'Озвучка выключена.';
  const db = config.d1_databases.find(item => item.binding === 'DB');
  const asset = !migrateOnly && (html ?? read('dist/index.html')).match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!migrateOnly && !asset) throw new Error('Сначала соберите интерфейс Cardly.');
  if (!migrateOnly) checkSpeechIndex(javascript ?? read('dist' + asset));
  if (!dryRun) {
    if (!migrateOnly) {
      log(description);
      if (!library && !withoutVoice) log('Для выпуска курсов с озвучкой Heart выполните npm run deploy:voice.');
    }
    config.account_id = signIn(run, accountId || config.account_id, log);
    const invoke = run;
    run = (params, options = {}) => invoke(params, { ...options, env: { ...options.env, CLOUDFLARE_ACCOUNT_ID: config.account_id } });
    if (!migrateOnly) {
      preparePhotos(run, config, args);
      if (!config.r2_buckets) log('Выпуск без загрузки личных фотографий. Подписка R2 не оформляется.');
    }
    resolveDatabase(run, db, migrateOnly);
  } else if (args.includes('--without-photos')) {
    preparePhotos(run, config, args);
  }

  // Keep paths relative to the project root, including migrations and Vite assets.
  const base = resolve(root, '.cardly-deploy-' + randomUUID());
  const file = base + '.jsonc';
  const output = base + '.jsonl';
  const assets = base + '-assets';
  try {
    if (withoutVoice && existsSync(resolve(root, config.assets.directory, 'voices'))) {
      const original = resolve(root, config.assets.directory);
      cpSync(original, assets, { recursive: true, filter: path => path !== resolve(original, 'voices') });
      config.assets.directory = assets;
    }
    writeFileSync(file, JSON.stringify(config, null, 2), { flag: 'wx', mode: 0o600 });
    const options = ['--config', file];
    if (dryRun) {
      log('Пробная сборка ' + (config.r2_buckets ? 'с R2. ' : 'без R2. ') +
        description + ' Публикация не выполняется.');
      return run(['deploy', '--dry-run', ...options]);
    }
    migrate(run, db, file);
    if (migrateOnly) return;
    run(['deploy', '--keep-vars', ...options], { env: { WRANGLER_OUTPUT_FILE_PATH: output } });
    const url = deploymentUrl(read(output), config.name);
    log('Адрес Cardly в Cloudflare — ' + url);
    try {
      await verify(url, asset, log, library);
    } catch (error) {
      throw new Error('Cloudflare принял версию. Проверка сайта не пройдена. ' + error.message +
        '\nПовторите проверку без публикации командой npm run check:live -- ' + url, { cause: error });
    }
    return url;
  } finally {
    rmSync(file, { force: true });
    rmSync(output, { force: true });
    if (withoutVoice) rmSync(assets, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (process.env.npm_config_dry_run === 'true') args.push('--dry-run');
  deploy(args).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
