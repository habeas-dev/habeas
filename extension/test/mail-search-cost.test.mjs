// What a mail search costs after reading the mail: the index is large (every message looked at) and the archive is
// usually in a cloud, so neither may be gone through once per source. Invented data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
let mem = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => (typeof k === 'string' ? { [k]: structuredClone(mem[k]) } : structuredClone(mem)),
  set: async (o) => { Object.assign(mem, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete mem[x]; },
} } };
const { updateContracts, refreshDerived } = await import('../src/lib/mailbox.js');
const { derivedSource } = await import('../src/lib/derived.js');
const { listSourceInto, storedOf } = await import('../src/runtime/lister.js');
const { setBackend, getRecords } = await import('../src/lib/store.js');
const { makeShardedStore, pathPrim } = await import('../src/lib/store/sharded.js');

const NAMES = ['luz', 'agua', 'gas', 'movil', 'web', 'nube'];
const sources = (grouped) => Object.fromEntries(NAMES.map((n) => [n, derivedSource({ id: n, name: n, service: n + '.example', rule: { senders: [n + '.example'], subjects: [] }, grouped })]));
const adapters = sources(true), plain = sources(false);
const setup = () => ({ collections: [{ id: 'g', def: 'gmail' }, { id: 'o', def: 'outlook' }], datasources: NAMES.map((n) => ({ id: n, adapter: n, enabled: true, contracts: [] })) });
const invoice = (n, i) => ({ id: n + i, messageId: '<' + n + i + '@x.example>', from: 'f@' + n + '.example', subject: 'Factura', date: '2026-0' + (i + 1) + '-05', amount: 10 + i, currency: 'EUR', pairs: [{ label: 'Contrato', value: 'CONTRATO' + n.toUpperCase() + (i % 2) }], mailbox: { provider: 'gmail', account: 'ana@example.test' } });
const index = () => Object.fromEntries(NAMES.flatMap((n) => [0, 1, 2, 3].map((i) => [n + i, invoice(n, i)])));

test('sorting into contracts writes each index once, and not at all when nothing changed', async () => {
  const cfg = setup(), store = { g: index(), o: {} }, log = [];
  const run = () => updateContracts({ cfg, adapters, getIdx: async (id) => store[id], saveIdx: async (id, x) => { log.push('index ' + id); store[id] = x; }, saveDs: async (id) => { log.push('source'); } });
  await run();
  assert.equal(store.g.luz0.contract, 'CONTRATOLUZ0');
  assert.equal(store.g.nube3.contract, 'CONTRATONUBE1');
  assert.deepEqual(log, ['index g', ...NAMES.map(() => 'source')], 'the invoices first, then the contracts they name');
  log.length = 0;
  await run();
  assert.deepEqual(log, []);
});

test('a contract that is gone is taken off its invoices, and that is written', async () => {
  const cfg = setup(), store = { g: { x: { ...invoice('luz', 0), id: 'x', pairs: [], contract: '01/02/2026' } }, o: {} }; let saves = 0;
  cfg.datasources[0].contracts = [{ id: '01/02/2026', label: '01/02/2026', aliases: [] }];
  await updateContracts({ cfg, adapters, getIdx: async (id) => store[id], saveIdx: async (id, x) => { saves++; store[id] = x; } });
  assert.equal(store.g.x.contract, undefined);
  assert.equal(saves, 1);
});

// The real lister over the real sharded store, on a disk that takes its time.
function slowDisk() {
  const disk = {}, stat = { reading: 0, most: 0, writing: 0, mostWrites: 0 };
  const wait = () => new Promise((r) => setTimeout(r, 5));
  setBackend(makeShardedStore(pathPrim({
    async readJson(p) { stat.reading++; stat.most = Math.max(stat.most, stat.reading); await wait(); stat.reading--; return structuredClone(disk[p] ?? null); },
    async writeJson(p, o) { stat.writing++; stat.mostWrites = Math.max(stat.mostWrites, stat.writing); await wait(); stat.writing--; disk[p] = structuredClone(o); },
    async removePath(p) { delete disk[p]; },
    async listDir(d) { await wait(); return Object.keys(disk).filter((p) => p.startsWith(d + '/')).map((p) => ({ name: p.slice(d.length + 1), isDir: false })); },
  })));
  return stat;
}
test('what the archive has of each source is read ahead, a few at a time, and written one at a time', async () => {
  const stat = slowDisk(), cfg = setup(); let idx = index(), begun = 0, running = 0, most = 0, listing = 0;
  const deps = { cfg, adapters: plain, getIdx: async (id) => (id === 'g' ? idx : {}),
    readStored: async (ds, a) => { begun++; most = Math.max(most, ++running); try { return await storedOf(ds, a); } finally { running--; } },
    listInto: async (a, o) => { assert.equal(++listing, 1, 'one source at a time'); try { return await listSourceInto(a, { ...o, persistDs: async () => {} }); } finally { listing--; } } };
  const first = await refreshDerived(deps);
  assert.deepEqual(first.map((r) => [r.ds, r.new, r.error]), NAMES.map((n) => [n, 4, undefined]));
  assert.equal(begun, NAMES.length);
  assert.ok(most > 1 && most <= 4, 'several, but not all at once: ' + most);
  assert.equal(stat.mostWrites, 1);
  idx = { ...idx, luz9: { ...invoice('luz', 4), id: 'luz9', messageId: '<luz9@x.example>' } };
  const second = await refreshDerived(deps);
  assert.deepEqual(second.map((r) => r.new), [1, 0, 0, 0, 0, 0]);
  assert.equal((await getRecords('luz')).length, 5);
});

test('a source whose archive cannot be read ahead is listed as before', async () => {
  slowDisk(); const cfg = setup();
  const r = await refreshDerived({ cfg, adapters: plain, getIdx: async (id) => (id === 'g' ? index() : {}), readStored: async () => { throw new Error('503'); }, listInto: (a, o) => listSourceInto(a, { ...o, persistDs: async () => {} }) });
  assert.deepEqual(r.map((x) => [x.new, x.error]), NAMES.map(() => [4, undefined]));
});
