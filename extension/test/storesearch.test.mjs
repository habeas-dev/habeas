// "What was this charge?" over a big archive in the cloud: it used to read EVERY month of EVERY source, one source
// after another, with a blank window meanwhile. The search must read only the months it needs, several sources at a
// time, hand results over as they come, and never call "nothing found" what it could not read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeShardedStore } from '../src/lib/store/sharded.js';
import { searchUnits, tickedAtStart, unitsToSearch, searchArchive, readPicked, visibleCandidates, candKey } from '../src/lib/storesearch.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rec = (id, date, amount = -9.99, o = {}) => ({ internalId: id, date, amount, currency: 'EUR', ...o });
const live = (...rs) => ({ meta: {}, items: Object.fromEntries(rs.map((r) => [r.internalId, { record: r, at: '2026-01-01' }])) });
// Shards by "<source>/<name>", every operation counted and as slow as asked.
function fakePrim(shards, { ms = 0, fail = () => false } = {}) {
  const ops = [];
  const op = async (name, v) => { ops.push(name); if (ms) await sleep(ms); if (fail(name)) throw new Error('offline'); return v(); };
  return { ops,
    readShard: (id, n) => op(`read ${id}/${n}`, () => shards[`${id}/${n}`] || null),
    writeShard: (id, n) => op(`write ${id}/${n}`, () => {}), removeShard: (id, n) => op(`rm ${id}/${n}`, () => {}),
    listShardNames: (id) => op(`list ${id}`, () => Object.keys(shards).filter((k) => k.startsWith(id + '/')).map((k) => k.slice(id.length + 1))),
    listSourceIds: async () => [], readLegacy: (id) => op(`legacy ${id}`, () => shards[id] || null), removeLegacy: async () => {}, removeSource: async () => {} };
}

test('a dated read opens only its months, the year shards, the undated one and the old single file — and writes nothing', async () => {
  const p = fakePrim({
    'a/2025-12': live(rec('old', '2025-12-30')), 'a/2026-04': live(rec('apr', '2026-04-30')), 'a/2026-05': live(rec('may', '2026-05-02')), 'a/2026-07': live(rec('jul', '2026-07-01')),
    'a/2026': live(rec('year', '2026')), 'a/2024': live(rec('y24', '2024')), 'a/_undated': live(rec('lost', '2026-05-09')), a: live(rec('blob', '2026-05-03')),
  });
  const d = await makeShardedStore(p).loadRange('a', { from: '2026-04-28', to: '2026-05-10' });
  assert.deepEqual(Object.keys(d.items).sort(), ['apr', 'blob', 'lost', 'may', 'year']);
  assert.ok(!d.__partial);
  assert.ok(!p.ops.some((o) => /^(write|rm)/.test(o) || /2025-12|2026-07|2024/.test(o)), p.ops.join());
});

test('an entry removed from the archive stays removed: its mark lives in the undated shard', async () => {
  const p = fakePrim({ 'a/2026-05': live(rec('x', '2026-05-02')), 'a/_undated': { items: { x: { gone: true, goneAt: '2026-06-01', at: '2026-06-01' } } } });
  assert.equal((await makeShardedStore(p).loadRange('a', { from: '2026-05-01', to: '2026-05-31' })).items.x.gone, true);
});

test('an open or malformed range reads everything on that side', async () => {
  const s = { 'a/2025-01': live(rec('1', '2025-01-01')), 'a/2026-05': live(rec('2', '2026-05-01')) };
  const ids = async (r) => Object.keys((await makeShardedStore(fakePrim(s)).loadRange('a', r)).items).sort();
  assert.deepEqual(await ids({}), ['1', '2']);
  assert.deepEqual(await ids({ from: '2026-01-01' }), ['2']);
  assert.deepEqual(await ids({ to: '2025-12-31' }), ['1']);
  assert.deepEqual(await ids({ from: 'yesterday' }), ['1', '2']);
});

test('what could not be read is said: a listing that fails throws, a month that fails marks the read partial', async () => {
  const s = { 'a/2026-05': live(rec('1', '2026-05-01')), 'a/2026-06': live(rec('2', '2026-06-01')) };
  await assert.rejects(makeShardedStore(fakePrim(s, { fail: (o) => o.startsWith('list') })).loadRange('a', {}), /offline/);
  const d = await makeShardedStore(fakePrim(s, { fail: (o) => o.endsWith('06') })).loadRange('a', {});
  assert.equal(d.__partial, true); assert.deepEqual(Object.keys(d.items), ['1']);
  assert.equal(await makeShardedStore(fakePrim({})).loadRange('none', {}), null);
});

const shop = (id, o = {}) => ({ id, name: 'Shop ' + id, schema: 'receipt@1', categories: ['retail'], api: { pdf: { path: '/p' } }, ...o });
const bank = (id) => ({ id, name: 'Bank ' + id, schema: 'transaction@1', categories: ['banking'], api: {} });
const cfgOf = (ads, o = {}) => ({ cfg: { datasources: ads.map((a) => ({ id: a.id, adapter: a.id, enabled: true, ...o[a.id] })) }, adapters: Object.fromEntries(ads.map((a) => [a.id, a])) });

const two = (id) => ({ id, name: 'Bank ' + id, categories: ['banking'], api: {}, streams: [{ id: 'mov', name: 'Movimientos', schema: 'transaction@1' }, { id: 'ext', name: 'Extractos', schema: 'invoice@1', api: { pdf: { path: '/p' } } }] });
const SITE = { id: 'ext-app', type: 'http', url: 'https://app.example/in' };

// Nothing ticked means everything but the already imported; ticking narrows it to what is ticked.
const byDefault = (u) => { assert.equal(tickedAtStart(u).size, 0); return unitsToSearch(u, new Set()).map((x) => x.id); };

test('unticking a source the site asked for in vain searches the default, not the unknown', () => {
  const { cfg, adapters } = cfgOf([shop('a')]);
  assert.deepEqual(byDefault(searchUnits(cfg, adapters)), ['a']);
  assert.deepEqual(unitsToSearch(searchUnits(cfg, adapters, { wanted: ['nope'] }), new Set()).map((x) => x.id), ['a']);
});

test('the sources offered: the enabled ones, all to be searched', () => {
  const { cfg, adapters } = cfgOf([shop('a'), shop('b'), bank('c')], { b: { enabled: false } });
  cfg.datasources.push({ id: 'ghost', adapter: 'nope', enabled: true });
  const u = searchUnits(cfg, adapters);
  assert.deepEqual(u.map((x) => x.id), ['a', 'c']); assert.deepEqual(byDefault(u), ['a', 'c']);
});

test('movements the asking site already imports are left out: by a route, or by past deliveries without one', () => {
  const pp = { ...bank('paypal'), explainsCharges: true };
  const { cfg, adapters } = cfgOf([bank('routed'), bank('past'), bank('other'), pp, shop('shop'), two('both'), bank('elsewhere')]);
  cfg.sinks = [SITE, { id: 'mine', type: 'http', url: 'https://app.example/other' }, { id: 'dbx', type: 'dropbox' }];
  cfg.routes = [['routed', 'ext-app'], ['paypal', 'ext-app'], ['shop', 'ext-app'], ['both', 'mine'], ['elsewhere', 'dbx']].map(([datasource, sink]) => ({ datasource, sink }));
  const u = searchUnits(cfg, adapters, { host: 'app.example', delivered: { past: true } });
  assert.deepEqual(u.filter((x) => x.imported).map((x) => x.id), ['routed', 'past', 'both#mov']);
  assert.deepEqual(byDefault(u), ['other', 'paypal', 'shop', 'both', 'elsewhere']);
  assert.deepEqual(unitsToSearch(u, new Set(['past'])).map((x) => x.id), ['past'], 'unless ticked');
  assert.deepEqual(u.find((x) => x.id === 'both').streams.map((s) => s.stream), ['ext'], 'its statements still count');
  assert.deepEqual(u.find((x) => x.id === 'both#mov').streams.map((s) => s.key), ['both:mov']);
  assert.equal(u.find((x) => x.id === 'both#mov').source, 'both', 'what is linked still names the source');
});

test('a site that only receives a bank\'s statements does not import its movements', () => {
  const { cfg, adapters } = cfgOf([two('b')]);
  cfg.sinks = [{ ...SITE, accepts: { schemas: ['invoice'], categories: ['none'] } }]; cfg.routes = [{ datasource: 'b', sink: 'ext-app' }];
  const u = searchUnits(cfg, adapters, { host: 'app.example', accepts: (sink, eff) => eff.schema === 'invoice@1' });
  assert.deepEqual(u.map((x) => x.id), ['b']);
});

test('sources asked for by name are searched even when already imported; an unknown one is shown, never widened to all', () => {
  const { cfg, adapters } = cfgOf([shop('a'), bank('b'), two('c')]);
  cfg.datasources.push({ id: 'a-two', adapter: 'a', enabled: true }); cfg.sinks = [SITE]; cfg.routes = [{ datasource: 'b', sink: 'ext-app' }, { datasource: 'c', sink: 'ext-app' }];
  const start = (q) => { const u = searchUnits(cfg, adapters, { host: 'app.example', wanted: q }); return unitsToSearch(u, tickedAtStart(u, q)).map((x) => x.id); };
  assert.deepEqual(start(['B']), ['b']); assert.deepEqual(start(['a']), ['a', 'a-two']); assert.deepEqual(start(['a-two', 'c']), ['c', 'c#mov', 'a-two']);
  assert.deepEqual(start(['nope']), ['?nope']);
  const u = searchUnits(cfg, adapters, { wanted: ['nope'] }).at(-1);
  assert.deepEqual([u.name, u.unknown, u.streams], ['nope', true, []]);
});

test('order: exact, then converted by closeness, then own charges, and what has no rate at the end', async () => {
  const { cfg, adapters } = cfgOf([bank('bank'), shop('s')]);
  const r = await searchArchive({ units: searchUnits(cfg, adapters), query: { amount: -46, currency: 'EUR', rates: { base: 'EUR', days: { '2026-08-14': { USD: 0.92 } } } },
    readRange: async (k) => (k === 'bank' ? live(rec('charge', '2026-08-14', -46)) : live(rec('norate', '2026-08-14', 1, { currency: 'JPY' }), rec('far', '2026-08-14', 48, { currency: 'USD' }), rec('near', '2026-08-14', 50, { currency: 'USD' }), rec('exact', '2026-08-14', 46), rec('no', '2026-08-14', 47))) });
  const v = visibleCandidates(r.candidates, 60, new Set());
  assert.deepEqual(v.map((c) => c.internalId), ['exact', 'near', 'far', 'charge', 'norate']);
  assert.deepEqual(v.map((c) => c.match), ['exact', 'converted', 'converted', 'exact', 'norate']); assert.equal(v[1].converted, 46); assert.equal(v[1].convertedCurrency, 'EUR');
});

test('several sources at a time with a ceiling, results as they come, progress to the end', async () => {
  const ads = Array.from({ length: 20 }, (_, i) => shop('s' + i)), { cfg, adapters } = cfgOf(ads);
  let now = 0, top = 0; const seen = [];
  const r = await searchArchive({ units: searchUnits(cfg, adapters), query: { amount: 9.99, dateFrom: '2026-05-01', dateTo: '2026-05-31' }, concurrency: 5,
    readRange: async (k, range) => { assert.deepEqual(range, { from: '2026-05-01', to: '2026-05-31' }); top = Math.max(top, ++now); await sleep(5); now--; return live(rec(k + '-hit', '2026-05-02'), rec(k + '-no', '2026-05-02', -1)); },
    onUpdate: (u) => seen.push([u.done, u.total, u.candidates.length, u.reading.length]) });
  assert.equal(top, 5); assert.equal(r.candidates.length, 20); assert.deepEqual(r.failed, []);
  assert.equal(seen[0][0], 0); assert.ok(seen[0][3] >= 1, 'it names what it is reading from the start');
  assert.ok(seen.some(([d, , c]) => d > 0 && d < 20 && c > 0), 'results before the end');
  assert.deepEqual(seen.at(-1), [20, 20, 20, 0]);
});

test('a source that fails, never answers or is read in part is named, and the rest still come', async () => {
  const ads = ['ok', 'down', 'hang', 'part'].map((x) => shop(x)), { cfg, adapters } = cfgOf(ads);
  const r = await searchArchive({ units: searchUnits(cfg, adapters), query: {}, timeoutMs: 30, readRange: async (k) => {
    if (k === 'down') throw new Error('401'); if (k === 'hang') return new Promise(() => {});
    return Object.assign(live(rec(k, '2026-01-01')), k === 'part' ? { __partial: true } : {}); } });
  assert.deepEqual(r.failed.sort(), ['Shop down', 'Shop hang', 'Shop part']);
  assert.deepEqual(r.candidates.map((c) => c.internalId).sort(), ['ok', 'part']);
});

test('a new search silences the old one: no late result, no late progress, nothing new started', async () => {
  const { cfg, adapters } = cfgOf(Array.from({ length: 6 }, (_, i) => shop('s' + i))), ctl = new AbortController(); let reads = 0, after = 0;
  const p = searchArchive({ units: searchUnits(cfg, adapters), query: {}, concurrency: 2, signal: ctl.signal, readRange: async (k) => { reads++; await sleep(10); return live(rec(k, '2026-01-01')); }, onUpdate: () => { if (ctl.signal.aborted) after++; } });
  await sleep(2); ctl.abort();
  const r = await p; await sleep(30);
  assert.equal(r.aborted, true); assert.equal(reads, 2); assert.equal(after, 0);
});

test('the visible list: charges last, cut at the cap, but what is ticked is never dropped out of sight', () => {
  const c = (id, ownCharge) => ({ source: 's', stream: '', internalId: id, ownCharge, match: 'exact' }), all = [c('bank', true), c('x'), c('y'), c('z')];
  const ids = (sel, cap) => visibleCandidates(all, cap, new Set(sel)).map((x) => x.internalId);
  assert.deepEqual(ids([], 3), ['x', 'y', 'z']);
  assert.deepEqual(ids([candKey(all[0])], 3), ['x', 'y', 'z', 'bank']);
  assert.deepEqual(ids([], 9), ['x', 'y', 'z', 'bank']);
});

test('linking reads the month of what was ticked, and the rest only when it is not there', async () => {
  const months = { '2026-05': live(rec('1', '2026-05-02'), rec('9', '2026-05-03')), '2024-01': live(rec('2', '2024-01-09')) }, asked = [];
  const read = async (k, r) => { asked.push(r.from ? r.from.slice(0, 7) : 'all'); return r.from ? months[r.from.slice(0, 7)] || null : live(rec('3', '2023-03-03'), rec('2', '2024-01-09')); };
  const got = await readPicked('a', [{ internalId: '1', date: '2026-05-02' }, { internalId: '2', date: '2024-01-09' }], read);
  assert.deepEqual(got.map((r) => r.internalId).sort(), ['1', '2']); assert.deepEqual(asked.sort(), ['2024-01', '2026-05']);
  asked.length = 0;
  assert.deepEqual((await readPicked('a', [{ internalId: '3', date: '2026-05-02' }], read)).map((r) => r.internalId), ['3']);
  assert.deepEqual(asked, ['2026-05', 'all']);
  assert.deepEqual(await readPicked('a', [{ internalId: 'nope' }], read), []);
  assert.deepEqual(await readPicked('a', [{ internalId: 'g', date: '2026-05-02' }], async () => ({ items: { g: { gone: true } } })), [], 'an entry removed meanwhile is not linked');
  await assert.rejects(readPicked('a', [{ internalId: '1', date: '2026-05-02' }], async () => { throw new Error('offline'); }), /offline/);
});

test('fifty sources with slow answers: a fraction of the requests and of the wait', async () => {
  const shards = {}; const ads = [];
  for (let s = 0; s < 50; s++) { ads.push(shop('s' + s)); for (let m = 0; m < 26; m++) { const d = `${2024 + Math.floor(m / 12)}-${String(1 + (m % 12)).padStart(2, '0')}`; shards[`s${s}/${d}`] = live(rec(`${s}-${m}`, d + '-10')); } }
  const { cfg, adapters } = cfgOf(ads), units = searchUnits(cfg, adapters), q = { dateFrom: '2025-06-01', dateTo: '2025-06-13' };
  const before = fakePrim(shards, { ms: 3 }), sBefore = makeShardedStore(before); let t = performance.now();
  for (const u of units) await sBefore.loadSource(u.id);
  const msBefore = performance.now() - t;
  const after = fakePrim(shards, { ms: 3 }), sAfter = makeShardedStore(after); t = performance.now();
  const r = await searchArchive({ units, query: q, readRange: (k, range) => sAfter.loadRange(k, range) });
  const msAfter = performance.now() - t;
  console.log(`requests ${before.ops.length} → ${after.ops.length}; wait ${Math.round(msBefore)} → ${Math.round(msAfter)} ms at 3 ms each`);
  assert.equal(r.candidates.length, 50); assert.ok(after.ops.length <= 150, String(after.ops.length)); assert.ok(msAfter < msBefore / 5);
});

test('the window tells a shop from its invoices by email', () => {
  const a = (id, o = {}) => ({ id, name: 'Tienda Inventada', schema: 'receipt@1', ...o });
  const cfg = { datasources: ['tienda', 'mail-tienda'].map((id) => ({ id, adapter: id, enabled: true })) };
  const units = searchUnits(cfg, { tienda: a('tienda'), 'mail-tienda': a('mail-tienda', { via: 'collection' }) }, { byEmail: (n) => `${n} (correo)` });
  assert.deepEqual(units.map((u) => u.name), ['Tienda Inventada', 'Tienda Inventada (correo)']);
});
