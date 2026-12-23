import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMp3 } from '../src/voice-files.mjs';
import { vocabulary, layout, makePack, project, releaseVoice } from './voice-packs.mjs';

const work = join(project, '.cardly-voices');
const assets = join(project, 'public');
const cache = join(work, 'clips-v1', 'heart');
const examples = ['hello', 'aunt', 'water', 'beautiful', 'through', 'schedule', 'record', 'sunshine'];
const [task, ...args] = process.argv.slice(2);
const readClip = word => readFileSync(join(cache, word[0], 'w-' + word + '.mp3'));

function cachedWords() {
  const saved = new Set();
  try {
    for (const file of readdirSync(cache, { recursive: true })) {
      const match = /^[a-z][/\\]w-(.+)\.mp3$/.exec(file);
      if (match && file[0] === match[1][0]) saved.add(match[1]);
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return saved;
}

function run(command, params) {
  const result = spawnSync(command, params, { cwd: project, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Команда остановлена. Проверьте сообщение выше.');
}

function render(words) {
  const saved = cachedWords();
  const pending = words.filter(word => !saved.has(word) || !isMp3(readClip(word)));
  console.log('Heart. Готово ' + (words.length - pending.length) + ' из ' + words.length + ' слов.');
  if (!pending.length) return;
  mkdirSync(work, { recursive: true });
  const tmp = mkdtempSync(join(work, 'queue-'));
  try {
    const queue = join(tmp, 'words.txt');
    writeFileSync(queue, pending.join('\n'));
    const python = process.env.CARDLY_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    run(python, ['-I', '-B', 'scripts/render-voice.py', 'heart', queue]);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

function preview() {
  render(examples);
  const template = readFileSync(join(project, 'scripts/voice-preview.html'), 'utf8');
  const data = Object.fromEntries(examples.map(word => [word, 'data:audio/mpeg;base64,' + readClip(word).toString('base64')]));
  const file = join(project, 'release', 'Cardly-Words.html');
  mkdirSync(join(project, 'release'), { recursive: true });
  const icon = readFileSync(join(project, 'public/cardly.svg')).toString('base64');
  writeFileSync(file, template.replace('src="cardly.svg"', 'src="data:image/svg+xml;base64,' + icon + '"')
    .replace('/* recordings */ null', JSON.stringify(data)));
  console.log('Откройте в браузере — ' + file);
  if (process.platform === 'linux' && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) {
    spawnSync('xdg-open', [file], { stdio: 'ignore' });
  }
}

function main() {
  if (task === 'dev') {
    const dir = '.wrangler/dev-assets';
    const id = releaseVoice(join(project, dir));
    run(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--assets', dir,
      '--ip', '127.0.0.1', '--var', 'CARDLY_LOCAL_MAIL:enabled', '--var', 'CARDLY_VOICE:' + (id ?? 'off')]);
    return;
  }
  if (task === 'preview' && !args.length) return preview();
  if (!['prepare', 'status'].includes(task) || args.some(arg => !['--course', '--full', '--voice=heart'].includes(arg))
      || (args.includes('--course') && args.includes('--full')))
    throw new Error('Для озвучки Heart используйте npm run voice:prepare или npm run voice:prepare -- --full.');
  const list = vocabulary();
  const scope = args.includes('--full') ? 'full' : 'course';
  const words = scope === 'course' ? list.course : list.course.concat(list.extra);
  if (task === 'status') {
    const saved = cachedWords();
    const count = words.filter(word => saved.has(word)).length;
    console.log('Кэш Heart — ' + count + '/' + words.length + ' слов ' +
      (scope === 'course' ? 'из курсов.' : 'из всего словаря.'));
    const id = releaseVoice(assets, list);
    if (id) console.log('Проверен комплект ' + id + (id.includes('-course-') ? ' для курсов.' : ' для всего словаря.'));
    else console.log('Комплект ещё не создан. Для подготовки слов из курсов выполните npm run voice:prepare.');
    console.log('Статических файлов озвучки для выбранного объёма — ' + (layout(list, scope).size + 1) + '.');
    return;
  }
  // A portable release can include the finished library without Python or a model cache.
  if (!cachedWords().size && releaseVoice(assets, list)?.startsWith('heart-' + scope + '-')) {
    console.log('Готовый комплект Heart проверен. Генерация не нужна.');
    return;
  }
  console.log('Записи создаются на этом компьютере. Повторный запуск продолжит работу.');
  if (scope === 'full') console.log('Подготовка полного словаря может занять несколько часов.');
  render(words);
  const result = makePack({ assets, work, scope, read: readClip, list });
  console.log('Проверено ' + result.total + ' записей. Комплект ' + result.id + ' готов к выпуску.');
}

try { main(); }
catch (error) {
  if (error.code === 'ENOENT' && error.syscall?.startsWith('spawnSync'))
    console.error('Не удалось запустить Python. Укажите путь к Python 3.10–3.13 в CARDLY_PYTHON.');
  else console.error(error.message);
  process.exitCode = 1;
}
