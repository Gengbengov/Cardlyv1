import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';

const { readDraft, draftKey, storeDraft, hasDrafts, draftSlots, clearDrafts } = await loadModule('src/drafts.ts');
const { canLeaveSilently, guardNavigation, mayLeave, releaseNavigation } = await loadModule('src/navigation.ts');

function mockStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  });
  const storage = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  };
  Object.defineProperty(globalThis, 'sessionStorage', { value: storage, configurable: true });
  return storage;
}

test('editor drafts are scoped by account and deck and removed on save or logout', (t) => {
  const storage = mockStorage(t);
  const one = draftKey('first', 'new');
  const two = draftKey('second', 'new');
  const example = draftKey('first', 'example');
  const draft = { id: randomUUID(), revision: null, title: 'Урок', description: '',
    cards: [{ term: 'cloud', definition: 'облако', imageUrl: '/card-pictograms/2601.webp' }] };
  assert.equal(readDraft(one), null);
  assert.ok(storeDraft(one, draft));
  assert.ok(hasDrafts('first'));
  assert.equal(hasDrafts('second'), false);
  assert.equal(readDraft(two), null);
  assert.deepEqual(readDraft(one), draft);
  assert.ok(storeDraft(two, draft));
  assert.ok(storeDraft(example, draft));
  assert.deepEqual(draftSlots('first'), new Set(['new', 'example']));
  assert.ok(storeDraft(one, null));
  assert.equal(readDraft(one), null);
  assert.deepEqual(readDraft(example), draft);
  storage.setItem('unrelated', 'untouched');
  clearDrafts('first');
  assert.equal(readDraft(example), null);
  assert.deepEqual(readDraft(two), draft);
  assert.equal(storage.getItem('unrelated'), 'untouched');
});

test('corrupt or disabled tab storage never prevents editing', (t) => {
  const storage = mockStorage(t);
  const key = draftKey('test', 'example');
  assert.equal(draftKey(null, 'new'), null);
  assert.equal(readDraft(null), null);
  storage.setItem(key, '{corrupt');
  assert.equal(readDraft(key), null);
  const partial = { id: randomUUID(), revision: 2, title: 'Lesson', description: '' };
  for (const cards of [null, [], [null], [42], [{}], Array(101).fill({ term: '', definition: '' })]) {
    storeDraft(key, { ...partial, cards });
    assert.equal(readDraft(key), null);
  }
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw Error('unavailable'); } });
  assert.equal(readDraft(key), null);
  assert.equal(storeDraft(key, partial), false);
  assert.equal(hasDrafts('test'), false);
  clearDrafts('test');
});

test('an unsaved editor or training can block navigation, including browser exits', (t) => {
  const previous = globalThis.window;
  const browser = new EventTarget();
  globalThis.window = browser;
  t.after(() => {
    releaseNavigation();
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  });
  let prompts = 0;
  browser.confirm = () => { prompts++; return false; };
  const flush = guardNavigation(() => null);
  assert.equal(canLeaveSilently(), true);
  assert.ok(mayLeave());
  assert.equal(prompts, 0);
  const protect = guardNavigation(() => 'Unsaved changes');
  flush();
  assert.equal(canLeaveSilently(), false);
  assert.equal(prompts, 0);
  assert.equal(mayLeave(), false);
  assert.equal(prompts, 1);
  const event = new Event('beforeunload', { cancelable: true });
  Object.defineProperty(event, 'returnValue', { writable: true });
  assert.equal(browser.dispatchEvent(event), false);
  assert.equal(event.returnValue, true);
  protect();
  assert.ok(mayLeave());
  assert.equal(browser.dispatchEvent(new Event('beforeunload', { cancelable: true })), true);
});
