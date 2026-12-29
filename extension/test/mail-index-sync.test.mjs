// A mailbox's index and the date of its last search travel together between the user's computers, so the next one
// carries on where the other left off. Invented data; the store is the real sharded layer over an in-memory disk.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
let mem = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => (typeof k === 'string' ? { [k]: structuredClone(mem[k]) } : structuredClone(mem)),
  set: async (o) => { Object.assign(mem, structuredClone(o)); },
  remove: async (k) => { for (const x of [].concat(k)) delete mem[x]; },
} } };
const { syncMailIndex, mergeIndexes } = await import('../src/lib/mailindex.js');
const { setBackend } = await import('../src/lib/store.js');
const { makeShardedStore, pathPrim } = await import('../src/lib/store/sharded.js');
const { getIndex, mergeIndex } = await import('../src/lib/collection.js');
const { assignEntry } = await import('../src/lib/contracts.js');
const { derivedSource } = await import('../src/lib/derived.js');
const { scanWindow } = await import('../src/lib/mailbox.js');

let disk, writes, broken;
beforeEach(() => {
  mem = {}; disk = {}; writes = 0; broken = '';
  setBackend(makeShardedStore(pathPrim({
    async readJson(p) { return broken === 'read' ? null : structuredClone(disk[p] ?? null); },
    async writeJson(p, o) { disk[p] = structuredClone(o); writes++; },
    async removePath(p) { delete disk[p]; },
    async listDir(d, strict) { if (broken === 'list') { if (strict) throw new Error('503'); return []; } return Object.keys(disk).filter((p) => p.startsWith(d + '/')).map((p) => ({ name: p.slice(d.length + 1), isDir: false })); },
  })));
});
const e = (id, over = {}) => ({ id, subject: 'Factura ' + id, from: 'f@luz.example', date: '2026-01-05', attachment: { position: 1, name: 'f.pdf' }, ...over });
const plain = (id, over = {}) => e(id, { attachment: null, from: 'boletin@otra.example', subject: 'Noticias', ...over });
const col = (over = {}) => ({ id: 'gmail-a', def: 'gmail', account: 'ana@example.test', enabled: true, ...over });
const setup = (c, idx) => ({ 'habeas:config': { datasources: [], sinks: [], routes: [], collections: [c] }, 'habeas:collection:gmail-a': idx });
const mine = () => mem['habeas:config'].collections[0];
const sync = (opts) => syncMailIndex('gmail-a', opts);
const file = () => Object.values(disk)[0];
const D1 = '2026-01-10T10:00:00.000Z', D2 = '2026-01-20T10:00:00.000Z';

test('the index and the date reach a second computer, whose first search is then short', async () => {
  mem = setup(col({ lastScan: D1, entries: 2 }), { m1: e('m1'), m2: e('m2') });
  await sync();
  mem = setup(col({ enabled: false }), {});
  await sync({ pull: true });
  assert.deepEqual(Object.keys(await getIndex('gmail-a')), ['m1', 'm2']);
  assert.deepEqual([mine().lastScan, mine().entries, mine().enabled], [D1, 2, false]);
  assert.equal(scanWindow(mine(), { api: { list: { windows: { max: '3y' } } } }, Date.parse(D2)), '17d');
});

test('both computers add to it and nobody loses anything; then nothing more is written', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1') }); const a = mem; await sync();
  mem = setup(col({ lastScan: D2 }), { m2: e('m2') }); const b = mem; await sync();
  assert.deepEqual(Object.keys(file().index).sort(), ['m1', 'm2']);
  mem = a; await sync({ pull: true });
  assert.equal(mine().lastScan, D2);
  const w = writes;
  await sync(); await sync({ pull: true }); mem = b; await sync({ pull: true });
  assert.equal(writes, w);
});

test('a shared index that cannot be read is never overwritten, and its date never taken', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1') }); await sync();
  const before = structuredClone(disk);
  for (const how of ['read', 'list']) {
    broken = how; mem = setup(col({ lastScan: D2 }), { m9: e('m9') });
    assert.equal((await sync({ pull: true })).status, 'unreadable');
    assert.deepEqual(disk, before);
    assert.equal(mine().lastScan, D2);
  }
});

test('each account has its own shared index', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1') }); await sync();
  mem = setup(col({ lastScan: D1, account: 'otra@example.test' }), { x1: e('x1') }); await sync();
  assert.equal(Object.keys(disk).length, 2);
  assert.deepEqual(Object.keys(await getIndex('gmail-a')), ['x1']);
});

test('a mailbox whose address is not known yet shares nothing', async () => {
  mem = setup(col({ account: undefined }), { m1: e('m1') });
  await sync({ pull: true });
  assert.equal(writes, 0);
});

test('changing where the archive is kept shares the index there too', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1') }); await sync();
  disk = {}; mem['habeas:store'] = { backend: 'dropbox', sinkId: 'otro' };
  await sync();
  assert.equal(Object.keys(disk).length, 1);
});

test('an invoice filed by hand on one computer is filed on the other, and the last choice wins', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1') }); const a = mem; await sync();
  mem = setup(col({}), {}); const b = mem; await sync({ pull: true });
  const file2 = async (c, at) => { const r = assignEntry(await getIndex('gmail-a'), [{ id: c, aliases: [] }], 'm1', c, at); mem['habeas:collection:gmail-a'] = r.index; await sync(); };
  await file2('C1', D1); mem = a; await sync({ pull: true });
  assert.equal((await getIndex('gmail-a')).m1.contract, 'C1');
  await file2('C2', D2); mem = b; await sync({ pull: true });
  assert.equal((await getIndex('gmail-a')).m1.contract, 'C2');
});

test('a hand-made choice survives a later search made elsewhere', () => {
  const r = mergeIndexes({ index: { m1: e('m1', { contract: 'AUTO' }) }, lastScan: D2 }, { index: { m1: e('m1', { contract: 'MIA', contractBy: 'user' }) }, lastScan: D1 });
  assert.deepEqual([r.index.m1.contract, r.index.m1.contractBy], ['MIA', 'user']);
});

test('a message found deleted stays deleted, unless it was seen again afterwards', () => {
  const gone = { index: { m1: e('m1', { gone: true, goneAt: D1 }) }, lastScan: D1 };
  assert.equal(mergeIndexes({ index: { m1: e('m1') }, lastScan: D2 }, gone).index.m1.gone, true);
  const back = mergeIndex(gone.index, [e('m1')], { at: D2 }).index;
  assert.ok(!mergeIndexes({ index: back, lastScan: D2 }, gone).index.m1.gone);
  assert.ok(!mergeIndexes(gone, { index: back, lastScan: D2 }).index.m1.gone);
});

test('a search finishing while the shared index is being read is not lost', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1') }); await sync();
  mem = setup(col({}), {});
  const p = sync({ pull: true });
  mem['habeas:collection:gmail-a'] = { m5: e('m5') };
  await p;
  assert.deepEqual(Object.keys(await getIndex('gmail-a')).sort(), ['m1', 'm5']);
});

// What is shared: only what the Mailboxes screen needs elsewhere. A real index was mostly mail that is not an invoice.
const LUZ = derivedSource({ id: 'mail-luz', name: 'Luz', service: 'f@luz.example', rule: { senders: ['f@luz.example'], subjects: ['^tu recibo$'] } });
const withSource = (m) => { m['habeas:sources'] = [LUZ]; m['habeas:config'].datasources = [{ id: 'mail-luz', adapter: 'mail-luz', enabled: true }]; return m; };
const receipt = () => plain('r1', { from: 'f@luz.example', subject: 'Tu recibo' });

test('only messages with a file, of the user’s sources or filed by hand are shared; this device keeps all', async () => {
  mem = withSource(setup(col({ lastScan: D1 }), { m1: e('m1'), r1: receipt(), n1: plain('n1'), h1: plain('h1', { contract: 'C1', contractBy: 'user' }) }));
  await sync();
  assert.deepEqual(Object.keys(file().index).sort(), ['h1', 'm1', 'r1']);
  assert.equal(Object.keys(await getIndex('gmail-a')).length, 4);
});

test('a complete index shared by the previous version is cut down, and nothing is lost here', async () => {
  mem = withSource(setup(col({ lastScan: D1 }), { m1: e('m1'), n1: plain('n1') })); await sync();
  const [path] = Object.keys(disk);
  disk[path] = { ...file(), v: 1, index: { m1: e('m1'), n1: plain('n1'), r1: receipt() } };
  await sync({ pull: true });
  assert.deepEqual(Object.keys(file().index).sort(), ['m1', 'r1']);
  assert.ok((await getIndex('gmail-a')).n1);
});

test('a computer that does not know a source yet leaves what the other shared of it', async () => {
  mem = withSource(setup(col({ lastScan: D1 }), { r1: receipt() })); await sync();
  mem = setup(col({ lastScan: D2 }), { m2: e('m2') });
  await sync({ pull: true });
  assert.deepEqual(Object.keys(file().index).sort(), ['m2', 'r1']);
  const w = writes; await sync(); await sync({ pull: true });
  assert.equal(writes, w);
});

test('creating a source shares its messages; finding mail that is not shared writes nothing', async () => {
  mem = setup(col({ lastScan: D1 }), { m1: e('m1'), r1: receipt() }); await sync();
  assert.deepEqual(Object.keys(file().index), ['m1']);
  mem['habeas:collection:gmail-a'].n7 = plain('n7'); const w = writes; await sync();
  assert.equal(writes, w);
  withSource(mem); await sync();
  assert.deepEqual(Object.keys(file().index).sort(), ['m1', 'r1']);
});

const luz = (over) => e('m1', { subject: 'Tu recibo', ...over });
test('a later search by a computer without the sources does not undo the contracts already worked out', async () => {
  const contracts = [{ id: 'C1', label: 'Casa', aliases: [] }];
  mem = withSource(setup(col({ lastScan: D1 }), { m1: luz({ contract: 'C1' }), m2: e('m2') }));
  mem['habeas:config'].datasources[0].contracts = contracts; const a = mem; await sync();
  mem = setup(col({ lastScan: D2 }), { m1: luz(), m2: e('m2') });
  await sync();                                 // it does not know the source: it must not decide
  assert.equal(file().index.m1.contract, 'C1', 'in the shared copy');
  mem = a; await sync({ pull: true });
  assert.equal((await getIndex('gmail-a')).m1.contract, 'C1', 'nor in the computer that worked it out');
});

test('a contract the later search dropped, knowing the source, stays dropped', async () => {
  mem = withSource(setup(col({ lastScan: D1 }), { m1: luz({ contract: 'VIEJO' }) }));
  mem['habeas:config'].datasources[0].contracts = [{ id: 'C1' }]; await sync();
  mem = withSource(setup(col({ lastScan: D2 }), { m1: luz() }));
  mem['habeas:config'].datasources[0].contracts = [{ id: 'C1' }]; await sync();
  assert.equal(file().index.m1.contract, undefined);
});
