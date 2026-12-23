import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';
import sharp from 'sharp';

const { readPhoto, preparePhoto, storePhoto } = await loadModule('worker/photo-uploads.ts');
const request = (data, type, extra = {}) => new Request('https://cardly.test/api/images/upload', {
  method: 'POST', headers: { 'Content-Type': type, ...extra }, body: data, duplex: 'half',
});
const blob = (data, type) => readPhoto(request(data, type));
const expectStatus = (status) => (error) => error.status === status;

// Exercise the same decoder used for offline Images development. Include output
// metadata deliberately so the storage boundary has to remove it.
function localImages() {
  const sizes = [];
  return {
    sizes,
    async info(stream) {
      const data = Buffer.from(await new Response(stream).arrayBuffer());
      const { format, width, height } = await sharp(data).metadata();
      return { format: 'image/' + format, width, height, fileSize: data.length };
    },
    input(stream) {
      return { transform({ width, height, fit }) {
        assert.equal(fit, 'scale-down');
        sizes.push(width);
        return { async output({ format, quality, anim }) {
          assert.equal(format, 'image/webp');
          assert.equal(anim, false);
          const data = Buffer.from(await new Response(stream).arrayBuffer());
          let result;
          try {
            result = await sharp(data, { autoOrient: true })
              .resize(width, height, { fit: 'inside', withoutEnlargement: true }).webp({ quality })
              .withExifMerge({ IFD0: { Copyright: 'metadata fixture' } }).toBuffer();
          } catch (error) {
            throw Object.assign(error, { code: 9412 });
          }
          return { response: () => new Response(result) };
        } };
      } };
    },
  };
}

test('stores a portrait WebP with no embedded metadata after applying camera orientation', async () => {
  const source = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: 'orange' } })
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 0/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '10/1 0/1 0/1' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const webp = await preparePhoto(localImages(), await blob(source, 'image/jpeg'));
  const metadata = await sharp(webp).metadata();
  assert.deepEqual([metadata.format, metadata.width, metadata.height], ['webp', 720, 960]);
  for (const tag of ['exif', 'xmp', 'icc', 'iptc', 'orientation']) assert.equal(metadata[tag], undefined);
  assert.ok(webp.byteLength <= 200 * 1024);
});

test('accepts PNG and WebP, preserves transparency and leaves small dimensions intact', async () => {
  for (const format of ['png', 'webp']) {
    const source = await sharp({ create: { width: 31, height: 47, channels: 4, background: '#34567880' } })
      .toFormat(format).toBuffer();
    const webp = await preparePhoto(localImages(), await blob(source, 'image/' + format));
    const { data, info } = await sharp(webp).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels, data[3]], [31, 47, 4, 128]);
  }
});

test('rejects text labelled JPEG, a truncated JPEG and dimensions over 24 megapixels', async () => {
  await assert.rejects(blob('plain text', 'image/jpeg'), expectStatus(415));
  const source = await sharp({ create: { width: 256, height: 256, channels: 3, background: 'blue' } }).jpeg().toBuffer();
  await assert.rejects(blob(source, 'image/png'), expectStatus(415));
  const truncated = source.subarray(0, source.length - 100);
  await assert.rejects(blob(truncated, 'image/jpeg'), expectStatus(422));
  // The dimensions and end marker are intact, but decoding the pixels fails.
  const damaged = Buffer.concat([truncated, source.subarray(-2)]);
  assert.equal((await sharp(damaged).metadata()).width, 256);
  await assert.rejects(preparePhoto(localImages(), await blob(damaged, 'image/jpeg')), expectStatus(422));
  const oversized = await sharp({ create: { width: 6000, height: 4001, channels: 3, background: 'white' } })
    .png().toBuffer();
  const images = localImages();
  await assert.rejects(preparePhoto(images, await blob(oversized, 'image/png')), expectStatus(413));
  assert.deepEqual(images.sizes, []);
});

test('limits actual streamed bytes even with a missing or incorrect Content-Length', async () => {
  for (const headers of [{}, { 'Content-Length': '100' }]) {
    const stream = new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array(8 * 1024 * 1024));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    } });
    await assert.rejects(readPhoto(request(stream, 'image/jpeg', headers)), expectStatus(413));
  }
});

test('retries compression for high-entropy photographs until the saved WebP fits', async () => {
  const source = await sharp(randomBytes(960 * 960 * 3), { raw: { width: 960, height: 960, channels: 3 } })
    .png().toBuffer();
  const images = localImages();
  const webp = await preparePhoto(images, await blob(source, 'image/png'));
  assert.ok(images.sizes.length > 1);
  assert.ok(webp.byteLength <= 200 * 1024);
});

// Run the Worker's SQL against the actual schema on Node versions with built-in SQLite.
const sqlite = process.getBuiltinModule('node:sqlite');
const sqliteTest = { skip: !sqlite && 'Requires node:sqlite' };

async function photoApp(t, beforeCleanupMigration) {
  const { default: app } = await loadModule('worker/index.ts');
  const db = new sqlite.DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrations = (await readdir(new URL('../migrations/', import.meta.url))).filter(name => name.endsWith('.sql')).sort();
  const cleanupIndex = migrations.indexOf('0009_photo_cleanup.sql');
  assert.ok(cleanupIndex > 0);
  for (const file of migrations.slice(0, cleanupIndex)) {
    db.exec(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  const objects = new Map();
  const env = {
    DB: {
      batch(statements) {
        db.exec('BEGIN');
        try {
          const results = statements.map(statement => statement.all());
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
      prepare(sql) {
        const statement = db.prepare(sql);
        return { bind(...values) {
          const args = sql.includes('?1') ? [Object.fromEntries(values.map((v, i) => [i + 1, v]))] : values;
          return {
            all: () => ({ results: statement.all(...args) }),
            first: () => statement.get(...args),
            run: () => ({ meta: statement.run(...args) }),
          };
        } };
      },
    },
    CARD_PHOTOS: {
      put(key, bytes, options) {
        assert.equal(options.httpMetadata.contentType, 'image/webp');
        objects.set(key, bytes);
      },
      get(key) {
        const bytes = objects.get(key);
        return bytes ? { body: new Response(bytes).body } : null;
      },
      delete(keys) {
        for (const key of keys) objects.delete(key);
      },
    },
    IMAGES: localImages(),
  };
  function account(id) {
    const token = randomBytes(32).toString('hex');
    const hash = createHash('sha256').update(token).digest('hex');
    db.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?)').run(id, id + '@cardly.test', id);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash, id, Date.now() + 60000);
    return 'cardly_session=' + token;
  }
  const alice = account('alice');
  const bob = account('bob');
  beforeCleanupMigration?.(db, objects);
  for (const file of migrations.slice(cleanupIndex)) {
    db.exec(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  const cleanup = scheduledTime => app.scheduled({ scheduledTime }, env);
  const photo = id => db.prepare('SELECT * FROM uploaded_photos WHERE id = ?').get(id);
  return { app, db, env, objects, alice, bob, cleanup, photo };
}

test('the editor offers personal uploads only when both storage and image processing are attached', sqliteTest, async (t) => {
  const { app, env, alice } = await photoApp(t);
  const uploads = async bindings => {
    const response = await app.request('https://cardly.test/api/session', { headers: { cookie: alice } }, bindings);
    assert.equal(response.status, 200);
    return (await response.json()).photoUploads;
  };
  assert.equal(await uploads(env), true);
  assert.equal(await uploads({ ...env, IMAGES: undefined }), false);
  assert.equal(await uploads({ ...env, CARD_PHOTOS: undefined }), false);
  assert.equal(await uploads({ DB: env.DB }), false);
});

test('upload route enforces Origin, session and per-account limits and stores only the converted photo', sqliteTest, async (t) => {
  const { app, db, env, objects, alice, bob } = await photoApp(t);
  const source = await sharp({ create: { width: 680, height: 680, channels: 3, background: 'blue' } })
    .png({ compressionLevel: 0 }).toBuffer();
  assert.ok(source.length > 1_200_000);
  const upload = (cookie, origin = 'https://cardly.test') =>
    app.request(request(source, 'image/png', { cookie, origin }), {}, env);
  assert.equal((await upload('')).status, 401);
  assert.equal((await upload(alice, 'https://other.test')).status, 403);
  assert.equal(objects.size, 0);

  const response = await upload(alice);
  assert.equal(response.status, 201);
  const saved = await response.json();
  const bytes = objects.get(saved.id + '.webp');
  assert.equal(saved.originalSize, source.length);
  assert.equal(saved.size, bytes.length);
  assert.ok(saved.size <= 200 * 1024);
  assert.equal((await sharp(bytes).metadata()).format, 'webp');
  const row = db.prepare('SELECT * FROM uploaded_photos WHERE id = ?').get(saved.id);
  assert.deepEqual([row.owner_id, row.byte_size, row.stored], ['alice', saved.size, 1]);
  assert.deepEqual(await (await upload(alice)).json(), saved);
  assert.equal(objects.size, 1);

  db.prepare('UPDATE photo_upload_quota SET uses = 20 WHERE user_id = ?').run('alice');
  assert.equal((await upload(alice)).status, 429);
  const other = await upload(bob);
  assert.equal(other.status, 201);
  assert.notEqual((await other.json()).id, saved.id);
  assert.equal(objects.size, 2);
});

test('only owners attach photos and group access follows the saved cards on both sides', sqliteTest, async (t) => {
  const { app, env, objects, alice, bob } = await photoApp(t);
  const origin = 'https://cardly.test';
  const call = (cookie, path, method = 'GET', body) => app.request(origin + '/api' + path, {
    method, headers: { origin, cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }, env);
  const source = await sharp({ create: { width: 70, height: 90, channels: 3, background: 'green' } }).jpeg().toBuffer();
  const upload = await app.request(request(source, 'image/jpeg', { origin, cookie: alice }), {}, env);
  const { id } = await upload.json();
  const path = '/images/photos/' + id;
  const url = '/api' + path;
  const owner = await call(alice, path);
  assert.equal(owner.status, 200);
  assert.equal(owner.headers.get('content-type'), 'image/webp');
  assert.match(owner.headers.get('cache-control'), /no-store/);
  assert.deepEqual(new Uint8Array(await owner.arrayBuffer()), objects.get(id + '.webp'));
  assert.equal((await call('', path)).status, 401);
  assert.equal((await call(bob, path)).status, 404);

  const card = { term: 'leaf', definition: 'лист' };
  const deck = { id: crypto.randomUUID(), title: 'Природа', description: '', cards: [{ ...card, termImageUrl: url }] };
  assert.equal((await call(alice, '/decks', 'POST', deck)).status, 201);
  const deckPath = '/decks/' + deck.id;
  assert.deepEqual((await (await call(alice, deckPath)).json()).cards, deck.cards);
  const group = { id: crypto.randomUUID(), name: 'Класс' };
  const groupPath = '/groups/' + group.id;
  assert.equal((await call(alice, '/groups', 'POST', group)).status, 201);
  assert.equal((await call(alice, groupPath + '/decks', 'POST', { deckId: deck.id })).status, 200);
  assert.equal((await call(bob, path)).status, 404);
  const { inviteToken } = await (await call(alice, groupPath + '/invite', 'POST')).json();
  assert.equal((await call(bob, '/groups/join', 'POST', { token: inviteToken })).status, 200);
  assert.equal((await call(bob, path)).status, 200);

  const copy = { ...deck, id: crypto.randomUUID() };
  assert.equal((await call(bob, '/decks', 'POST', copy)).status, 400);
  assert.equal((await call(bob, '/decks', 'POST', { ...copy, cards: [card] })).status, 201);
  assert.equal((await call(bob, '/decks/' + copy.id, 'PUT', { ...copy, revision: 1 })).status, 400);
  const change = (revision, next) => call(alice, deckPath, 'PUT', { ...deck, revision, cards: [next] });
  assert.equal((await change(1, { ...card, imageUrl: url })).status, 200);
  assert.equal((await call(bob, path)).status, 200);
  assert.equal((await change(2, card)).status, 200);
  assert.equal((await call(bob, path)).status, 404);
  assert.equal((await change(3, { ...card, imageUrl: url })).status, 200);
  assert.equal((await call(alice, groupPath + '/decks/' + deck.id, 'DELETE')).status, 200);
  assert.equal((await call(bob, path)).status, 404);
});

const day = 86_400_000;

test('migration protects photos across decks and both sides, starting grace at the last removal', sqliteTest, async (t) => {
  const shared = crypto.randomUUID();
  const unused = crypto.randomUUID();
  const url = '/api/images/photos/' + shared;
  const card = { term: 'leaf', definition: 'лист' };
  const { db, objects, cleanup, photo } = await photoApp(t, (db, objects) => {
    for (const id of [shared, unused]) {
      db.prepare(`INSERT INTO uploaded_photos (id, owner_id, content_hash, byte_size, stored, created_at)
        VALUES (?, 'alice', ?, 1, 1, 1)`).run(id, id);
      objects.set(id + '.webp', new Uint8Array(1));
    }
    const insert = db.prepare(`INSERT INTO decks (id, owner_id, title, description, cards_json, card_count, updated_at)
      VALUES (?, 'alice', 'Nature', '', ?, 1, 1)`);
    insert.run('first', JSON.stringify([{ ...card, imageUrl: url, termImageUrl: url }]));
    insert.run('second', JSON.stringify([{ ...card, termImageUrl: url }]));
  });
  assert.equal(photo(shared).unused_since, null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM deck_photos').get().n, 2);
  const migrated = photo(unused).unused_since;
  assert.ok(migrated > photo(unused).created_at);
  await cleanup(migrated + day - 1);
  assert.equal(objects.size, 2);
  db.prepare('DELETE FROM decks WHERE id = ?').run('second');
  const change = fields => db.prepare("UPDATE decks SET cards_json = ? WHERE id = 'first'")
    .run(JSON.stringify([{ ...card, ...fields }]));
  change({ imageUrl: url });
  await cleanup(migrated + day);
  assert.equal(photo(unused), undefined);
  assert.equal(objects.has(unused + '.webp'), false);
  assert.equal(photo(shared).unused_since, null);
  change({ imageUrl: '/card-colors/blue.png' });
  const detached = photo(shared).unused_since;
  assert.ok(detached >= migrated);
  await cleanup(detached + day - 1);
  assert.ok(objects.has(shared + '.webp'));
  change({ termImageUrl: url });
  await cleanup(detached + day);
  assert.equal(photo(shared).unused_since, null);
  assert.ok(objects.has(shared + '.webp'));
  db.exec('DELETE FROM decks');
  await cleanup(photo(shared).unused_since + day);
  assert.equal(objects.size, 0);
  assert.equal(photo(shared), undefined);
});

test('unsaved uploads expire, duplicate uploads renew grace, and interrupted uploads are reclaimed', sqliteTest, async (t) => {
  const { db, env, objects, cleanup, photo } = await photoApp(t);
  const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).webp().toBuffer();
  const upload = () => storePhoto(env.DB, env.CARD_PHOTOS, 'alice', webp);
  const id = await upload();
  db.prepare('UPDATE uploaded_photos SET unused_since = 1 WHERE id = ?').run(id);
  assert.equal(await upload(), id);
  const renewed = photo(id).unused_since;
  assert.ok(renewed > 1);
  const interrupted = crypto.randomUUID();
  db.prepare(`INSERT INTO uploaded_photos (id, owner_id, content_hash, byte_size, created_at)
    VALUES (?, 'bob', 'partial', ?, 1)`).run(interrupted, webp.length);
  objects.set(interrupted + '.webp', webp);
  await cleanup(renewed + day - 1);
  assert.equal(objects.has(interrupted + '.webp'), false);
  assert.equal(photo(interrupted), undefined);
  assert.ok(objects.has(id + '.webp'));
  await cleanup(renewed + day);
  assert.equal(objects.size, 0);
  assert.equal(photo(id), undefined);
});

test('cleanup retries D1 and R2 failures without deleting a concurrent re-upload', sqliteTest, async (t) => {
  const { db, env, objects, cleanup, photo } = await photoApp(t);
  const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } }).webp().toBuffer();
  const upload = () => storePhoto(env.DB, env.CARD_PHOTOS, 'alice', webp);
  const old = await upload();
  db.prepare('UPDATE uploaded_photos SET unused_since = 1 WHERE id = ?').run(old);
  const pending = () => db.prepare('SELECT id FROM pending_photo_deletions').get()?.id;
  db.exec(`CREATE TRIGGER fail_queue BEFORE INSERT ON pending_photo_deletions
    BEGIN SELECT RAISE(ABORT, 'queue failed'); END;`);
  await assert.rejects(cleanup(day + 1), /queue failed/);
  assert.ok(photo(old) && objects.has(old + '.webp'));
  db.exec('DROP TRIGGER fail_queue');

  const remove = env.CARD_PHOTOS.delete;
  let replacement;
  env.CARD_PHOTOS.delete = async () => {
    replacement = await upload();
    throw new Error('R2 offline');
  };
  await assert.rejects(cleanup(day + 1), /R2 offline/);
  assert.equal(photo(old), undefined);
  assert.equal(pending(), old);
  assert.notEqual(replacement, old);
  assert.equal(objects.size, 2);

  env.CARD_PHOTOS.delete = remove;
  db.exec(`CREATE TRIGGER fail_ack BEFORE DELETE ON pending_photo_deletions
    BEGIN SELECT RAISE(ABORT, 'ack failed'); END;`);
  await assert.rejects(cleanup(day + 1), /ack failed/);
  assert.equal(objects.has(old + '.webp'), false);
  assert.equal(pending(), old);
  db.exec('DROP TRIGGER fail_ack');
  await cleanup(day + 1);
  assert.equal(pending(), undefined);
  assert.ok(photo(replacement) && objects.has(replacement + '.webp'));
});
