import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clipPath, isMp3, unpack, isVoiceLibrary } from '../src/voice-files.mjs';
import { courseTerms } from './course-terms.mjs';

export const project = fileURLToPath(new URL('../', import.meta.url));
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const valid = /^[a-z]+(?:[-'][a-z]+)*$/;

// Put the entire course first in the rendering queue, so a course-only run
// can be extended to a full build without synthesizing any word twice.
export function vocabulary() {
  const text = readFileSync(join(project, 'public/english-words.txt'), 'utf8').replaceAll('\r\n', '\n');
  const entries = text.split('\n--- WORDS ---\n')[1].trim().split(/\s+/);
  const words = new Set(entries);
  if (entries.some(word => !valid.test(word)) || words.size !== entries.length) throw new Error('Проверьте список слов.');
  const course = courseTerms();
  for (const word of course) {
    if (!words.has(word)) throw new Error('Слово отсутствует в словаре Cardly — ' + word);
  }
  return { course: [...course].sort(), extra: entries.filter(word => !course.has(word)) };
}

export function layout({ course, extra }, scope) {
  if (scope !== 'full' && scope !== 'course') throw new Error('Неизвестный набор озвучки.');
  const files = new Map();
  for (const word of course) files.set(clipPath(word, -1), [word]);
  if (scope === 'full') {
    const offsets = new Map();
    for (const word of extra) {
      const prefix = word.slice(0, 2);
      const position = offsets.get(prefix) ?? 0;
      offsets.set(prefix, position + 1);
      const path = clipPath(word, position);
      if (!files.has(path)) files.set(path, []);
      files.get(path).push(word);
    }
  }
  return files;
}

export function pack(entries) {
  const header = JSON.stringify(entries.map(([word, bytes]) => [word, bytes.length])) + '\n';
  return Buffer.concat([Buffer.from(header), ...entries.map(([, bytes]) => bytes)]);
}

function audioFiles(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(item => !item.isDirectory());
}

function record(hash, path, bytes) {
  hash.update(path + '\0' + bytes.length + '\0').update(bytes);
}

// Validate exact coverage, file boundaries and checksum before making a pack
// available. Cloudflare SPA fallback can return HTML with status 200 for a miss.
export function checkPack(folder, id, list = vocabulary()) {
  if (!isVoiceLibrary(id)) throw new Error('Неизвестная версия озвучки.');
  const index = json(join(folder, 'index.json'));
  const scope = id.split('-')[1];
  const expected = layout(list, scope);
  const total = list.course.length + (scope === 'full' ? list.extra.length : 0);
  if (index.id !== id || index.total !== total || index.clips !== total ||
      index.course !== list.course.length)
    throw new Error('Список аудиофайлов не соответствует словарю.');
  const all = audioFiles(folder);
  if (all.length !== expected.size + 1 || all.some(item => !item.isFile()))
    throw new Error('В комплекте озвучки недостаёт файлов или есть лишние файлы.');
  const hash = createHash('sha256');
  for (const [path, words] of expected) {
    const bytes = readFileSync(join(folder, path));
    if (path.endsWith('.mp3')) {
      if (!isMp3(bytes)) throw new Error('Ошибка MP3 — ' + path);
    } else {
      const clips = unpack(bytes);
      if (clips.size !== words.length || words.some(word => !clips.has(word))) throw new Error('Не все слова в ' + path);
    }
    record(hash, path, bytes);
  }
  if (id !== 'heart-' + scope + '-' + hash.digest('hex').slice(0, 16))
    throw new Error('Содержимое аудиофайлов изменилось. Пересоберите озвучку.');
  return index;
}

export function releaseVoice(assets, list) {
  const dir = join(assets, 'voices');
  if (!existsSync(dir)) return null;
  const ids = readdirSync(dir);
  if (ids.length !== 1 || !isVoiceLibrary(ids[0])) throw new Error('Проверьте папку voices в сборке.');
  if (audioFiles(assets).length > 20_000) throw new Error('В сборке больше 20 000 файлов. Проверьте лимит Workers Free.');
  return checkPack(join(dir, ids[0]), ids[0], list).id;
}

export function makePack({ assets, work, scope, read, list = vocabulary() }) {
  const files = layout(list, scope);
  const current = join(assets, 'voices');
  if (existsSync(current)) {
    // Never replace an unrelated, manually managed public directory.
    const ids = readdirSync(current);
    if (!lstatSync(current).isDirectory() || ids.length !== 1 || !isVoiceLibrary(ids[0]) ||
        json(join(current, ids[0], 'index.json')).id !== ids[0]) throw new Error('Папка voices уже занята.');
  }
  mkdirSync(work, { recursive: true });
  mkdirSync(assets, { recursive: true });
  const tmp = mkdtempSync(join(work, 'pack-'));
  const build = join(tmp, 'build');
  const previous = join(tmp, 'previous');
  const next = join(tmp, 'next');
  const hash = createHash('sha256');
  let clips = 0;
  try {
    mkdirSync(join(build, 'words'), { recursive: true });
    if (scope === 'full') mkdirSync(join(build, 'groups'));
    for (const [path, words] of files) {
      const entries = words.map(word => {
        const clip = read(word);
        if (!isMp3(clip)) throw new Error('Нужна повторная озвучка слова ' + word);
        return [word, clip];
      });
      const bytes = path.endsWith('.mp3') ? entries[0][1] : pack(entries);
      writeFileSync(join(build, path), bytes);
      record(hash, path, bytes);
      clips += words.length;
    }
    const id = 'heart-' + scope + '-' + hash.digest('hex').slice(0, 16);
    const total = clips;
    writeFileSync(join(build, 'index.json'), JSON.stringify({ id, total, clips, course: list.course.length }));
    checkPack(build, id, list);
    mkdirSync(next);
    renameSync(build, join(next, id));
    if (existsSync(current)) renameSync(current, previous);
    try { renameSync(next, current); }
    catch (error) {
      if (existsSync(previous)) renameSync(previous, current);
      throw error;
    }
    return { id, total, clips, files: files.size + 1 };
  } finally {
    if (!existsSync(previous) || existsSync(current)) rmSync(tmp, { recursive: true, force: true });
  }
}
