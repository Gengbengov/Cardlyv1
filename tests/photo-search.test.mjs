import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { build } from 'vite';

// Run with node tests/photo-search.test.mjs. Load the actual browser code without a server.
const [bundle] = await build({ configFile: false, logLevel: 'silent', build: {
  target: 'es2022', write: false, minify: false, lib: { entry: 'src/image-search.ts', formats: ['es'] },
} });
const code = Buffer.from(bundle.output[0].code).toString('base64');
const { searchImages } = await import('data:text/javascript;base64,' + code);
const previousFetch = globalThis.fetch;
const previousLocation = globalThis.location;
globalThis.location = { origin: 'https://cardly.test' };
after(() => {
  globalThis.fetch = previousFetch;
  if (previousLocation) globalThis.location = previousLocation;
  else delete globalThis.location;
});

const preview = (file, size = '330px') =>
  `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}.jpg/${size}-${file}.jpg`;
const article = (title, file, additional = {}) =>
  ({ ns: 0, title, thumbnail: { source: preview(file) }, ...additional });

function providers({ wikipedia, commons = () => [], openverse = () => [] }) {
  const calls = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    const p = url.searchParams;
    calls.push(url);
    assert.equal(options.credentials, 'omit');
    let data;
    if (url.hostname === 'commons.wikimedia.org') {
      const files = commons(p);
      if (files instanceof Response) return files;
      data = { query: { pages: files.map((file) => ({ imageinfo: [{ thumburl: preview(file, '180px') }] })) } };
    } else if (url.hostname === 'api.openverse.org') {
      const result = openverse(p);
      if (result instanceof Response) return result;
      data = { results: result };
    } else {
      assert.ok(['en.wikipedia.org', 'ru.wikipedia.org'].includes(url.hostname));
      assert.equal(p.get('pilicense'), 'free');
      assert.equal(p.get('redirects'), '1');
      assert.deepEqual(p.get('ppprop').split('|').sort(), ['disambiguation', 'wikibase_item']);
      const result = wikipedia(p.get('titles'), url.hostname);
      if (result instanceof Response) return result;
      data = { query: { pages: result ? [result] : [] } };
    }
    return Response.json(data);
  };
  return calls;
}

const signal = new AbortController().signal;

test('lead image and files depicting its subject come first, without further text searches', async () => {
  const calls = providers({
    wikipedia: () => article('Kingfisher', 'Bird', { pageprops: { wikibase_item: 'Q83122' } }),
    commons: () => ['Bird', 'B', 'C', 'D', 'E', 'F'],
  });
  const first = await searchImages('kingfisher', signal);
  assert.equal(first[0].title, 'Kingfisher');
  assert.equal(first.length, 6);
  assert.equal(first.filter(({ url }) => url.includes('/Bird.jpg/')).length, 1);
  assert.deepEqual(await searchImages('kingfisher', signal), first);
  assert.equal(calls.length, 2);
  assert.match(calls[1].searchParams.get('gsrsearch'), /haswbstatement:P180=Q83122$/);
});

test('only a translation linked back to the term can select a different sense', async () => {
  providers({ wikipedia: (title, host) => {
    if (host === 'en.wikipedia.org') return article('Crane', 'ListIcon', { pageprops: { disambiguation: '' } });
    if (title === 'журавль') return article('Журавлиные', 'CraneBird', { langlinks: [{ lang: 'en', title: 'Crane (bird)' }] });
    if (title === 'подъёмный кран') return article('Подъёмный кран', 'CraneMachine', { langlinks: [{ lang: 'en', title: 'Crane (machine)' }] });
    return article('Велосипед', 'Bicycle', { langlinks: [{ lang: 'en', title: 'Bicycle' }] });
  } });
  assert.match((await searchImages('crane', signal, 'журавль'))[0].url, /CraneBird/);
  assert.match((await searchImages('crane', signal, 'подъёмный кран'))[0].url, /CraneMachine/);
  assert.deepEqual(await searchImages('crane', signal, 'велосипед'), []);
});

test('a verified translation without a thumbnail supplies its own subject and drops the wrong lead', async () => {
  const calls = providers({
    wikipedia: (_, host) => host === 'en.wikipedia.org'
      ? article('Bat', 'FlyingBat', { pageprops: { wikibase_item: 'Q28425' } })
      : { ns: 0, title: 'Бейсбольная бита', pageprops: { wikibase_item: 'Q809702' },
          langlinks: [{ lang: 'en', title: 'Baseball bat' }] },
    commons: () => ['SportEquipment'],
  });
  assert.deepEqual((await searchImages('bat', signal, 'бейсбольная бита')).map(({ title }) => title), ['SportEquipment']);
  assert.equal(calls.length, 3);
  assert.match(calls[2].searchParams.get('gsrsearch'), /haswbstatement:P180=Q809702$/);
});

test('empty depicts metadata falls back to a text search for the resolved meaning', async () => {
  const calls = providers({
    wikipedia: () => ({ ns: 0, title: 'Double bass', pageprops: { wikibase_item: 'Q80067' } }),
    commons: (p) => p.get('gsrsearch').includes('haswbstatement:') ? [] : ['Musician'],
  });
  assert.deepEqual((await searchImages('contrabass', signal)).map(({ title }) => title), ['Musician']);
  assert.equal(calls.length, 3);
  assert.match(calls[1].searchParams.get('gsrsearch'), /haswbstatement:P180=Q80067$/);
  assert.match(calls[2].searchParams.get('gsrsearch'), / double bass$/);
});

test('search expressions cannot be supplied by a user or malformed article metadata', async () => {
  const calls = providers({
    wikipedia: () => ({ ns: 0, title: 'Fork', pageprops: { wikibase_item: 'Q146 Q999' } }),
    commons: () => ['Photo'],
  });
  for (const input of ['haswbstatement:P180=Q146', 'Q146']) {
    assert.equal((await searchImages(input, signal)).length, 1);
  }
  const expressions = calls.filter((url) => url.hostname === 'commons.wikimedia.org').map((url) => url.searchParams.get('gsrsearch'));
  assert.equal(expressions.length, 2);
  assert.ok(expressions.every((value) => !value.includes('haswbstatement:')));
});

test('missing pages, disambiguation and images off Commons keep the normal fallback', async () => {
  const id = '7992f788-c8f6-459c-8186-b87edfb6bebe';
  providers({
    wikipedia: (title) => title === 'пальто' ? { ...article('Пальто', 'Coat'), thumbnail: { source: 'https://example.com/photo.jpg' } }
      : title === 'nonsense-term' ? null : article('Mercury', 'Icon', { pageprops: { disambiguation: '' } }),
    openverse: () => [{ id, title: 'Matched photograph', filetype: 'jpeg' }],
  });
  for (const query of ['пальто', 'nonsense-term', 'mercury']) {
    assert.deepEqual(await searchImages(query, signal), [{ url: `https://api.openverse.org/v1/images/${id}/thumb/`, title: 'Matched photograph' }]);
  }
});

test('aborting in-flight requests cannot cache results or start the fallback', async () => {
  const controller = new AbortController();
  const hosts = [];
  globalThis.fetch = (input, { signal }) => new Promise((_, reject) => {
    hosts.push(new URL(input).hostname);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const pending = searchImages('king penguin', controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(hosts, ['en.wikipedia.org']);
  providers({ wikipedia: () => article('King penguin', 'Penguin') });
  assert.match((await searchImages('king penguin', signal))[0].url, /Penguin/);
});

test('a temporary collection failure still returns the available article photograph', async () => {
  providers({
    wikipedia: () => article('Astrolabe', 'Astrolabe'),
    commons: () => new Response(null, { status: 502 }),
    openverse: () => new Response(null, { status: 502 }),
  });
  assert.deepEqual(await searchImages('astrolabe', signal), [{ title: 'Astrolabe', url: preview('Astrolabe') }]);
});

test('article Retry-After skips only that language host on later searches', async () => {
  const calls = providers({
    wikipedia: (_, host) => host === 'en.wikipedia.org'
      ? new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
      : article('Гитара', 'Guitar'),
    commons: () => ['Instrument'],
  });
  for (const query of ['harpsichord', 'clarinet']) assert.equal((await searchImages(query, signal))[0].title, 'Instrument');
  assert.equal((await searchImages('гитара', signal))[0].title, 'Гитара');
  assert.equal(calls.filter((url) => url.hostname === 'en.wikipedia.org').length, 1);
  assert.equal(calls.filter((url) => url.hostname === 'commons.wikimedia.org').length, 3);
});

test('rate-limited structured search respects Commons Retry-After and retains available leads', async () => {
  const calls = providers({
    wikipedia: (title) => article(title, 'Cat', { pageprops: { wikibase_item: 'Q146' } }),
    commons: () => new Response(null, { status: 429, headers: { 'Retry-After': '90' } }),
  });
  for (const query of ['кошка', 'кот']) assert.deepEqual((await searchImages(query, signal)).map(({ title }) => title), [query]);
  const mediaCalls = calls.filter((url) => url.hostname === 'commons.wikimedia.org');
  assert.equal(mediaCalls.length, 1);
  assert.match(mediaCalls[0].searchParams.get('gsrsearch'), /haswbstatement:P180=Q146$/);
});
