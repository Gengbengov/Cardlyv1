import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';

const { a2Frame } = await loadModule('worker/a2-grammar.ts');
const { practiceForWord } = await loadModule('worker/word-sentences.ts');
const { sentenceLevels } = await loadModule('src/word-practice.ts');

const grammarSource = await readFile(new URL('../worker/a2-grammar.ts', import.meta.url), 'utf8');
const tags = [...grammarSource.matchAll(/^  ([a-z]+): \[/gm)].map(match => match[1]);
const questionTags = new Set(['d', 'a', 'r', 'y', 'z', 'l', 'qa', 'qw', 'qq', 'modal', 'whose']);

test('A2 grammar inventory has a frame and a selected example for every tag', async () => {
  const { scenes, words } = JSON.parse(await readFile(new URL('../worker/word-scenes/a2.json', import.meta.url)));
  const counts = new Map(tags.map(tag => [tag, 0]));
  for (const [tag] of scenes) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  assert.equal(tags.length, 76);
  assert.equal(new Set(tags).size, tags.length);
  for (const tag of tags) {
    const frame = a2Frame(tag);
    assert.ok(frame, `missing frame for ${tag}`);
    assert.ok(counts.get(tag) > 0, `missing A2 scenes for ${tag}`);
  }
  for (const level of sentenceLevels) {
    const data = level === 'a2' ? { words } : JSON.parse(await readFile(new URL('../worker/word-scenes/' + level + '.json', import.meta.url)));
    for (const term of Object.keys(data.words)) assert.ok(practiceForWord(level, term), `${level}/${term}`);
  }
});

test('A2 has both the Cardly extras and the Cambridge-oriented question and statement families', async () => {
  const { scenes } = JSON.parse(await readFile(new URL('../worker/word-scenes/a2.json', import.meta.url)));
  const tags = new Set(scenes.map(([tag]) => tag));
  assert.ok(tags.has('u'), 'used to extra is absent');
  assert.ok(tags.has('may'), 'might/may possibility extra is absent');
  assert.ok([...questionTags].every(tag => tags.has(tag)), 'an A2 question family is absent');
  assert.ok([...tags].some(tag => !questionTags.has(tag)), 'statement families are absent');
});
