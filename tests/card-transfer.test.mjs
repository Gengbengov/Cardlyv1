import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';

const { parseCards, serializeCards } = await loadModule('src/card-transfer.ts');

test('TSV keeps quoted fields, line breaks and image attribution on both sides', () => {
  const cards = [
    { term: 'hello', definition: 'здравствуйте' },
    { term: 'say "hello"\tto someone', definition: 'поздороваться\nс кем-либо' },
    { term: 'apple', definition: 'яблоко', imageUrl: '/card-pictograms/1f34e.webp',
      termImageUrl: '/card-pictograms/1f34f.webp', imageSource: 'https://example.org/red', termImageSource: 'https://example.org/green' },
    { term: 'tree', definition: 'дерево', termImageUrl: '/api/images/photos/6f895876-8577-4dbc-a3e1-aa24bc65e8a0' },
  ];
  const tsv = serializeCards(cards);
  assert.ok(tsv.startsWith('hello\tздравствуйте\r\n'));
  assert.deepEqual(parseCards('\uFEFF' + tsv + '\r\n'), cards);
});

test('import checks available capacity before parsing surplus cards', () => {
  const block = 'one\tодин\n\ntwo\tдва\n';
  assert.equal(parseCards(block, 2).length, 2);
  assert.throws(() => parseCards(block, 1), /100 карточек/);
  assert.throws(() => parseCards(block, 0), /100 карточек/);
  assert.equal(parseCards(block.repeat(50)).length, 100);
  assert.throws(() => parseCards(block.repeat(51)), /100 карточек/);
});

test('malformed TSV reports the affected record without silently discarding data', () => {
  assert.throws(() => parseCards('one\tодин\n"unfinished\tдва'), /записи 2/);
  assert.throws(() => parseCards('one\tодин\ntwo\t'), /записи 2/);
  assert.throws(() => parseCards('one\tодин\t\t\thttps://example.org/image'), /записи 1/);
  assert.throws(() => parseCards('x'.repeat(501) + '\tодин'), /Запись 1/);
  assert.throws(() => parseCards(' \r\n\r\n'), /хотя бы одну/);
});
