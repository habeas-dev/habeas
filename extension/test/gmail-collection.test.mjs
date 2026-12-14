// The Gmail collection definition, run end to end through the ordinary engine against SYNTHETIC answers shaped
// like Gmail's (positions verified on a real session on 2026-12-14; every value here is invented).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gmail from '../src/adapters/collections/gmail.js';
import { indexCollection, messagesFromDocs, accountOfTab } from '../src/lib/collection.js';

const DAY = 24 * 3600 * 1000;
// The session headers Gmail's own page sends, as captured (synthetic values).
const SESSION = { byPath: {}, merged: { 'x-gmail-btai': 'synthetic-btai', 'x-framework-xsrf-token': 'synthetic-xsrf' }, ctx: {} };
const NOW = Date.now();
// One Gmail message: [msgId, d] with d positions as in the definition.
function gmsg({ id, from, name, subject, ts, html, msgid, atts = [] }) {
  // As verified on a real session: the From address is d[10][16]; d[3] is the Reply-To, absent in most mail.
  // The display name is NOT in the detail — it comes from the search list (see listMsg below).
  const d = [];
  d[0] = [[1, 'me@example.com', 'Me']];
  d[10] = []; d[10][16] = from;
  d[4] = subject;
  d[5] = [null, [[0, null, [null, html], 1]], 0];
  d[7] = msgid;
  d[13] = atts.map((a) => [[1, a.part, 1, [0, 'https://mail.google.com/mail/u/0?ui=2&attid=' + a.part, a.name, a.mime, a.size]], null, '', null, []]);
  d[16] = ts;
  const m = [id, d];
  m.listMsg = [id, [1, from, name]];
  return m;
}
const T = [
  { tid: 'thread-f:1', msgs: [gmsg({ id: 'msg-f:123456789012', from: 'billing@energy.example', name: 'Example Energy', subject: 'Your invoice is ready', ts: NOW - 3 * DAY, html: '<p>Contract: 556677</p><p>Total: 40,10 €</p>', msgid: '<a1@mx.energy.example>', atts: [{ part: '0.1', name: 'inv.pdf', mime: 'application/pdf', size: 1234 }, { part: '0.2', name: 'logo.png', mime: 'image/png', size: 9 }] })] },
  { tid: 'thread-f:2', msgs: [gmsg({ id: 'msg-f:2', from: 'news@shop.example', name: 'Shop', subject: 'Big sale', ts: NOW - 10 * DAY, html: '<p>Up to 50% off</p>', msgid: '<b2@mx.shop.example>' })] },
];

function fakeGmail(calls) {
  return async (url, init) => {
    calls.push({ url, body: init && init.body, headers: init && init.headers });
    const body = init && init.body ? JSON.parse(init.body) : null;
    const reply = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
    if (url.includes('/i/bv')) return reply([0, null, T.map((t) => [['subj', 'snip', NOW - DAY, t.tid, t.msgs.map((m) => m.listMsg)], 0])]);
    if (url.includes('/i/fd')) { const ids = body[0].map((x) => x[0]); return reply([0, T.filter((t) => ids.includes(t.tid)).map((t) => [t.tid, null, t.msgs])]); }
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
}

test('accountOfTab: the signed-in account and its /u/N/ index come from the Gmail tab', () => {
  assert.deepEqual(accountOfTab(gmail, { title: 'Inbox (3) - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/1/#inbox' }), { account: 'me@example.com', u: '1' });
  assert.equal(accountOfTab(gmail, { title: 'Gmail', url: 'https://mail.google.com/' }), null);
});

test('messagesFromDocs maps Gmail positions to plain messages', () => {
  const docs = [{ _raw: Object.assign([['s', 'n', NOW, 'thread-f:1', T[0].msgs.map((m) => m.listMsg)], 0], { _detail: ['thread-f:1', null, T[0].msgs] }) }];
  const [m] = messagesFromDocs(gmail, docs);
  assert.equal(m.messageId, '<a1@mx.energy.example>');
  assert.equal(m.from, 'billing@energy.example');
  assert.equal(m.fromName, 'Example Energy');
  assert.equal(m.subject, 'Your invoice is ready');
  assert.match(m.html, /Total: 40,10/);
  assert.deepEqual(m.attachments.map((a) => a.name), ['inv.pdf', 'logo.png']);
  assert.equal(m.attachments[0].part, '0.1');
  assert.equal(m.thread, 'thread-f:1', 'kept only for this run, never stored');
});

test('indexCollection: search + batched detail through the engine, entries saved, nothing of the body stored', async () => {
  const calls = [];
  let saved = null;
  const res = await indexCollection({
    def: gmail, collectionId: 'gmail-me', account: 'me@example.com', u: '0',
    auth: { byPath: {}, merged: { 'x-gmail-btai': 'B', 'x-framework-xsrf-token': 'X' } },
    net: fakeGmail(calls), max: '60d',
    getIdx: async () => ({}), saveIdx: async (id, idx) => { saved = { id, idx }; },
    rules: [{ senders: ['energy.example'] }],
  });
  const bv = calls.filter((c) => c.url.includes('/i/bv'));
  assert.equal(bv.length, 1, 'one 60-day window');
  const q = JSON.parse(bv[0].body)[0][3];
  assert.match(q, /filename:pdf/, 'the prefilter is in the search');
  assert.match(q, /from:\(energy\.example\)/, 'the senders of confirmed rules are searched too');
  assert.match(q, /after:\d{4}\/\d{2}\/\d{2} before:\d{4}\/\d{2}\/\d{2}$/);
  assert.ok(calls.some((c) => c.url.includes('/sync/u/0/i/fd')), 'detail fetched on the same account index');
  assert.equal(saved.id, 'gmail-me');
  const es = Object.values(saved.idx);
  assert.equal(es.length, 2, 'one entry for the PDF, one for the message without a PDF');
  const inv = es.find((e) => e.from === 'billing@energy.example');
  assert.equal(inv.id, '<a1@mx.energy.example>#1');
  assert.equal(inv.amount, 40.1);
  assert.equal(inv.currency, 'EUR');
  assert.ok(inv.tokens.includes('556677'));
  assert.equal(inv.messageUrl, 'https://mail.google.com/mail/?authuser=me%40example.com#search/rfc822msgid%3A%3Ca1%40mx.energy.example%3E');
  for (const e of es) { assert.equal('html' in e, false); assert.equal('text' in e, false); assert.equal('thread' in e, false); }
  assert.equal(res.added, 2);
});

test('indexCollection: a PDF is read (in memory) only for messages of a confirmed rule that lack figures', async () => {
  const calls = [];
  const fetched = [];
  const noAmount = [{ tid: 'thread-f:9', msgs: [gmsg({ id: 'msg-f:123456789019', from: 'billing@energy.example', name: 'E', subject: 'Invoice', ts: NOW - DAY, html: '<p>See attached</p>', msgid: '<c9@mx.energy.example>', atts: [{ part: '0.1', name: 'i.pdf', mime: 'application/pdf', size: 5 }] })] }];
  const net = async (url, init) => {
    const reply = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
    calls.push(url);
    if (url.includes('view=att')) { fetched.push(url); return { ok: true, status: 200, blob: async () => new Blob(['%PDF-1.7 bytes']) }; }
    if (url.includes('/i/bv')) return reply([0, null, noAmount.map((t) => [['s', 'n', NOW, t.tid, t.msgs.map((m) => m.listMsg)], 0])]);
    return reply([0, noAmount.map((t) => [t.tid, null, t.msgs])]);
  };
  let saved = null;
  await indexCollection({
    def: gmail, collectionId: 'c', account: 'me@example.com', u: '0', auth: {}, net, extFetch: net, max: '60d', // the file comes through the extension's fetch
    getIdx: async () => ({}), saveIdx: async (id, idx) => { saved = idx; },
    rules: [{ senders: ['energy.example'] }],
    readPdf: async (bytes) => { assert.equal(new TextDecoder().decode(bytes), '%PDF-1.7 bytes', 'read from the bytes Gmail returned'); return { hasText: true, text: 'Contract 778899\nTotal 12,00 EUR', xml: null }; },
  });
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0], 'https://mail.google.com/mail/?authuser=me%40example.com&ui=2&view=att&th=1cbe991a1b&attid=0.1', 'the MESSAGE, by its hex id: Gmail refuses a thread-f id here, and a thread may hold several messages');
  const e = Object.values(saved)[0];
  assert.equal(e.amount, 12);
  assert.ok(e.tokens.includes('778899'));
});

// The whole run with injected browser pieces: tab → account → index → derived sources listed into the store.
import { runCollection, scanWindow } from '../src/lib/mailbox.js';
import { derivedSource } from '../src/lib/derived.js';

test('scanWindow: the full window first, then since the last scan plus a week', () => {
  assert.equal(scanWindow({}, gmail), '3y');
  assert.equal(scanWindow({ lastScan: new Date(NOW - 2 * DAY).toISOString() }, gmail, NOW), '9d');
});

test('runCollection: indexes the signed-in mailbox, then refreshes each enabled derived source from the index', async () => {
  const idxs = {};
  const listed = [];
  let savedCol = null;
  const energy = derivedSource({ id: 'mail-energy', name: 'Example Energy', service: 'energy.example', rule: { senders: ['energy.example'], subjects: [] }, grouped: false });
  const cfg = { collections: [{ id: 'gmail-me', def: 'gmail' }], datasources: [{ id: 'mail-energy', adapter: 'mail-energy', enabled: true }] };
  const res = await runCollection(cfg.collections[0], {
    cfg, adapters: { 'mail-energy': energy }, now: NOW,
    resolveNet: async () => Object.assign(fakeGmail([]), { tabId: 7 }),
    getTab: async (id) => (id === 7 ? { title: 'Inbox - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/0/#inbox' } : null),
    loadAuth: async () => SESSION,
    getIdx: async (id) => idxs[id] || {}, saveIdx: async (id, idx) => { idxs[id] = idx; },
    saveCollection: async (c) => { savedCol = c; },
    listInto: async (adapter, opts) => {
      const { listInventory } = await import('../src/runtime/inventory.js');
      const docs = await listInventory(adapter, opts.auth, opts.net, {});
      listed.push(...docs);
      return { listed: docs.length, new: docs.length, accounts: {} };
    },
  });
  assert.equal(res.status, 'ok');
  assert.equal(savedCol.account, 'me@example.com', 'the account is learned from the tab');
  assert.ok(savedCol.lastScan);
  assert.equal(listed.length, 1, 'only the energy invoice belongs to the derived source');
  assert.equal(listed[0].record.total, 40.1);
  assert.equal(listed[0].record.issuer.name, 'Example Energy');
});

test('runCollection: no Gmail tab, or another account signed in → nothing runs', async () => {
  const base = { cfg: { collections: [], datasources: [] }, adapters: {}, loadAuth: async () => SESSION, saveCollection: async () => { throw new Error('must not save'); }, listInto: async () => ({}) };
  assert.equal((await runCollection({ id: 'g', def: 'gmail' }, { ...base, resolveNet: async () => null, getTab: async () => null })).status, 'notab');
  assert.equal((await runCollection({ id: 'g', def: 'gmail', account: 'other@example.com' }, { ...base, resolveNet: async () => Object.assign(async () => ({}), { tabId: 1 }), getTab: async () => ({ title: 'x - me@example.com - Gmail', url: '' }) })).status, 'otheraccount');
});

import { mergeContracts, updateContracts } from '../src/lib/mailbox.js';
test('mergeContracts: names kept, a continued contract keeps its id, new ones appended', () => {
  const known = [{ id: 'OLDC0001', label: 'Gas · Home B', aliases: ['OLDC0001'] }];
  const found = [{ id: 'SUPPLY777', label: 'SUPPLY777', aliases: ['SUPPLY777'], lineage: ['OLDC0001', 'NEWC0001'] }, { id: 'POWA0001', label: 'Contract POWA0001', aliases: ['POWA0001'] }];
  const { contracts, idMap } = mergeContracts(known, found);
  assert.equal(idMap.SUPPLY777, 'OLDC0001', 'the continued supply keeps the id the user knows');
  assert.equal(contracts[0].label, 'Gas · Home B');
  assert.ok(contracts[0].aliases.includes('SUPPLY777'));
  assert.equal(contracts[1].id, 'POWA0001');
});

test('updateContracts: assignments written into each index, contracts saved on the datasource', async () => {
  const mk = (id, c, d) => ({ id, from: 'billing@energy.example', subject: 'Invoice', date: d, tokens: [c], pairs: [{ label: 'Contract', value: c }] });
  const idx = { a: mk('a', 'GASA0001', '2026-01-01'), b: mk('b', 'GASA0001', '2026-02-01'), c: mk('c', 'POWA0001', '2026-01-02'), d: mk('d', 'POWA0001', '2026-02-02') };
  const store = { g: idx };
  const saved = {};
  const energy = derivedSource({ id: 'mail-energy', name: 'E', service: 'energy.example', rule: { senders: ['energy.example'] } });
  const cfg = { collections: [{ id: 'g' }], datasources: [{ id: 'mail-energy', adapter: 'mail-energy', enabled: true }] };
  const r = await updateContracts({ cfg, adapters: { 'mail-energy': energy }, getIdx: async (id) => store[id], saveIdx: async (id, x) => { store[id] = x; }, saveDs: async (id, patch) => { saved[id] = patch; } });
  assert.deepEqual(r[0].added.sort(), ['GASA0001', 'POWA0001']);
  assert.equal(store.g.a.contract, 'GASA0001');
  assert.equal(store.g.d.contract, 'POWA0001');
  assert.deepEqual(saved['mail-energy'].contracts.map((c) => c.id).sort(), ['GASA0001', 'POWA0001']);
});

import { fetchFromMailbox } from '../src/lib/mailfetch.js';
test('fetchFromMailbox: resolves the Message-ID by one search in the signed-in tab, then downloads the PDF from Gmail', async () => {
  const calls = [];
  const base = fakeGmail(calls);
  const net = Object.assign(async (url, init) => {
    if (url.includes('view=att')) { calls.push({ url }); return { ok: true, status: 200, blob: async () => new Blob(['%PDF-1.7']) }; }
    return base(url, init);
  }, { tabId: 3 });
  const record = { extra: { messageId: '<a1@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'gmail', account: 'me@example.com' }, attachment: { position: 1, name: 'inv.pdf' } } };
  const deps = { resolveNet: async () => net, getTab: async () => ({ title: 'x - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/2/' }), loadAuth: async () => SESSION, extFetch: (u, i) => net(u, i) };
  const r = await fetchFromMailbox(record, deps);
  assert.equal(r.ext, 'pdf');
  assert.equal(await r.blob.text(), '%PDF-1.7');
  const q = JSON.parse(calls.find((c) => c.url.includes('/i/bv')).body)[0][3];
  assert.equal(q, 'rfc822msgid:a1@mx.energy.example', 'found by the standard Message-ID, not a stored internal id');
  assert.ok(calls.some((c) => c.url.includes('/sync/u/2/i/bv')), 'on the account index of the open tab');
  assert.equal(calls.at(-1).url, 'https://mail.google.com/mail/?authuser=me%40example.com&ui=2&view=att&th=1cbe991a14&attid=0.1');
  await assert.rejects(fetchFromMailbox(record, { ...deps, getTab: async () => ({ title: 'x - other@example.com - Gmail', url: '' }) }), /otheraccount/);
  await assert.rejects(fetchFromMailbox(record, { ...deps, resolveNet: async () => null }), /notab/);
});

test("indexCollection: the account's own sent mail is never indexed (and Gmail is asked to leave it out)", async () => {
  const own = [{ tid: 'thread-f:5', msgs: [gmsg({ id: 'msg-f:5', from: 'me@example.com', name: 'Me', subject: 'Re: invoice', ts: NOW - DAY, html: '<p>Total: 9,00 €</p>', msgid: '<s5@mx.example.com>', atts: [{ part: '0.1', name: 'mine.pdf', mime: 'application/pdf', size: 3 }] })] }, T[0]];
  const calls = [];
  const net = async (url, init) => {
    const reply = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
    calls.push({ url, body: init && init.body });
    if (url.includes('/i/bv')) return reply([0, null, own.map((t) => [['s', 'n', NOW, t.tid, t.msgs.map((m) => m.listMsg)], 0])]);
    return reply([0, own.map((t) => [t.tid, null, t.msgs])]);
  };
  let saved = null;
  await indexCollection({ def: gmail, collectionId: 'c', account: 'me@example.com', u: '0', auth: {}, net, max: '60d', getIdx: async () => ({}), saveIdx: async (id, idx) => { saved = idx; } });
  assert.match(JSON.parse(calls.find((c) => c.url.includes('/i/bv')).body)[0][3], /-from:me/);
  assert.deepEqual(Object.values(saved).map((e) => e.from), ['billing@energy.example']);
});

// After the extension reloads, the captured headers are gone until the Gmail tab makes a request of its own.
// Without them Gmail answers 400: say so plainly ("reload the mailbox tab"), never send the request.
test('no captured session yet → "nosession", before any request to Gmail', async () => {
  const calls = [];
  const net = Object.assign(async (url, init) => { calls.push(url); return fakeGmail([])(url, init); }, { tabId: 3 });
  const record = { extra: { messageId: '<a1@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'gmail', account: 'me@example.com' }, attachment: { position: 1, name: 'inv.pdf' } } };
  const tab = async () => ({ title: 'x - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/0/' });
  for (const empty of [null, { byPath: {}, merged: {}, ctx: {} }]) {
    await assert.rejects(fetchFromMailbox(record, { resolveNet: async () => net, getTab: tab, loadAuth: async () => empty }), (e) => e.code === 'nosession');
  }
  const res = await runCollection({ id: 'g', def: 'gmail' }, { cfg: { collections: [], datasources: [] }, adapters: {}, resolveNet: async () => net, getTab: tab, loadAuth: async () => ({ byPath: {}, merged: {}, ctx: {} }), saveCollection: async () => { throw new Error('must not save'); }, listInto: async () => ({}) });
  assert.equal(res.status, 'nosession');
  assert.equal(calls.length, 0, 'nothing is sent without the session');
});

test('a stale session (Gmail answers 400) gives the same "reload the tab" answer, not the raw error', async () => {
  const net = Object.assign(async () => ({ ok: false, status: 400, json: async () => ['er'], text: async () => '["er"]' }), { tabId: 3 });
  const record = { extra: { messageId: '<a1@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'gmail', account: 'me@example.com' }, attachment: { position: 1, name: 'inv.pdf' } } };
  await assert.rejects(fetchFromMailbox(record, { resolveNet: async () => net, getTab: async () => ({ title: 'x - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/0/' }), loadAuth: async () => SESSION }), (e) => e.code === 'nosession');
});

// An index built before periods were excluded still holds them as tokens, and a source already saved them as
// contracts: discovery must ignore them, and the next update must drop those contracts and their assignments.
test('updateContracts drops date-like contracts found by an earlier build, and ignores period tokens', async () => {
  const mk = (id, period, d) => ({ id, from: 'billing@host.example', subject: 'Invoice', date: d, tokens: [period, 'CUST9999'], pairs: [], contract: period });
  const idx = { a: mk('a', '2026-04', '2026-04-01'), b: mk('b', '2026-04', '2026-04-02'), c: mk('c', '2026-05', '2026-05-01'), d: mk('d', '2026-05', '2026-05-02') };
  const store = { g: idx };
  const saved = {};
  const host = derivedSource({ id: 'mail-host', name: 'H', service: 'host.example', rule: { senders: ['host.example'] } });
  const cfg = { collections: [{ id: 'g' }], datasources: [{ id: 'mail-host', adapter: 'mail-host', enabled: true, contracts: [{ id: '2026-04', label: '2026-04', aliases: ['2026-04'] }, { id: '2026-05', label: '2026-05', aliases: ['2026-05'] }] }] };
  await updateContracts({ cfg, adapters: { 'mail-host': host }, getIdx: async (id) => store[id], saveIdx: async (id, x) => { store[id] = x; }, saveDs: async (id, patch) => { saved[id] = patch; } });
  assert.deepEqual(saved['mail-host'].contracts, [], 'no month is a contract');
  for (const k of ['a', 'b', 'c', 'd']) assert.equal(store.g[k].contract, undefined, k + ' is no longer filed under a month');
});

// While it searches, the user sees how it is going: the session renewal, the search going back in time, the
// invoices read one by one, then the sorting into providers and contracts.
test('runCollection reports its progress phase by phase', async () => {
  const phases = [];
  const energy = derivedSource({ id: 'mail-energy', name: 'Example Energy', service: 'energy.example', rule: { senders: ['energy.example'], subjects: [] }, grouped: false });
  const cfg = { collections: [{ id: 'gmail-me', def: 'gmail' }], datasources: [{ id: 'mail-energy', adapter: 'mail-energy', enabled: true }] };
  let session = null;
  await runCollection(cfg.collections[0], {
    cfg, adapters: { 'mail-energy': energy }, now: NOW,
    resolveNet: async () => Object.assign(fakeGmail([]), { tabId: 7 }),
    getTab: async () => ({ title: 'Inbox - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/0/#inbox' }),
    loadAuth: async () => session,
    refreshSession: async () => { session = SESSION; return true; },
    getIdx: async () => ({}), saveIdx: async () => {}, saveCollection: async () => {},
    listInto: async () => ({ listed: 0, new: 0, accounts: {} }),
    onProgress: (p) => phases.push(p),
  });
  const names = [...new Set(phases.map((p) => p.phase))];
  assert.deepEqual(names, ['session', 'search', 'read', 'sort']);
  const search = phases.filter((p) => p.phase === 'search');
  assert.ok(search.every((p) => typeof p.found === 'number' && /^\d{4}-\d{2}-\d{2}$/.test(p.since)));
  const read = phases.filter((p) => p.phase === 'read');
  assert.ok(read.length >= 1 && read.every((p) => p.total >= 1 && p.done >= 1 && p.done <= p.total));
  assert.equal(read.at(-1).done, read.at(-1).total, 'the last one read says all of them');
});

test('fetchFromMailbox: a failed download keeps its cause', async () => {
  const base = fakeGmail([]);
  const net = Object.assign(async (url, init) => (url.includes('view=att') ? { ok: false, status: 302 } : base(url, init)), { tabId: 3 });
  const record = { extra: { messageId: '<a1@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'gmail', account: 'me@example.com' }, attachment: { position: 1, name: 'inv.pdf' } } };
  const deps = { resolveNet: async () => net, getTab: async () => ({ title: 'x - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/2/' }), loadAuth: async () => SESSION, extFetch: (u, i) => net(u, i) };
  await assert.rejects(fetchFromMailbox(record, deps), (e) => e.code === 'download' && /302/.test(e.detail));
});

test('downloadAttachment: a definition (or a caller probing it) can send the file request from the extension', async () => {
  const pageCalls = [], extCalls = [];
  const net = Object.assign(async (url) => { pageCalls.push(url); return { ok: false, status: 0 }; }, { tabId: 1 });
  const extFetch = async (url) => { extCalls.push(url); return { ok: true, status: 200, blob: async () => new Blob(['%PDF-1.4']) }; };
  const { downloadAttachment } = await import('../src/lib/collection.js');
  const bytes = await downloadAttachment(gmail, net, SESSION, { account: 'me@example.com', part: '0.1', ref: '123456789012' }, extFetch, { via: 'extension' });
  assert.equal(new TextDecoder().decode(bytes), '%PDF-1.4');
  assert.equal(pageCalls.length, 0); assert.equal(extCalls.length, 1);
  assert.match(extCalls[0], /view=att/);
});

// Measured on a real Gmail (2026-12-14): from the page the file cannot be read (the link redirects to another
// Google host); from the extension it arrives, a 372 KB PDF in about two seconds.
test('Gmail attachments are fetched by the extension, not the page', () => {
  assert.equal(gmail.open.attachmentVia, 'extension');
});
