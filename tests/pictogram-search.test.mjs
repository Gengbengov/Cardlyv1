import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'vite';

async function loadModule(entry) {
  const [bundle] = await build({
    configFile: false,
    logLevel: 'silent',
    build: { target: 'es2022', write: false, lib: { entry, formats: ['es'] } },
  });
  const code = Buffer.from(bundle.output[0].code).toString('base64');
  return import('data:text/javascript;base64,' + code);
}

const { pictogramSuggestions } = await loadModule('src/pictogram-search.ts');
const { isPictogramPath } = await loadModule('src/pictogram-ids.ts');
const slugs = (term, context = '') => pictogramSuggestions(term, context)
  .map(({ url }) => url.slice('/card-pictograms/'.length, -'.webp'.length));

test('bilingual search finds ordinary terms and inflected forms offline', () => {
  for (const [term, id] of [
    ['telescope', '1f52d'], ['МИКРОСКОП', '1f52c'], ['parachutes', '1fa82'],
    ['гитары', '1f3b8'], ['spoons', '1f944'], ['бежать', '1f3c3'],
  ]) {
    assert.equal(slugs(term)[0], id, term);
    assert.ok(slugs(term).length <= 6);
  }
});

test('scenes for actions and emotions and precise word matches rank first', () => {
  assert.equal(slugs('ревнивая')[0], 'jealous-couple');
  assert.equal(slugs('jealous')[0], 'jealous-couple');
  assert.equal(slugs('jumping')[0], 'jump-hurdle');
  assert.ok(slugs('run').every(id => !id.includes('27a1')));
  assert.ok(slugs('person running facing right')[0].includes('27a1'));
  assert.deepEqual(slugs('pen'), ['1f58a', '1f58b']);
});

test('additional context separates the two meanings of mouse, bat and bank', () => {
  assert.deepEqual(slugs('mouse', 'компьютерная мышь'), ['1f5b1']);
  assert.deepEqual(slugs('mouse', 'rodent'), ['1f401']);
  assert.deepEqual(slugs('bat', 'бита'), ['1f3cf']);
  assert.deepEqual(slugs('bank', 'берег реки'), ['1f3de']);
  assert.deepEqual(slugs('bank', 'финансы'), ['1f3e6']);
});

test('a short translation can help, partial matches on unknown phrases cannot', () => {
  assert.deepEqual(slugs('pomme', 'яблоко'), ['1f34e', '1f34f']);
  assert.deepEqual(slugs('red herring quantum oscillator', 'red'), []);
  assert.deepEqual(slugs('the quaternary pineapple hypothesis'), []);
  assert.deepEqual(slugs('   ', 'apple'), []);
});

test('the index references exactly the shipped illustrations and the shared validator accepts them', async () => {
  const dir = new URL('../public/card-pictograms/', import.meta.url);
  const rows = JSON.parse(await readFile(new URL('../src/pictogram-data.json', import.meta.url), 'utf8'));
  const files = (await readdir(dir)).filter(file => file.endsWith('.webp')).sort();
  assert.deepEqual(files, rows.map(([id]) => id + '.webp').sort());
  assert.ok(files.length > 1000);
  for (const file of files) assert.ok(isPictogramPath('/card-pictograms/' + file), file);
  for (const path of ['missing.webp', '1f34e.svg', '../card-colors/red.png', '1f34e.webp?override', '1f34e.webp\n']) {
    assert.equal(isPictogramPath('/card-pictograms/' + path), false);
  }
  const sample = await readFile(new URL('jealous-couple.webp', dir));
  assert.equal(sample.toString('ascii', 0, 4), 'RIFF');
  assert.equal(sample.toString('ascii', 8, 12), 'WEBP');
});
