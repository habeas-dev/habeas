// The mail setup travels between the user's computers with the rest of the configuration: which mailboxes (and
// their address), the senders they ignored, and the sources they confirmed. All data here is invented.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let mem = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => (typeof k === 'string' ? { [k]: structuredClone(mem[k]) } : structuredClone(mem)),
  set: async (o) => { Object.assign(mem, structuredClone(o)); },
  remove: async (k) => { for (const x of [].concat(k)) delete mem[x]; },
} } };
globalThis.fetch = async () => { throw new Error('offline'); };
const { applyStoredConfigIfNewer, writeSnapshotIfChanged } = await import('../src/lib/configsync.js');
const { setBackend } = await import('../src/lib/store.js');
const { derivedSource } = await import('../src/lib/derived.js');
const { adoptBoxes, adoptMail, activateBox, removeBox } = await import('../src/lib/mailsync.js');
const { mergeDerivedDs, updateContracts } = await import('../src/lib/mailbox.js');

let SNAP, writes;
beforeEach(() => {
  mem = {}; SNAP = null; writes = 0;
  setBackend({ async getConfig() { return structuredClone(SNAP); }, async putConfig(s) { SNAP = structuredClone(s); writes++; return true; }, async listSources() { return []; }, async loadSource() { return null; }, async saveSource() {} });
});
const src = (over = {}) => derivedSource({ id: 'mail-luz', name: 'Luz Inventada', service: 'facturas@luz.example', rule: { senders: ['facturas@luz.example'], subjects: ['^tu factura$'] }, version: '2026-01-01', ...over });
const DS = { id: 'mail-luz', adapter: 'mail-luz', enabled: true, contracts: [{ id: 'C1', label: 'Casa del pueblo', aliases: ['C1'] }] };
const box = (over = {}) => ({ id: 'gmail-aaaaa', def: 'gmail', enabled: true, account: 'ana@example.test', lastScan: '2026-01-02T00:00:00Z', entries: 7, ...over });
const first = () => ({ 'habeas:config': { version: 1, datasources: [DS], sinks: [], routes: [], collections: [box()], mailDismissed: ['news@tienda.example'] }, 'habeas:sources': [src()] });
const empty = () => ({ 'habeas:config': { version: 1, datasources: [], sinks: [], routes: [] } });
const cfg = () => mem['habeas:config'];

test('a second computer gets the mailbox, its address, the ignored senders and the confirmed source', async () => {
  mem = first(); await writeSnapshotIfChanged(null, 1000);
  mem = empty(); assert.equal(await applyStoredConfigIfNewer(), true);
  const [b] = cfg().collections;
  assert.equal(cfg().collections.length, 1);
  assert.deepEqual([b.def, b.account], ['gmail', 'ana@example.test']);
  assert.equal(b.enabled, false, 'it waits for the permission of this browser');
  assert.ok(!b.lastScan && !b.entries, 'nothing has been searched here: the first search covers the whole period');
  assert.deepEqual(cfg().mailDismissed, ['news@tienda.example']);
  assert.deepEqual(mem['habeas:sources'].map((s) => s.id), ['mail-luz']);
  assert.deepEqual(mem['habeas:sources'][0].rule.senders, ['facturas@luz.example']);
  assert.equal(cfg().datasources[0].contracts[0].label, 'Casa del pueblo');
});

test('every webmail travels, not only Gmail', async () => {
  mem = first();
  cfg().collections = ['gmail', 'outlook', 'yahoo', 'icloud'].map((def) => box({ id: def + '-1', def, account: def + '@example.test' }));
  await writeSnapshotIfChanged(null, 1000);
  mem = empty(); await applyStoredConfigIfNewer();
  assert.deepEqual(cfg().collections.map((c) => c.account).sort(), ['gmail@example.test', 'icloud@example.test', 'outlook@example.test', 'yahoo@example.test']);
});

test('the shared copy holds no index, search date or session', async () => {
  mem = { ...first(), 'habeas:collection:gmail-aaaaa': { m1: { subject: 'ASUNTO PRIVADO' } } };
  await writeSnapshotIfChanged(null, 1000);
  assert.deepEqual(SNAP.mail.collections, [{ def: 'gmail', account: 'ana@example.test' }]);
  assert.ok(!/ASUNTO|lastScan|entries"/.test(JSON.stringify(SNAP.mail.collections)));
});

test('a mailbox already connected here is not repeated, and keeps its own state', async () => {
  mem = first(); await writeSnapshotIfChanged(null, 1000);
  for (const mine of [box({ id: 'gmail-bbbbb', entries: 3 }), { id: 'gmail-bbbbb', def: 'gmail', enabled: true }]) {
    mem = empty(); cfg().collections = [mine];
    await applyStoredConfigIfNewer();
    assert.deepEqual(cfg().collections, [mine]);
    assert.equal(mem['habeas:sources'].length, 1, 'but the sources do arrive');
  }
});

test('an archive written before this version is completed by the computer that has the mail setup, once', async () => {
  mem = first();
  SNAP = { v: 1, savedAt: 500, datasources: [DS], sinks: [], routes: [] };
  await applyStoredConfigIfNewer();
  assert.equal(SNAP.mail.collections.length, 1, 'no edit needed for it to travel');
  assert.equal(writes, 1);
  await applyStoredConfigIfNewer(); await writeSnapshotIfChanged();
  assert.equal(writes, 1, 'and it settles');
});

test('two computers with different mail setups end up with both, and settle', async () => {
  const a = first(); mem = a; await writeSnapshotIfChanged(null, 1000);
  const b = empty(); mem = b;
  cfg().collections = [box({ id: 'outlook-1', def: 'outlook', account: 'ana@outlook.example' })]; cfg().mailDismissed = ['promo@otra.example'];
  await applyStoredConfigIfNewer();
  assert.equal(SNAP.mail.collections.length, 2);
  const w = writes;
  mem = a; await applyStoredConfigIfNewer(); await writeSnapshotIfChanged();
  assert.equal(cfg().collections.length, 2);
  assert.deepEqual([...cfg().mailDismissed].sort(), ['news@tienda.example', 'promo@otra.example']);
  mem = b; await applyStoredConfigIfNewer(); await writeSnapshotIfChanged();
  assert.equal(writes, w, 'no writing back and forth');
});

test('the newer rule of a source wins, whichever side has it', async () => {
  const newer = src({ version: '2026-02-01.abc', rule: { senders: ['facturas@luz.example'], subjects: ['^tu factura$', '^your invoice$'] } });
  mem = first(); mem['habeas:sources'] = [newer]; await writeSnapshotIfChanged(null, 1000);
  mem = first(); await applyStoredConfigIfNewer();
  assert.equal(mem['habeas:sources'][0].version, '2026-02-01.abc');
  mem = first(); await writeSnapshotIfChanged(null, 2000);
  assert.equal(SNAP.mail.sources[0].version, '2026-02-01.abc', 'an older rule never replaces it in the shared copy');
});

test('changing only a rule reaches the shared copy', async () => {
  mem = first(); await writeSnapshotIfChanged(null, 1000);
  mem['habeas:sources'] = [src({ version: '2026-03-01.x' })];
  assert.equal(await writeSnapshotIfChanged(null, 2000), true);
  assert.equal(SNAP.mail.sources[0].version, '2026-03-01.x');
});

test('only mail sources are taken from the shared copy, never one that calls a website', async () => {
  mem = first(); await writeSnapshotIfChanged(null, 1000);
  SNAP.mail.sources.push({ ...src({ id: 'mail-web' }), via: undefined }, { ...src({ id: 'mail-host' }), api: { host: 'https://malo.example', list: { path: '/x', paging: 'none', itemsPath: 'x' } }, match: ['https://malo.example/*'] }, { id: 'mail-roto', via: 'collection' });
  mem = empty(); await applyStoredConfigIfNewer();
  assert.deepEqual(mem['habeas:sources'].map((s) => s.id), ['mail-luz']);
});

test('a mailbox removed here does not come back, and connecting it again forgets the removal', async () => {
  mem = first(); await writeSnapshotIfChanged(null, 1000);
  await chrome.storage.local.set({ 'habeas:config': removeBox(cfg(), 'gmail-aaaaa') });
  await writeSnapshotIfChanged(null, 2000); await applyStoredConfigIfNewer();
  assert.deepEqual(cfg().collections, []);
  assert.equal(SNAP.mail.collections.length, 1, 'the other computers keep it');
  const back = activateBox(cfg(), { def: 'gmail', id: 'gmail-new' });
  assert.equal(back.collections[0].enabled, true);
  assert.deepEqual(back.mailRemoved, []);
});

test('activating a mailbox that came from another computer turns that one on', () => {
  const c = activateBox({ collections: [{ id: 'gmail-x', def: 'gmail', account: 'ana@example.test', enabled: false }] }, { id: 'gmail-x' });
  assert.deepEqual(c.collections, [{ id: 'gmail-x', def: 'gmail', account: 'ana@example.test', enabled: true }]);
});

test('a waiting mailbox goes once the same account is connected here', () => {
  const c = adoptBoxes([box(), { id: 'gmail-x', def: 'gmail', account: 'ana@example.test', enabled: false }], [], []);
  assert.deepEqual(c.map((x) => x.id), ['gmail-aaaaa']);
});

test('creating again a source whose contracts are already named keeps those names', () => {
  const r = mergeDerivedDs(DS, src(), { contracts: [{ id: 'C1', label: 'Luz C1', aliases: ['C1', 'X9'] }, { id: 'C2', label: 'Luz C2', aliases: ['C2'] }], assign: { m1: 'C1', m2: 'C2' } });
  assert.deepEqual(r.ds.contracts.map((c) => c.label), ['Casa del pueblo', 'Luz C2']);
  assert.deepEqual(r.ds.groupLabels, ['Casa del pueblo', 'Luz C2']);
  assert.deepEqual(r.assign, { m1: 'C1', m2: 'C2' });
});

test('a contract the user filed an invoice under on another computer is not dropped here', async () => {
  const run = async (contracts, idx) => {
    const ds = { ...DS, contracts };
    await updateContracts({ cfg: { datasources: [ds], collections: [box()] }, adapters: { 'mail-luz': src() }, getIdx: async () => idx, saveIdx: async () => {} });
    return ds.contracts;
  };
  const entry = { id: 'm1', from: 'facturas@luz.example', subject: 'Tu factura', date: '2026-01-05' };
  const there = await run([{ id: 'C7', label: 'C7', aliases: ['C7'] }], { m1: { ...entry, contract: 'C7', contractBy: 'user' } });
  assert.equal(there.length, 1);
  const here = await run(there, { m1: entry }); // this computer's index does not know who filed it
  assert.deepEqual(here.map((c) => c.id), ['C7']);
});

test('a mail source removed here is not installed again from the shared copy', () => {
  const shared = { collections: [], dismissed: [], sources: [src()] };
  const cfg = { datasources: [], removed: { datasources: ['mail-luz'] } };
  assert.deepEqual(adoptMail(cfg, [], shared).sources, []);
  assert.deepEqual(adoptMail({ datasources: [] }, [], shared).sources.map((s) => s.id), ['mail-luz']);
  assert.deepEqual(adoptMail({ ...cfg, datasources: [{ id: 'mail-luz', adapter: 'mail-luz' }] }, [], shared).sources.map((s) => s.id), ['mail-luz'], 'unless it was created again');
});
