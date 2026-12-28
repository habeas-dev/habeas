// The names of the articles in an order (Amazon). Its list only yields the order number, so they come from the order's
// own page: read back from a destination that already holds it, and only otherwise asked of the shop, a few per run.
// Invented data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listSourceInto } from '../src/runtime/lister.js';
import { setBackend, getRecords, putItems } from '../src/lib/store.js';
import { mergeItems, addsTo } from '../src/lib/store/format.js';
import { makeShardedStore } from '../src/lib/store/sharded.js';
import { adoptDetailMeta, bakeLearned } from '../src/sinks/format.js';
import { writeToSink } from '../src/sinks/sinks.js';
import { learnItems, itemNames, itemsTitle } from '../src/lib/orderitems.js';
import { searchArchive } from '../src/lib/storesearch.js';
import { validateAdapter } from '../src/adapters/validate.js';

const mem = () => { const db = {}; return { db, async loadSource(id) { return db[id] ? structuredClone(db[id]) : null; }, async saveSource(id, d) { db[id] = structuredClone(d); }, async listSources() { return Object.keys(db); } }; };
const page = (body) => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body), blob: async () => new Blob([body]) });
const AUTH = { byPath: {}, merged: {} };
const art = (o) => ({ ext: 'json', blob: new Blob([JSON.stringify(o)]) });
const shop = (onList = true) => ({
  id: 'tienda', schema: 'receipt@1', categories: ['marketplace'], auth: { mode: 'cookie' },
  api: {
    host: 'https://www.tienda.example', list: { path: '/orders', from: 'html', paging: 'none', rows: { each: 'order-(\\d+);(\\d{4})', fields: { id: { group: 1 }, y: { group: 2 } } } },
    detail: { path: '/order/{internalId}', onList, fields: { date: { re: 'date=([\\d-]+)' }, total: { re: 'total=([\\d.]+)' } }, items: { each: '<li>([^<|]+)\\|([^<]+)</li>', fields: { title: { group: 1 }, price: { group: 2 } } } },
  },
  fields: { internalId: 'id', date: 'y' },
});
const site = (orders, details) => { const asked = []; return { asked, net: async (u) => { const p = new URL(u).pathname; if (p === '/orders') return page(orders); const id = p.split('/').pop(); asked.push(id); const d = details[id]; if (d instanceof Error) throw d; return page(d ?? 'Identifícate'); } }; };
const list = (a, net, o = {}) => listSourceInto(a, { auth: AUTH, net, ds: {}, gapMs: 0, ...o });

test('collecting a new order also learns its articles, its exact date and its total', async () => {
  setBackend(mem());
  const s = site('order-1;2026', { 1: 'date=2026-03-04 total=21.50 <li>Taza &amp; plato|6.50</li><li>L&#x27;atlas|15.00</li>' });
  await list(shop(), s.net);
  const [r] = await getRecords('tienda');
  assert.deepEqual(r.items, [{ name: 'Taza & plato', price: 6.5 }, { name: "L'atlas", price: 15 }]);
  assert.equal(r.date, '2026-03-04'); assert.equal(r.total, 21.5);
  await list(shop(), s.net);
  assert.deepEqual(s.asked, ['1'], 'an order already known is not asked for again');
});

test('a source that does not ask for it opens no order while collecting', async () => {
  setBackend(mem()); const s = site('order-1;2026', {});
  await list(shop(false), s.net); assert.deepEqual(s.asked, []);
});

test('at most a few orders are opened per run, the newest first, and the next run goes on', async () => {
  setBackend(mem());
  const det = Object.fromEntries([1, 2, 3].map((n) => [n, `date=202${n}-01-01 total=1 <li>Cosa ${n}|1</li>`]));
  const s = site('order-1;2021 order-2;2022 order-3;2023', det);
  await list(shop(), s.net, { maxDetails: 2 }); assert.deepEqual(s.asked, ['3', '2']);
  await list(shop(), s.net, { maxDetails: 2, kept: async () => null }); assert.deepEqual(s.asked, ['3', '2', '1']);
});

test('what a destination already holds is read from there, never asked of the shop', async () => {
  setBackend(mem());
  await putItems('tienda', [{ internalId: '1', record: { internalId: '1', date: '2025-05-05', total: 3 } }]);
  const s = site('', {});
  await list(shop(), s.net, { kept: async (d) => (d.internalId === '1' ? art({ date: '2025-05-05', total: 3, items: [{ title: 'Lámpara', price: 3 }] }) : null) });
  assert.deepEqual((await getRecords('tienda'))[0].items, [{ name: 'Lámpara', price: 3 }]); assert.deepEqual(s.asked, []);
});

test('a login page is not an order without articles: it is asked again, and two in a row end the run', async () => {
  setBackend(mem()); const s = site('order-1;2021 order-2;2022 order-3;2023', {});
  const r = await list(shop(), s.net);
  assert.equal(r.listed, 3, 'the list itself is kept'); assert.deepEqual(s.asked, ['3', '2']);
  assert.ok((await getRecords('tienda')).every((x) => x.items === undefined));
});

test('an order that truly names no article is noted, so it is not asked for ever', async () => {
  setBackend(mem()); const s = site('order-1;2021', { 1: 'date=2021-02-02 total=9' });
  await list(shop(), s.net); assert.deepEqual((await getRecords('tienda'))[0].items, []);
  await list(shop(), s.net, { kept: async () => null }); assert.deepEqual(s.asked, ['1']);
});

test('Stop ends it, and what was learned is saved', async () => {
  const c = new AbortController(), saved = [];
  await learnItems({ docs: [1, 2, 3].map((n) => ({ internalId: String(n), record: { internalId: String(n), date: '2026' } })), gapMs: 0, signal: c.signal,
    ask: async () => { c.abort(); return art({ date: '2026-01-01', items: [{ title: 'Vela' }] }); }, save: async (e) => { saved.push(...e); } });
  assert.equal(saved.length, 1); assert.equal(saved[0].record.items[0].name, 'Vela');
});

test('listing again never erases what was known of an order', async () => {
  const full = { internalId: '1', date: '2026-03-04', total: 21.5, currency: 'USD', category: 'marketplace', items: [{ name: 'Taza' }] };
  const stub = { internalId: '1', date: '2026', currency: 'EUR', category: 'marketplace', store: {} };
  const e = (record, at) => ({ internalId: '1', record, at });
  const m = mergeItems({ meta: {}, items: { 1: e(full, '2026-04-01') } }, [e(stub, '2026-05-01')]).items[1].record;
  assert.deepEqual({ d: m.date, t: m.total, c: m.currency, i: m.items }, { d: '2026-03-04', t: 21.5, c: 'USD', i: [{ name: 'Taza' }] });
  // A later full record does replace the rest, and keeps the names it does not carry.
  const later = mergeItems({ meta: {}, items: { 1: e(full, '2026-04-01') } }, [e({ internalId: '1', date: '2026-03-04', total: 10 }, '2026-05-01')]).items[1].record;
  assert.equal(later.total, 10); assert.equal(later.currency, undefined); assert.deepEqual(later.items, [{ name: 'Taza' }]);
  // The same through the month files, where the bare entry lands in another file than the full one.
  const files = {};
  const s = makeShardedStore({ readShard: async (i, n) => files[n] && structuredClone(files[n]), writeShard: async (i, n, o) => { files[n] = structuredClone(o); }, removeShard: async (i, n) => { delete files[n]; }, listShardNames: async () => Object.keys(files).filter((n) => n !== '_meta'), listSourceIds: async () => ['a'], readLegacy: async () => null, removeLegacy: async () => {} });
  await s.appendItems('a', [e(full, '2026-04-01')]); await s.appendItems('a', [e(stub, '2026-05-01')]);
  assert.equal((await s.loadSource('a')).items[1].record.date, '2026-03-04');
});

test('a full re-scan keeps it too, without opening the orders again', async () => {
  setBackend(mem()); const s = site('order-1;2026', { 1: 'date=2026-03-04 total=21.50 <li>Taza|6.50</li>' });
  await list(shop(), s.net); await list(shop(), s.net, { mode: 'full' });
  const [r] = await getRecords('tienda');
  assert.equal(r.date, '2026-03-04'); assert.equal(r.items[0].name, 'Taza'); assert.deepEqual(s.asked, ['1']);
});

test('downloading an order learns its articles as well', async () => {
  const d = { internalId: '1', record: { internalId: '1', date: '2026' } };
  await adoptDetailMeta(d, [art({ date: '2026-03-04', items: [{ title: 'Taza', price: 6.5, returned: 'Reembolsado', asin: 'X' }] })]);
  assert.deepEqual(bakeLearned(d).items, [{ name: 'Taza', price: 6.5, returned: 'Reembolsado' }]);
  const other = { internalId: '2', record: {} }; await adoptDetailMeta(other, [art({ date: '2026-03-04' })]);
  assert.equal(other.record.items, undefined, 'a detail that says nothing of articles adds nothing');
});

test('a website that receives records gets no article names', async () => {
  const real = globalThis.fetch; let sent = '';
  globalThis.fetch = async (u, o) => { sent = String(await o.body.get('records').text?.() ?? o.body.get('records')); return page('{}'); };
  globalThis.chrome = globalThis.chrome || { storage: { local: { get: async () => ({}), set: async () => {} } } };
  try {
    const doc = { internalId: '1', date: '2026-03-04', record: { internalId: '1', date: '2026-03-04', total: 5, items: [{ name: 'Taza' }] } };
    for (const normalize of [false, true]) { sent = ''; await writeToSink({ id: 'w', type: 'http', url: 'https://app.example/in', normalize }, [doc], new Map(), {}); assert.ok(sent.includes('2026-03-04')); assert.ok(!/Taza|"items"/.test(sent), sent); }
    assert.equal(doc.record.items.length, 1, 'the archive copy is untouched');
  } finally { globalThis.fetch = real; }
});

test('names for the screen', () => {
  const more = (n, k) => `${n} y ${k} más`;
  assert.equal(itemsTitle({ items: [{ name: 'Cable' }] }, more), 'Cable');
  assert.equal(itemsTitle({ items: [{ name: 'Cable' }, { name: 'Taza' }, { name: 'Vela' }] }, more), 'Cable y 2 más');
  assert.equal(itemsTitle({ items: [] }, more), ''); assert.equal(itemsTitle({}, more), '');
  assert.ok(itemsTitle({ items: [{ name: 'a'.repeat(400) }] }, more).length <= 121);
  assert.equal(itemNames({ items: [{ name: 'Cable' }, { price: 3 }, { name: 'Taza' }] }), 'Cable · Taza');
});

test('the archive search finds an order by an article, and says which', async () => {
  const rec = { internalId: '1', date: '2026-03-04', total: 5, currency: 'EUR', items: [{ name: 'Taza de cerámica' }] };
  const run = (text) => searchArchive({ units: [{ id: 't', source: 't', name: 'Tienda', adapter: shop(), streams: [{ stream: '', key: 't' }] }], query: { text }, readRange: async () => ({ items: { 1: { record: rec } } }) });
  const hit = await run('cerámica'); assert.equal(hit.candidates.length, 1); assert.equal(hit.candidates[0].description, 'Taza de cerámica');
  assert.equal((await run('bicicleta')).candidates.length, 0);
});

test('the Amazon source asks for it, and the definition is valid', () => {
  const a = JSON.parse(readFileSync(new URL('../../sources-repo/sources/amazon.json', import.meta.url), 'utf8'));
  assert.equal(a.api.detail.onList, true); assert.deepEqual(validateAdapter(a).errors || [], []);
  assert.ok(!validateAdapter({ ...a, api: { ...a.api, detail: { ...a.api.detail, onList: 'yes' } } }).ok);
});

test('recovering skips what the archive already has: only a record that says something else is written', () => {
  const stored = { internalId: '1', date: '2026-03-04', total: 5, store: { name: 'X', address: null }, extra: { a: 1, b: [2] }, items: [{ name: 'Taza' }] };
  assert.equal(addsTo(stored, { store: { address: null, name: 'X' }, pdf: true, extra: { b: [2], a: 1 }, total: 5, date: '2026-03-04', internalId: '1', number: null }), false, 'the same, in another order, with the manifest\'s own mark');
  assert.equal(addsTo(stored, { internalId: '1', date: '2026-03-04', total: 6 }), true);
  assert.equal(addsTo(stored, { internalId: '1', date: '2026-03-04', total: 5, paymentMethod: 'Visa' }), true);
  assert.equal(addsTo(stored, { internalId: '1', date: '2026', total: null }), false, 'a bare one adds nothing');
  assert.equal(addsTo(undefined, { internalId: '1' }), true, 'one that is not in the archive');
});
