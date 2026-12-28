// The testbench channel: a page on localhost drives Habeas's internals so an assistant in the browser can
// reproduce and check a fix end to end. It must open ONLY for an unpacked (development) install, ONLY with
// the switch on, ONLY to a local origin — and what it answers must never carry session values or files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalOrigin, testbenchAllowed, makeTestbench } from '../src/lib/testbench.js';
import { registrableDomain } from '../src/adapters/validate.js';

test('only a local origin counts as local', () => {
  for (const o of ['http://localhost:8765', 'http://127.0.0.1:8765', 'http://localhost', 'http://[::1]:8765']) assert.ok(isLocalOrigin(o), o);
  for (const o of ['https://evil.example', 'http://localhost.evil.example', 'http://127.0.0.1.nip.io', 'chrome-extension://abc', '', null, 'not a url']) assert.ok(!isLocalOrigin(o), String(o));
});

test('the channel opens only for a development install, switched on, from localhost', () => {
  const ok = { installType: 'development', enabled: true, origin: 'http://localhost:8765' };
  assert.ok(testbenchAllowed(ok));
  assert.ok(!testbenchAllowed({ ...ok, installType: 'normal' }), 'a store install never opens it');
  assert.ok(!testbenchAllowed({ ...ok, enabled: false }), 'off by default');
  assert.ok(!testbenchAllowed({ ...ok, enabled: 'true' }), 'only a real true');
  assert.ok(!testbenchAllowed({ ...ok, origin: 'https://evil.example' }), 'never a remote site');
});

// A fake browser: storage.session with a Gmail capture plus an unrelated source's capture.
const DEF = { id: 'gmail', match: ['https://mail.google.com/*'], api: { host: 'https://mail.google.com' }, auth: { mode: 'cookie', replayHeaders: ['x-gmail-btai', 'x-framework-xsrf-token'] } };
const SECRET = 'synthetic-secret-value-42';
function fakeDeps(extra = {}) {
  const session = {
    'auth:mail.google.com': { merged: { 'x-gmail-btai': SECRET, 'x-framework-xsrf-token': SECRET, accept: '*/*' }, byPath: { '/sync/u/0/i/bv': { 'x-gmail-btai': SECRET, 'content-type': 'x' } } },
    'auth:shop.example': { merged: { authorization: 'Bearer other' } },
    'unrelated': 1,
  };
  const calls = [];
  const deps = {
    version: '9.9.9.9', installType: 'development',
    getLog: async () => [{ t: '2026-01-02', kind: 'mail-session', ok: false }, { t: '2026-01-01', kind: 'collection', ok: true }],
    getConfig: async () => ({ collections: [{ id: 'gmail-x', def: 'gmail', enabled: true }], datasources: [{ id: 'ds1', adapter: 'a1', name: 'Shop' }] }),
    collectionDef: (p) => (p === 'gmail' ? DEF : null),
    sessionAll: async () => session,
    sessionRemove: async (keys) => { for (const k of keys) delete session[k]; },
    sessionSet: async (obj) => Object.assign(session, obj),
    registrableDomain,
    hasSession: (def, auth) => !!(auth && auth.merged && def.auth.replayHeaders.every((h) => auth.merged[h])),
    loadAuth: async () => session['auth:mail.google.com'] || null,
    getRecords: async () => [
      { internalId: 'r1', date: '2026-01-05', extra: { mailbox: { provider: 'gmail' }, messageId: '<a@b>', attachment: { position: 1 } } },
      { internalId: 'r2', date: '2026-01-04', extra: {} },
    ],
    fetchFromMailbox: async (record, d) => { calls.push(['fetch', record.internalId]); await d.refreshSession(DEF); return { blob: new Blob([new TextEncoder().encode('%PDF-1.7 synthetic')]), ext: 'pdf', name: 'f.pdf' }; },
    refreshSession: async (def, trace) => { calls.push(['refresh', def.id]); trace({ ok: true, loaded: true, injected: true, nudges: 2, captured: true, ms: 4000 }); return true; },
    reload: () => calls.push(['reload']),
    later: (fn) => fn(),
    ...extra,
  };
  return { deps, session, calls };
}

test('ping says which build answers', async () => {
  const { deps } = fakeDeps();
  assert.deepEqual(await makeTestbench(deps)('ping'), { ok: true, version: '9.9.9.9', installType: 'development' });
});

test('an unknown command is refused by name', async () => {
  const { deps } = fakeDeps();
  const r = await makeTestbench(deps)('format-disk');
  assert.equal(r.ok, false); assert.match(r.error, /unknown command/);
});

test('log returns the newest entries, filtered by kind', async () => {
  const { deps } = fakeDeps();
  const r = await makeTestbench(deps)('log', { kind: 'mail-session', limit: 5 });
  assert.equal(r.entries.length, 1); assert.equal(r.entries[0].kind, 'mail-session');
});

test('collections report header NAMES present, never their values', async () => {
  const { deps } = fakeDeps();
  const r = await makeTestbench(deps)('collections');
  assert.deepEqual(r.collections, [{ id: 'gmail-x', provider: 'gmail', enabled: true, session: true, present: ['x-gmail-btai', 'x-framework-xsrf-token'], missing: [] }]);
  assert.deepEqual(r.webmails, []);
  assert.ok(!JSON.stringify(r).includes(SECRET));
});

test('forget-session drops the webmail capture and nothing else', async () => {
  const { deps, session } = fakeDeps();
  const r = await makeTestbench(deps)('forget-session', { collection: 'gmail-x' });
  assert.deepEqual(r, { ok: true, removed: 1 });
  assert.ok(!session['auth:mail.google.com']);
  assert.ok(session['auth:shop.example'] && session.unrelated, 'other sources keep their session');
});

test('stale-session spoils the replayed values in place, keeping the rest', async () => {
  const { deps, session } = fakeDeps();
  const r = await makeTestbench(deps)('stale-session', { collection: 'gmail-x' });
  assert.equal(r.ok, true);
  const a = session['auth:mail.google.com'];
  assert.notEqual(a.merged['x-gmail-btai'], SECRET); assert.notEqual(a.merged['x-framework-xsrf-token'], SECRET);
  assert.notEqual(a.byPath['/sync/u/0/i/bv']['x-gmail-btai'], SECRET);
  assert.equal(a.merged.accept, '*/*'); assert.equal(a.byPath['/sync/u/0/i/bv']['content-type'], 'x');
  assert.ok(!JSON.stringify(r).includes(SECRET));
});

test('an unknown collection is an error, not a silent no-op', async () => {
  const { deps } = fakeDeps();
  assert.equal((await makeTestbench(deps)('forget-session', { collection: 'nope' })).ok, false);
});

test('records lists only mail records with a file, by id and date', async () => {
  const { deps } = fakeDeps();
  const r = await makeTestbench(deps)('records', { datasource: 'ds1', mail: true });
  assert.deepEqual(r.records, [{ id: 'r1', date: '2026-01-05' }]);
});

test('open-mail-pdf answers with size, kind and a hash — never the file — plus the renewal trace', async () => {
  const { deps, calls } = fakeDeps();
  const r = await makeTestbench(deps)('open-mail-pdf', { datasource: 'ds1', id: 'r1' });
  assert.equal(r.ok, true); assert.equal(r.pdf, true); assert.equal(r.bytes, 18);
  assert.match(r.sha256, /^[0-9a-f]{16}$/);
  assert.equal(r.renewals.length, 1); assert.equal(r.renewals[0].captured, true);
  assert.ok(!('blob' in r) && !JSON.stringify(r).includes('synthetic'));
  assert.deepEqual(calls.slice(0, 2), [['fetch', 'r1'], ['refresh', 'gmail']]);
});

test('open-mail-pdf reports the mailbox error code when it fails', async () => {
  const { deps } = fakeDeps({ fetchFromMailbox: async () => { const e = new Error('mailbox:nosession'); e.code = 'nosession'; throw e; } });
  const r = await makeTestbench(deps)('open-mail-pdf', { datasource: 'ds1', id: 'r1' });
  assert.equal(r.ok, false); assert.equal(r.code, 'nosession');
});

test('mail-session runs a renewal and returns how far it got', async () => {
  const { deps } = fakeDeps();
  const r = await makeTestbench(deps)('mail-session', { collection: 'gmail-x' });
  assert.equal(r.ok, true); assert.equal(r.trace.nudges, 2);
});

test('reload answers first, then reloads', async () => {
  const order = [];
  const { deps } = fakeDeps({ reload: () => order.push('reload'), later: (fn) => { order.push('scheduled'); fn(); } });
  const r = await makeTestbench(deps)('reload');
  assert.equal(r.ok, true); assert.deepEqual(order, ['scheduled', 'reload']);
});

test('a webmail can be named directly when no mailbox is configured for it', async () => {
  const { deps, session } = fakeDeps({ getConfig: async () => ({ collections: [], datasources: [] }) });
  const r = await makeTestbench(deps)('forget-session', { collection: 'gmail' });
  assert.deepEqual(r, { ok: true, removed: 1 });
  assert.ok(!session['auth:mail.google.com']);
});

test('collections also lists the webmails the records point at, so a missing mailbox config shows', async () => {
  const { deps } = fakeDeps({ getConfig: async () => ({ collections: [], datasources: [] }), webmails: ['gmail'] });
  const r = await makeTestbench(deps)('collections');
  assert.deepEqual(r.collections, []);
  assert.deepEqual(r.webmails, [{ id: 'gmail', session: true, present: ['x-gmail-btai', 'x-framework-xsrf-token'], missing: [] }]);
});

test('contracts lists what a derived source found as contracts: id, label, invoice count', async () => {
  const { deps } = fakeDeps({ getConfig: async () => ({ collections: [], datasources: [{ id: 'mail-x', adapter: 'mail-x', contracts: [{ id: 'C-1234567', label: 'Contract C-1234567', aliases: ['C-1234567'], count: 4 }] }] }) });
  const r = await makeTestbench(deps)('contracts', { datasource: 'mail-x' });
  assert.deepEqual(r, { ok: true, contracts: [{ id: 'C-1234567', label: 'Contract C-1234567', aliases: ['C-1234567'], count: 4 }] });
  assert.equal((await makeTestbench(deps)('contracts', { datasource: 'nope' })).ok, false);
});

test('index runs a mailbox search and returns its result, or the error with where it was thrown', async () => {
  const { deps } = fakeDeps({ indexCollection: async (id) => ({ status: 'ok', added: 3, total: 9, derived: [{ ds: 'd', new: 1 }] }) });
  const r = await makeTestbench(deps)('index', { collection: 'gmail-x' });
  assert.deepEqual(r, { ok: true, status: 'ok', added: 3, total: 9, derived: [{ ds: 'd', new: 1 }] });
  const boom = new TypeError('x is not iterable'); boom.stack = 'TypeError: x is not iterable\n    at runCollection (chrome-extension://abc/src/lib/mailbox.js:60:5)';
  const { deps: d2 } = fakeDeps({ indexCollection: async () => { throw boom; } });
  const e = await makeTestbench(d2)('index', { collection: 'gmail-x' });
  assert.equal(e.ok, false); assert.match(e.error, /not iterable/); assert.match(e.stack, /mailbox\.js:60/);
});

test('open-mail-pdf passes on why a download failed', async () => {
  const { deps } = fakeDeps({ fetchFromMailbox: async () => { const e = new Error('mailbox:download'); e.code = 'download'; e.detail = 'Failed to fetch'; throw e; } });
  const r = await makeTestbench(deps)('open-mail-pdf', { datasource: 'ds1', id: 'r1' });
  assert.equal(r.code, 'download'); assert.equal(r.detail, 'Failed to fetch');
});

test('runs says what a source is doing: the run in flight, its routes\' waits, the tabs it could use — no query strings', async () => {
  const { deps, session } = fakeDeps({
    getConfig: async () => ({
      datasources: [{ id: 'shop1', adapter: 'shop', enabled: true }],
      routes: [{ id: 'rt1', datasource: 'shop1', sink: 's1', mode: 'auto' }, { id: 'rt2', datasource: 'other', sink: 's1', mode: 'auto' }],
    }),
    runMarker: async () => ({ datasource: 'shop1', phase: 'starting' }),
    runningRoutes: () => ['rt1'],
    siteTabs: async (dsId) => (dsId === 'shop1' ? [
      { id: 7, url: `https://www.shop.example/signin?token=${SECRET}#${SECRET}`, status: 'complete', active: true, discarded: false, title: SECRET },
      { id: 9, url: 'https://www.shop.example/orders', status: 'unloaded', active: false, discarded: true },
    ] : []),
  });
  session['autoLast:rt1'] = 1000; session['autoCd:rt1'] = { n: 2, until: 5000 };
  const r = await makeTestbench(deps)('runs', { datasource: 'shop1' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.run, { datasource: 'shop1', phase: 'starting' });
  assert.deepEqual(r.routes, [{ id: 'rt1', sink: 's1', mode: 'auto', running: true, last: 1000, cooldown: { n: 2, until: 5000 } }]);
  assert.deepEqual(r.tabs, [
    { id: 7, at: 'www.shop.example/signin', status: 'complete', active: true, discarded: false },
    { id: 9, at: 'www.shop.example/orders', status: 'unloaded', active: false, discarded: true },
  ]);
  assert.ok(!JSON.stringify(r).includes(SECRET));
  assert.equal((await makeTestbench(deps)('runs', { datasource: 'nope' })).ok, false);
});

test('sync runs one source now and answers how it ended', async () => {
  const seen = [];
  const { deps } = fakeDeps({ syncSource: async (id) => { seen.push(id); return { status: 'done', new: 3 }; } });
  assert.deepEqual(await makeTestbench(deps)('sync', { datasource: 'ds1' }), { ok: true, status: 'done', new: 3 });
  assert.deepEqual(seen, ['ds1']);
  assert.equal((await makeTestbench(deps)('sync', { datasource: 'nope' })).ok, false);
});

test('recover completes one source from its destinations, and records counts the entries that name articles', async () => {
  const seen = [];
  const { deps } = fakeDeps({ recover: async (id) => { seen.push(id); return 4; }, getRecords: async () => [{ internalId: '1', items: [{ name: 'Taza Secreta' }] }, { internalId: '2', items: [] }, { internalId: '3' }] });
  const r = await makeTestbench(deps)('recover', { datasource: 'ds1' });
  assert.deepEqual({ ...r, ms: 0 }, { ok: true, recovered: 4, ms: 0 }); assert.deepEqual(seen, ['ds1']);
  assert.equal((await makeTestbench(deps)('recover', { datasource: 'nope' })).ok, false);
  const c = await makeTestbench(deps)('records', { datasource: 'ds1' });
  assert.equal(c.named, 1); assert.ok(!/Secreta/.test(JSON.stringify(c)));
});

test('search answers with times and counts, never with what was found', async () => {
  const { deps } = fakeDeps(); let asked;
  deps.search = async (q, on) => { asked = q; on({ candidates: [1] }); return { candidates: [{ counterparty: 'Tienda Secreta', amount: 5 }], failed: ['Fuente Caída'], why: ['Dropbox download 429 for /Secreta/x.json', 'x timed out after 30s'], total: 3 }; };
  const r = await makeTestbench(deps)('search', { dateFrom: '2026-01-01' });
  assert.deepEqual(asked, { dateFrom: '2026-01-01' });
  assert.deepEqual({ ...r, ms: 0, firstResultMs: 0 }, { ok: true, ms: 0, firstResultMs: 0, sources: 3, found: 1, failed: 1, reasons: { 429: 1, timeout: 1 } });
  assert.ok(!/Secreta|Caída/.test(JSON.stringify(r)));
});
