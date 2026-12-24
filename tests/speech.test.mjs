import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate as nextTick } from 'node:timers/promises';
import { loadModule } from './load-module.mjs';
import { sessionCookie, sqliteTest, workerApp } from './worker-fixture.mjs';
import { pack } from '../scripts/voice-packs.mjs';
import { clipBytes as bytes } from './audio-fixture.mjs';

const { defaultSpeech, dictationCards, englishWord, playSpeech, readSpeechOptions, renderExercise,
  renderModes, renderPreview, renderText, renderSettings, stopSpeech } = await loadModule('tests/speech-fixture.tsx');
const data = readFileSync('public/english-words.txt', 'utf8');
const words = new Set(data.replaceAll('\r\n', '\n').split('\n--- WORDS ---\n')[1].trim().split(/\s+/));
const library = 'heart-full-1234567890abcdef';
const partial = 'heart-course-abcdefab01234567';
const hello = { term: 'hello', definition: 'привет' };
const recall = { term: 'recall', definition: 'вспоминать' };

function replace(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  });
}

test('the embedded English index covers the original vocabulary without any network access', t => {
  const requests = [];
  replace(t, 'fetch', async url => { requests.push(url); throw new Error('Offline'); });
  assert.ok(words.size > 83000);
  for (const word of words) assert.equal(englishWord(word), word, word);
  assert.deepEqual(requests, []);
});

test('Oxford A1 People displays a speaker and pronounces aunt when the static word list is unreachable', async t => {
  const people = JSON.parse(readFileSync('src/oxford-words/a1.json')).find(topic => topic.id === 'people');
  const { term, translation } = people.words[1];
  assert.equal(term, 'aunt');
  const { audios, requests } = playback(t);
  window.matchMedia = () => ({ matches: false });
  const card = { term, definition: translation };
  const html = renderExercise('cards', [card]);
  assert.match(html, /<strong>тётя<\/strong>/);
  assert.doesNotMatch(html, /speech-button/);
  assert.doesNotMatch(renderText(translation), /speech-button/);
  assert.match(renderText(term), /Прослушать «aunt»/);
  assert.match(renderModes([card]), /1 из 1/);
  playSpeech(term, defaultSpeech, () => {}, partial);
  await nextTick();
  assert.equal(requests[0].url, '/voices/' + partial + '/words/w-aunt.mp3');
  assert.match(audios[0].src, /^blob:/);
  audios[0].onended();
  await nextTick();
  assert.equal(requests.length, 1);
});

test('only single English entries qualify, including contractions and known compounds', () => {
  for (const input of ['  HeLLo ', 'APPLE', 'colour', 'favorite', 'favourite', 'running', 'developer',
    'I', 'I’m', 'don’t', 'mother-in-law', 'well‑being', 'airplane']) {
    assert.equal(englishWord(input), input.trim().toLowerCase().replaceAll('’', "'").replaceAll('‑', '-'));
  }
  for (const input of ['', ' ', 'привет', 'қазақ', '你好', 'español', 'bonjour', 'hola', 'gracias', 'danke',
    'qwerty', 'hello мир', 'hello world', 'ice cream', 'hello-world', 'hello\nfriend', 'word!', 'cat2',
    'https://example.com', 'me@example.com', '🍎', 'hеllo', 'word/word', '"test"', 'a'.repeat(61)]) {
    assert.equal(englishWord(input), null, input);
  }
});

test('the built-in index covers every single word from the lessons and all Longman additions', () => {
  const check = term => {
    const text = term.replace(/ \((?:v|n|adj)\)$/, '');
    if (/^[a-z]+(?:[-’'][a-z]+)*$/i.test(text)) assert.ok(englishWord(text), text);
    else assert.equal(englishWord(text), null, text);
  };
  for (const file of readdirSync('src/oxford-words').filter(file => file.endsWith('.json'))) {
    for (const topic of JSON.parse(readFileSync('src/oxford-words/' + file))) {
      for (const { term } of topic.words) check(term);
    }
  }
  for (const level of ['a1', 'a2', 'b1', 'b2', 'c1', 'c2']) {
    for (const unit of JSON.parse(readFileSync('src/learning-path-' + level + '.json'))) {
      for (const lesson of unit.lessons) for (const [term] of lesson.words) check(term);
    }
  }
  const recordings = JSON.parse(readFileSync('src/recording-keys.json'));
  for (const level of Object.values(JSON.parse(readFileSync('src/longman-words.json')))) {
    for (const words of Object.values(level)) {
      for (const [term] of words) assert.equal(englishWord(term), recordings[term] ?? term.toLowerCase(), term);
    }
  }
  assert.notEqual(englishWord('a.m.'), englishWord('am'));
  assert.equal(englishWord('c/o'), 'care-of');
  assert.equal(englishWord('fiance\u0301e'), 'fiancee');
});

test('dictation counts eligible cards once and flips a reverse card with both image credits intact', () => {
  const reversed = { term: 'привет', definition: 'hello', termImageUrl: '1', termImageSource: 'A', imageUrl: '2', imageSource: 'B' };
  const ignored = [{ term: 'добро', definition: 'good morning' }, { term: 'bonjour', definition: 'привет' }];
  const twoWords = { term: 'small', definition: 'little' };
  const cards = dictationCards([hello, reversed, ...ignored, twoWords], library);
  assert.deepEqual(cards, [hello, { ...hello, termImageUrl: '2', termImageSource: 'B', imageUrl: '1', imageSource: 'A' }, twoWords]);
  assert.equal(reversed.term, 'привет');
  assert.deepEqual(dictationCards(ignored, library), []);
  assert.match(renderModes(ignored), /<button[^>]*disabled=""[^>]*>Диктант/);
  assert.doesNotMatch(renderModes([reversed]), /<button[^>]*disabled=""[^>]*>Диктант/);
});

test('speaker controls follow visible English text and do not reveal a hidden answer or select it', t => {
  replace(t, 'window', { matchMedia: () => ({ matches: false }) });
  assert.match(renderText('hello'), /lang="en">hello<\/strong><button type="button"/);
  for (const text of ['привет', 'hello world', 'hola']) assert.doesNotMatch(renderText(text), /button/);
  assert.match(renderPreview(hello), /<\/button><button type="button" title="Прослушать «hello»"/);
  assert.doesNotMatch(renderPreview({ term: 'привет', definition: 'hello' }), /hello|speech-button/);
  assert.doesNotMatch(renderExercise('cards', [hello]), /speech-button|Прослушать/);
  const reversed = { term: 'привет', definition: 'hello' };
  assert.match(renderExercise('cards', [reversed]), /Прослушать «hello»/);
  assert.doesNotMatch(renderExercise('cards', [reversed]), /Прослушать «привет»/);
  const both = renderExercise('cards', [{ term: 'hello', definition: 'recall' }]);
  assert.equal(both.match(/class="speech-button"/g).length, 1);
  assert.match(both, /Прослушать «recall»/);
  assert.doesNotMatch(both, /Прослушать «hello»/);
  const spell = renderExercise('spell', [hello]);
  assert.match(spell, /aria-label="Прослушать слово"/);
  assert.doesNotMatch(spell, /hello|привет|<select/);
  assert.doesNotMatch(renderExercise('write', [hello]), /hello|speech-button/);
  assert.match(renderExercise('daily', [{ ...hello, isNew: true }]), /Прослушать «hello»/);
  assert.doesNotMatch(renderExercise('cards', [hello, recall]), /Прослушать/);
  for (const mode of ['match', 'learn', 'test']) {
    const html = renderExercise(mode, [hello, recall]);
    assert.match(html, /aria-label="Прослушать «(hello|recall)»"/);
    assert.doesNotMatch(html, /Прослушать «(привет|вспоминать)»/);
    assert.doesNotMatch(html, /<(?:label|button)\b[^>]*>(?:(?!<\/(?:label|button)>).)*class="speech-button"/);
  }
});

test('settings expose just Heart with per-account speed, ignoring legacy providers and voice choices', t => {
  replace(t, 'localStorage', { getItem: key => {
    if (key === 'cardly:speech:one') return '{"voice":"luna","rate":0.75,"speaker":"bella"}';
    if (key === 'two') return '{"rate":99}';
    if (key === 'three') return '{';
    throw new Error('no access');
  } });
  assert.deepEqual(readSpeechOptions('cardly:speech:one'), { rate: 0.75 });
  for (const key of ['two', 'three', 'four']) assert.deepEqual(readSpeechOptions(key), defaultSpeech);
  for (const id of [library, partial]) {
    const html = renderSettings(id, 'one');
    assert.equal(html.match(/<select/g)?.length, 1);
    assert.match(html, /Kokoro Heart · Американский английский/);
    assert.match(html, /<option value="0.75" selected="">/);
    for (const word of ['Hello', 'Aunt', 'Water', 'Beautiful']) assert.ok(html.includes('Прослушать «' + word + '»'));
    assert.doesNotMatch(html, /Luna|Bella|Wikimedia|Dvortygirl|запасной|en-GB|выбор голоса/i);
  }
  assert.equal(renderSettings(null), '');
});

test('no inactive speaker or unplayable dictation appears when assets are absent or limited to courses', () => {
  const extra = { term: 'aardvark', definition: 'трубкозуб' };
  for (const id of [null, 'off', 'bella-full-1234567890abcdef']) {
    assert.doesNotMatch(renderText(hello.term, id), /speech-button/);
    assert.deepEqual(dictationCards([hello, extra], id), []);
    assert.match(renderModes([hello, extra], id), /<button[^>]*disabled=""[^>]*>Диктант/);
  }
  assert.doesNotMatch(renderText(extra.term, partial), /speech-button/);
  assert.match(renderText(extra.term, library), /speech-button/);
  assert.deepEqual(dictationCards([hello, extra], partial), [hello]);
  assert.deepEqual(dictationCards([hello, extra], library), [hello, extra]);
  assert.match(renderModes([extra], partial), /<button[^>]*disabled=""[^>]*>Диктант/);
});

const mp3 = mark => new Response(bytes(mark), { headers: { 'Content-Type': 'audio/mpeg' } });
function playback(t) {
  const requests = [], audios = [], events = [], utterances = [];
  replace(t, 'window', Object.assign(new EventTarget(), {
    speechSynthesis: { speak: (...args) => utterances.push(args) },
  }));
  replace(t, 'document', new EventTarget());
  replace(t, 'fetch', async (url, init) => {
    requests.push({ url, init });
    return mp3(7);
  });
  replace(t, 'Audio', class {
    constructor() { audios.push(this); this.starts = 0; }
    async play() { this.starts++; this.onplaying(); }
    pause() { this.paused = true; }
    removeAttribute() { this.src = ''; }
    load() {}
  });
  t.after(() => {
    stopSpeech();
    assert.equal(utterances.length, 0);
    assert.ok(requests.every(r => r.url.startsWith('/voices/heart-') && r.init.credentials === 'omit'
      && r.init.redirect === 'error' && !r.init.body && !r.init.method));
  });
  const start = (word, rate = 1, id = library) => playSpeech(word, { rate }, state => events.push(state), id);
  return { events, requests, audios, start };
}

test('non-English text, URLs, phrases and unknown words never trigger a fetch or audio player', async t => {
  const { start, events, requests, audios } = playback(t);
  for (const text of ['привет', 'hello world', 'hello123', 'hola', 'https://example.com', 'hello@site.com']) start(text);
  start('hello', 1, null);
  start('hello', 1, 'duo-full-1234567890abcdef');
  start('aardvark', 1, partial);
  await nextTick();
  assert.deepEqual([events, requests, audios], [[], [], []]);
});

test('a click downloads one small recording, replay is immediate at a different speed and versions are isolated', async t => {
  const { start, requests, events, audios } = playback(t);
  start('  HeLLo  ');
  await nextTick();
  assert.deepEqual(events, ['loading', 'playing']);
  assert.deepEqual(requests.map(r => r.url), ['/voices/' + library + '/words/w-hello.mp3']);
  const audio = audios[0];
  const blob = resolveObjectURL(audio.src);
  assert.equal(blob.type, 'audio/mpeg');
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes(7));
  audio.onended();
  await nextTick();
  assert.equal(events.at(-1), 'idle');
  start('hello', 1.25);
  assert.equal(audio.starts, 2);
  assert.equal(audio.playbackRate, 1.25);
  assert.equal(audio.currentTime, 0);
  assert.equal(requests.length, 1);
  audio.onended();
  await nextTick();
  start('hello', 1, partial);
  await nextTick();
  assert.equal(requests.length, 2);
  assert.notEqual(audios[1].src, audio.src);
});

test('a signed-in learner uses static Heart audio without a speech provider, account data or D1 writes', sqliteTest, async t => {
  const { db, request } = await workerApp(t);
  const env = { CARDLY_VOICE: library };
  const cookie = sessionCookie(await request('/auth/register', {
    method: 'POST', body: { name: 'Тест', email: 'listen@cardly.test', password: 'Придуманное слово для теста' },
  }));
  const session = await (await request('/session', { env, cookie })).json();
  assert.equal(session.voiceLibrary, library);
  assert.match(renderSettings(session.voiceLibrary, session.draftScope), /Kokoro Heart/);
  const { start, requests } = playback(t);
  start('hotel', 1, session.voiceLibrary);
  await nextTick();
  assert.deepEqual(requests.map(r => r.url), ['/voices/' + library + '/words/w-hotel.mp3']);
  assert.equal((await request('/pronunciation', { cookie, env, method: 'POST', body: { word: 'sound' } })).status, 404);
  for (const table of ['pronunciation_budget', 'pronunciation_clips', 'pronunciation_pending'])
    assert.equal(db.prepare('SELECT * FROM ' + table).get(), undefined);
});

test('a grouped recording plays only the chosen entry and rejects groups missing it', async t => {
  const { start, events, audios, requests } = playback(t);
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return new Response(pack([["aardvark's", bytes(21)], ['aardvark', bytes(22)]]));
  };
  start('aardvark');
  await nextTick();
  assert.equal(requests[0].url, '/voices/' + library + '/groups/aa-0.bin');
  assert.deepEqual(new Uint8Array(await resolveObjectURL(audios[0].src).arrayBuffer()), bytes(22));
  start('aardvarks');
  await nextTick();
  assert.ok(events.at(-1).error);
  assert.equal(audios.length, 1);
});

test('autoplay refusal allows a synchronous retry using the same recording', async t => {
  const { start, events, requests, audios } = playback(t);
  const play = Audio.prototype.play;
  Audio.prototype.play = async () => { throw new DOMException('blocked', 'NotAllowedError'); };
  start('science');
  await nextTick();
  assert.match(events.at(-1).error, /Повторить/);
  Audio.prototype.play = play;
  start('science');
  assert.equal(events.at(-1), 'playing');
  assert.equal(audios.length, 1);
  assert.equal(requests.length, 1);
});

test('failed downloads and decoder errors do not expose a dictation answer or poison the cache', async t => {
  const { start, audios, events, requests } = playback(t);
  const good = globalThis.fetch;
  for (const status of [429, 503, 200]) {
    globalThis.fetch = async () => new Response('<html>ability</html>', { status });
    start('ability');
    await nextTick();
    assert.doesNotMatch(events.at(-1).error, /ability/);
  }
  assert.equal(audios.length, 0);
  globalThis.fetch = good;
  start('ability');
  await nextTick();
  const first = audios[0].src;
  audios[0].onerror();
  await nextTick();
  assert.ok(events.at(-1).error);
  assert.equal(resolveObjectURL(first), undefined);
  start('ability');
  await nextTick();
  assert.equal(requests.length, 2);
  assert.equal(audios.length, 2);
  assert.equal(events.at(-1), 'playing');
});

test('late responses never start playback after changing a word, stopping or leaving', async t => {
  const { start, audios, events } = playback(t);
  const pending = Promise.withResolvers();
  const good = globalThis.fetch;
  let signal;
  globalThis.fetch = async (url, init) => { signal = init.signal; return pending.promise; };
  const cancel = start('music');
  globalThis.fetch = good;
  start('love');
  assert.ok(signal.aborted);
  cancel();
  pending.resolve(mp3());
  await nextTick();
  assert.equal(audios.length, 1);
  assert.equal(events.at(-1), 'playing');
  window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.ok(audios[0].paused);
  assert.equal(audios[0].onended, null);
  start('book');
  await nextTick();
  window.dispatchEvent(new Event('pagehide'));
  assert.ok(audios[1].paused);
  start('test');
  await nextTick();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(audios[2].paused);
  assert.equal(events.at(-1), 'idle');
});

test('player cache releases older audio URLs and keeps the last 24 words ready', async t => {
  const { start, audios, requests } = playback(t);
  const samples = 'ball park chair blue tree walk sun kitchen table father mother sing bird hand mouse coffee house dog bed black horse school family ear picture'.split(' ');
  let first;
  for (const word of samples) {
    start(word);
    await nextTick();
    first ??= audios[0].src;
    audios.at(-1).onended();
    await nextTick();
  }
  assert.equal(requests.length, 25);
  assert.equal(audios.length, 25);
  assert.equal(resolveObjectURL(first), undefined);
  assert.equal(audios[0].src, '');
  assert.ok(audios[0].paused);
  assert.ok(audios.slice(1).every(audio => audio.src.startsWith('blob:')));
  start(samples[1]);
  assert.equal(audios[1].starts, 2);
  assert.equal(audios.length, 25);
  assert.equal(requests.length, 25);
});
