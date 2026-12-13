import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { loadModule } from './load-module.mjs';

const { api, loadSession } = await loadModule('src/data.ts');
const { watchSession, notifySessionChange } = await loadModule('src/session-sync.ts');

test('a background session check cannot change the owner of outgoing edits', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ draftScope: 'owner' }));
  await loadSession('/session', new AbortController().signal);
  fetch.mock.mockImplementation(async () => Response.json({ draftScope: 'other' }));
  await api('/session');
  await api('/decks', 'POST', {});
  await api('/auth/login', 'POST', {});
  assert.equal(fetch.mock.calls[2].arguments[1].headers['X-Cardly-Account'], 'owner');
  assert.equal(fetch.mock.calls[3].arguments[1].headers['X-Cardly-Account'], undefined);
});

test('tab notifications recheck the server, ignore network failures and stop after unmount', async t => {
  const original = { window: globalThis.window, document: globalThis.document, location: globalThis.location };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const channels = new Set();
  class Channel extends EventTarget {
    constructor() { super(); channels.add(this); }
    postMessage() { for (const other of channels) if (other !== this) other.dispatchEvent(new Event('message')); }
    close() { channels.delete(this); }
  }
  const reload = t.mock.fn();
  globalThis.window = Object.assign(new EventTarget(), { BroadcastChannel: Channel });
  globalThis.document = new EventTarget();
  globalThis.location = { reload };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ draftScope: 'owner', verificationPending: false }));
  const expired = [];
  const verified = [];
  const stop = watchSession('owner', value => expired.push(value), value => verified.push(!value));
  window.dispatchEvent(new Event('cardly:sign-in'));
  notifySessionChange();
  await setImmediate();
  assert.deepEqual(expired, [true, false]);
  assert.deepEqual(verified, [true]);
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError('offline'); });
  notifySessionChange();
  await setImmediate();
  assert.equal(reload.mock.callCount(), 0);
  fetch.mock.mockImplementation(async () => Response.json({ draftScope: null }));
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  await setImmediate();
  assert.equal(reload.mock.callCount(), 1);
  notifySessionChange();
  stop();
  await setImmediate();
  assert.equal(channels.size, 0);
  assert.equal(reload.mock.callCount(), 1);
});
