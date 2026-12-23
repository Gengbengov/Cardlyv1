import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkPack, layout, makePack, pack, releaseVoice, vocabulary } from '../scripts/voice-packs.mjs';
import { clipPath, groupSize, isMp3, unpack, isVoiceLibrary } from '../src/voice-files.mjs';
import { clipBytes } from './audio-fixture.mjs';
import { loadModule } from './load-module.mjs';
import { sqliteTest, workerApp } from './worker-fixture.mjs';

const { wordPosition } = await loadModule('src/english-words.ts');
const { libraryClip } = await loadModule('src/voice-library.ts');
const small = { course: ['aunt', 'hello'], extra: ['aardvark', "aardvark's", 'aardvarks'] };

function folder(t) {
  const root = mkdtempSync(join(tmpdir(), 'cardly-audio-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const assets = join(root, 'public');
  const work = join(root, 'work');
  const read = word => clipBytes(10 + [...small.course, ...small.extra].indexOf(word));
  const create = options => makePack({ assets, work, scope: 'full', read, list: small, ...options });
  const path = (id, ...parts) => join(assets, 'voices', id, ...parts);
  return { assets, work, create, path, read };
}

test('every single course word and dictionary entry resolves to a unique Heart clip in the free static file budget', () => {
  const list = vocabulary();
  assert.ok(list.course.length > 7900);
  assert.ok(list.extra.length + list.course.length >= 83722);
  const course = new Set(list.course);
  const files = layout(list, 'full');
  assert.ok(files.size + 1 + 1700 <= 20000);
  const seen = new Set();
  for (const [path, words] of files) {
    assert.ok(words.length <= groupSize);
    for (const word of words) {
      const position = wordPosition(word);
      assert.equal(position === -1, course.has(word), word);
      assert.equal(clipPath(word, position), path, word);
      assert.ok(Number.isInteger(position));
      assert.equal(seen.has(word), false, word);
      seen.add(word);
    }
  }
  assert.equal(seen.size, list.course.length + list.extra.length);
  assert.throws(() => layout(list, 'everything'), /набор/);
});

test('static packs are reproducible and selected by content and coverage', t => {
  const { assets, create, path, work } = folder(t);
  assert.equal(releaseVoice(assets, small), null);
  const full = create();
  assert.equal(full.total, 5);
  assert.equal(full.clips, 5);
  assert.equal(full.files, 4);
  assert.equal(releaseVoice(assets, small), full.id);
  assert.deepEqual(create(), full);
  assert.ok(isVoiceLibrary(full.id));
  assert.equal(checkPack(path(full.id), full.id, small).clips, 5);
  const other = create({ read: () => clipBytes(70) });
  assert.notEqual(full.id, other.id);
  const single = create({ scope: 'course' });
  assert.equal(single.total, 2);
  assert.equal(single.clips, 2);
  assert.equal(single.files, 3);
  assert.equal(releaseVoice(assets, small), single.id);
  assert.match(single.id, /^heart-course-/);
  assert.deepEqual(readdirSync(join(assets, 'voices')), [single.id]);
  assert.deepEqual(readdirSync(path(single.id)).sort(), ['index.json', 'words']);
  assert.deepEqual(readdirSync(work), []);
});

test('an incomplete replacement leaves the previous pack and unrelated public files intact', t => {
  const { create, work, path, assets } = folder(t);
  const { id } = create();
  assert.throws(() => create({ read: word => word === 'hello' ? Buffer.from('missing') : clipBytes() }), /hello/);
  assert.throws(() => create({ read: () => { throw new Error('interrupted'); } }), /interrupted/);
  assert.equal(releaseVoice(assets, small), id);
  assert.deepEqual(readdirSync(work), []);
  mkdirSync(path('manual'));
  writeFileSync(path('manual', 'keep'), 'local');
  assert.throws(() => create(), /занята/);
  assert.throws(() => releaseVoice(assets, small), /voices/);
  assert.equal(readFileSync(path('manual', 'keep'), 'utf8'), 'local');
});

test('release checks catch mismatched indices, renamed words, tampering and missing clips', t => {
  const { create, assets, path } = folder(t);
  const { id } = create();
  const verify = () => releaseVoice(assets, small);
  const index = path(id, 'index.json');
  const saved = readFileSync(index);
  writeFileSync(index, JSON.stringify({ ...JSON.parse(saved), total: 0 }));
  assert.throws(verify, /словарю/);
  writeFileSync(index, saved);
  const group = path(id, 'groups', 'aa-0.bin');
  const valid = readFileSync(group);
  writeFileSync(group, pack([['wrong', clipBytes()]]));
  assert.throws(verify, /Не все слова/);
  writeFileSync(group, valid.subarray(0, -1));
  assert.throws(verify, /MP3/);
  writeFileSync(group, valid);
  const clip = path(id, 'words', 'w-hello.mp3');
  writeFileSync(clip, '<html>Cardly</html>');
  assert.throws(verify, /MP3/);
  writeFileSync(clip, clipBytes(99));
  assert.throws(verify, /изменилось/);
  rmSync(clip);
  assert.throws(verify, /недостаёт/);
});

test('the player validates complete MP3 frames, group boundaries and unique entries', () => {
  const data = clipBytes();
  assert.ok(isMp3(data));
  for (const bytes of [data.subarray(0, -1), data.subarray(0, 192), Buffer.alloc(66000), Buffer.from('ID3'.repeat(512))]) {
    assert.equal(isMp3(bytes), false);
  }
  const broken = data.slice();
  broken[192 * 5] = 0;
  assert.equal(isMp3(broken), false);
  const group = pack([['hello', data]]);
  assert.deepEqual([...unpack(group).keys()], ['hello']);
  for (const bytes of [Buffer.from('<html>not audio</html>'), pack([]), group.subarray(0, -1),
    pack([['hello', data], ['hello', data]]), Buffer.concat([group, Buffer.from('extra')]),
    pack([['test', broken]]), Buffer.from('[["word",-1]]\n')]) {
    assert.throws(() => unpack(bytes));
  }
});

test('one anonymous GET retrieves only the chosen voice and exact word without a manifest or an API', async t => {
  const { create, assets, read } = folder(t);
  const { id } = create();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(url);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    return new Response(readFileSync(join(assets, url)));
  });
  const controller = new AbortController();
  for (const word of [...small.course, ...small.extra]) {
    const blob = await libraryClip(id, word, controller.signal);
    assert.equal(blob.type, 'audio/mpeg');
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), read(word));
    assert.equal(requests.at(-1), '/voices/' + id +
      (small.course.includes(word) ? '/words/w-' + word + '.mp3' : '/groups/aa-0.bin'));
  }
  const course = create({ scope: 'course' });
  for (const [version, word] of [[course.id, 'aardvark'], [id, 'друг'], [id, 'two words'],
    [id + '/x', 'hello'], [id.replace('heart', 'bella'), 'hello']]) {
    assert.equal(await libraryClip(version, word, controller.signal), undefined);
  }
  controller.abort();
  assert.equal(await libraryClip(course.id, 'hello', controller.signal), undefined);
  assert.equal(requests.length, 5);
});

test('only valid library IDs can enter a Cardly session, old AI settings have no effect', sqliteTest, async t => {
  const { request } = await workerApp(t);
  const valid = ['heart-full-1234567890abcdef', 'heart-course-0011223344556677'];
  for (const id of [...valid, null, undefined, '', 'off', 'heart', 'duo-full-1234', valid[0] + '/extra',
    'https://example.org/voices', 'luna-full-1234567890abcdef', 'bella-full-1234567890abcdef', 'duo-full-1234567890abcdef']) {
    const res = await request('/session', { env: { CARDLY_VOICE: id, AI: {} } });
    assert.equal((await res.json()).voiceLibrary, valid.includes(id) ? id : null);
  }
});
