// A webmail's replayed headers vanish when the extension reloads and expire with time. Habeas gets fresh ones by
// letting the webmail's own page make a request: it opens the same page in a background tab, waits for the
// capture, closes the tab, and retries once. The user's own tab is never reloaded. Synthetic values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refreshMailSession } from '../src/lib/sessionrefresh.js';
import { fetchFromMailbox } from '../src/lib/mailfetch.js';
import { runCollection, phaseClock } from '../src/lib/mailbox.js';
import { collectionDef } from '../src/lib/mailbox.js';

const gmail = collectionDef('gmail');
const S = (v) => ({ byPath: {}, merged: { 'x-gmail-btai': 'b-' + v, 'x-framework-xsrf-token': 't-' + v }, ctx: {} });
const NONE = { byPath: {}, merged: {}, ctx: {} };

test('refreshMailSession: opens the webmail page in the background, waits for NEW headers, closes the tab', async () => {
  const opened = [], closed = [];
  let auth = S('old'), polls = 0;
  const ok = await refreshMailSession(gmail, { url: 'https://mail.google.com/mail/u/1/#inbox' }, {
    create: async (o) => { opened.push(o); return { id: 42 }; }, remove: async (id) => { closed.push(id); },
    load: async () => { if (++polls === 3) auth = S('new'); return auth; }, sleep: async () => {}, timeoutMs: 1000,
  });
  assert.equal(ok, true);
  assert.deepEqual(opened, [{ url: 'https://mail.google.com/mail/u/1/', active: false }], 'same account, background, no fragment');
  assert.deepEqual(closed, [42]);
});

// Gmail renders its first page from data embedded in the HTML: loading it sends no /sync/ request, so nothing
// is captured. A search does (i/bv + i/fd, verified 2026-12-14). Once the background tab has loaded, Habeas moves
// IT to a harmless search (fragment only: no reload), alternating two so each is a real change.
test('refreshMailSession: a webmail that needs a nudge gets searches in ITS background tab once loaded', async () => {
  const updates = [];
  let auth = NONE, status = 'loading', polls = 0, injected = 0;
  const ok = await refreshMailSession(gmail, { url: 'https://mail.google.com/mail/u/0/#inbox' }, {
    create: async () => ({ id: 9 }), remove: async () => {},
    getTab: async () => ({ id: 9, status }), update: async (id, o) => { assert.equal(injected, 1, 'capture scripts are in before the first search'); updates.push([id, o.url]); if (updates.length === 2) auth = S('new'); },
    inject: async (id) => { assert.equal(id, 9); injected++; },
    load: async () => { if (++polls === 2) status = 'complete'; return auth; }, sleep: async () => {}, timeoutMs: 1000, nudgeEvery: 0,
  });
  assert.equal(ok, true);
  assert.ok(updates.length >= 2);
  assert.ok(updates.every(([id]) => id === 9), 'only its own tab');
  assert.equal(new URL(updates[0][1]).hash !== new URL(updates[1][1]).hash, true, 'alternating, so each is a change');
  assert.ok(updates.every(([, u]) => u.startsWith('https://mail.google.com/mail/u/0/#search/')));
  assert.equal(injected, 1, 'injected once, not before every search');
});

test('refreshMailSession: gives up after the timeout, and still closes its tab', async () => {
  const closed = [];
  let t = 0;
  const ok = await refreshMailSession(gmail, { url: 'https://mail.google.com/mail/u/0/' }, {
    create: async () => ({ id: 7 }), remove: async (id) => { closed.push(id); },
    load: async () => S('old'), sleep: async (ms) => { t += ms; }, now: () => t, timeoutMs: 5000,
  });
  assert.equal(ok, false);
  assert.deepEqual(closed, [7]);
});

const record = { extra: { messageId: '<a1@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'gmail', account: 'me@example.com' }, attachment: { position: 1, name: 'inv.pdf' } } };
const tab = async () => ({ title: 'x - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/0/' });

test('fetchFromMailbox: no session → refreshes it once, then goes on', async () => {
  let auth = NONE, refreshed = 0;
  const net = Object.assign(async () => ({ ok: false, status: 500, json: async () => null, text: async () => '' }), { tabId: 3 });
  await assert.rejects(fetchFromMailbox(record, { resolveNet: async () => net, getTab: tab, loadAuth: async () => auth,
    refreshSession: async () => { refreshed++; auth = S('new'); return true; } }), (e) => e.code !== 'nosession');
  assert.equal(refreshed, 1, 'refreshed, then the search went ahead with the new headers');
});

test('fetchFromMailbox: refresh fails → the "reload the tab" answer; never more than one refresh', async () => {
  let refreshed = 0;
  const net = Object.assign(async () => ({ ok: false, status: 400, json: async () => ['er'], text: async () => '["er"]' }), { tabId: 3 });
  await assert.rejects(fetchFromMailbox(record, { resolveNet: async () => net, getTab: tab, loadAuth: async () => S('stale'),
    refreshSession: async () => { refreshed++; return true; } }), (e) => e.code === 'nosession');
  assert.equal(refreshed, 1, 'a stale session is refreshed once; still refused → give the message, no loop');
});

test('runCollection: no session → refresh, then index', async () => {
  let auth = NONE, refreshed = 0;
  const net = Object.assign(async () => ({ ok: true, status: 200, json: async () => [], text: async () => '[]' }), { tabId: 3 });
  const res = await runCollection({ id: 'g', def: 'gmail' }, {
    cfg: { collections: [], datasources: [] }, adapters: {}, resolveNet: async () => net, getTab: tab, loadAuth: async () => auth,
    refreshSession: async () => { refreshed++; auth = S('new'); return true; },
    getIdx: async () => ({}), saveIdx: async () => {}, saveCollection: async () => {}, listInto: async () => ({}),
  });
  assert.equal(refreshed, 1);
  assert.notEqual(res.status, 'nosession');
});

test('runCollection: a stale session (the webmail answers 400) → refresh once and retry; still refused → nosession', async () => {
  let refreshed = 0;
  const net = Object.assign(async () => ({ ok: false, status: 400, json: async () => ['er'], text: async () => '["er"]' }), { tabId: 3 });
  const res = await runCollection({ id: 'g', def: 'gmail' }, {
    cfg: { collections: [], datasources: [] }, adapters: {}, resolveNet: async () => net, getTab: tab, loadAuth: async () => S('stale'),
    refreshSession: async () => { refreshed++; return true; },
    getIdx: async () => ({}), saveIdx: async () => {}, saveCollection: async () => {}, listInto: async () => ({}),
  });
  assert.equal(refreshed, 1);
  assert.equal(res.status, 'nosession');
});

test('runCollection says how long each phase took, a renewed session apart from the reading', async () => {
  let auth = NONE, at = 1000;
  const net = Object.assign(async () => { at += 5; return { ok: true, status: 200, json: async () => [], text: async () => '[]' }; }, { tabId: 3 });
  const adapter = { id: 'energy-mail', via: 'collection', rule: { senders: ['energy.example'] } };
  const res = await runCollection({ id: 'g', def: 'gmail' }, {
    cfg: { collections: [{ id: 'g', def: 'gmail' }], datasources: [{ id: 'e', adapter: 'energy-mail', enabled: true }] }, adapters: { 'energy-mail': adapter },
    resolveNet: async () => net, getTab: tab, loadAuth: async () => auth, clock: phaseClock(() => at),
    refreshSession: async () => { at += 700; auth = S('new'); return true; },
    getIdx: async () => ({}), saveIdx: async () => { at += 30; }, saveCollection: async () => {}, listInto: async () => { at += 2000; return { listed: 0, new: 0 }; },
  });
  assert.equal(res.ms.session, 700);
  assert.ok(res.ms.mail > 0 && res.ms.mail < 700, 'the reading alone');
  assert.equal(res.ms.sources, 2000);
  assert.equal(res.derived[0].ms, 2000, 'and each source on its own');
});

import { mailCaptureConfig } from '../src/lib/mailbox.js';
test('mailCaptureConfig: what the in-page hook copies for each connected cookie-session webmail', () => {
  const c = mailCaptureConfig({ collections: [{ id: 'g', def: 'gmail' }, { id: 'o', def: 'outlook' }, { id: 'x', def: 'gmail', enabled: false }] });
  assert.equal(c.length, 1, 'Gmail only: Outlook has a bearer token the hook already captures; a disabled one counts once at most');
  assert.ok(c[0].hosts.includes('mail.google.com'));
  assert.deepEqual(c[0].paths, ['/sync/u/']);
  assert.deepEqual(c[0].replay, ['x-gmail-btai', 'x-framework-xsrf-token']);
  assert.deepEqual(mailCaptureConfig({}), []);
});

test('refreshMailSession: reports how far it got (for the activity log), success or not', async () => {
  let t = 0; const trace = [];
  await refreshMailSession(gmail, { url: 'https://mail.google.com/mail/u/0/' }, {
    create: async () => ({ id: 5 }), remove: async () => {}, getTab: async () => ({ status: 'complete' }), update: async () => {},
    inject: async () => { throw new Error('Cannot access contents of the page'); },
    load: async () => NONE, sleep: async (ms) => { t += ms; }, now: () => t, timeoutMs: 6000, nudgeEvery: 2000,
    trace: (x) => trace.push(x),
  });
  const last = trace.at(-1);
  assert.equal(last.ok, false);
  assert.equal(last.loaded, true);
  assert.match(last.injectError, /Cannot access/);
  assert.ok(last.nudges >= 2);
  assert.equal(last.captured, false);
});
