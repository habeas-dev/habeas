// Identity continuity. A site can change how it identifies the same data — a redesign, a new API, an account
// re-issued under a new id — and every record then arrives under an id the archive has never seen. Taken at
// face value that stores each movement or statement TWICE and delivers it again to every destination.
//
// So, generically: when a listed record's id is unknown, look in the archive for a record of the same stream
// with the same NATURAL KEY (by default, per record shape: account label, date, amount, currency, concept…)
// that this listing did not already claim under its own id. If there is one, the new record INHERITS the
// stored id: the archive updates it in place and the destinations' ledgers see nothing new. Each stored record
// can be inherited once, so two identical charges on the same day stay two. A source can declare its own key
// (`identity.naturalKey`) or turn the matching off (`identity: false`). Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptStoredIdentities, naturalKeyFields } from '../src/lib/identity.js';
import { listSourceInto } from '../src/runtime/lister.js';
import { setBackend, getRecords } from '../src/lib/store.js';

const tx = (id, date, amount, description, group = 'Demo Card 1111') => ({ internalId: id, record: { internalId: id, date, amount, currency: 'EUR', description, group } });

test('default keys per record shape; a source can declare its own or opt out', () => {
  assert.deepEqual(naturalKeyFields({ schema: 'transaction@1' }), ['group', 'date', 'amount', 'currency', 'description']);
  assert.ok(naturalKeyFields({ schema: 'invoice@2' }).includes('date'));
  assert.deepEqual(naturalKeyFields({ schema: 'transaction@1', identity: { naturalKey: ['date', 'amount'] } }), ['date', 'amount']);
  assert.equal(naturalKeyFields({ schema: 'transaction@1', identity: false }), null);
  assert.equal(naturalKeyFields({ schema: 'somethingelse@1' }), null, 'no guess for a shape it does not know');
});

test('a record under a new id inherits the stored record with the same natural key', () => {
  const stored = [tx('OLD|a', '2026-03-01', 12.5, 'PANADERIA EJEMPLO').record, tx('OLD|b', '2026-03-02', 40, 'SUPER EJEMPLO').record];
  const docs = [tx('NEW|1', '2026-03-01', 12.5, 'Panaderia  Ejemplo'), tx('NEW|2', '2026-03-05', 3, 'NUEVA TIENDA')];
  const n = adoptStoredIdentities(docs, stored, naturalKeyFields({ schema: 'transaction@1' }));
  assert.equal(n, 1);
  assert.equal(docs[0].internalId, 'OLD|a', 'same movement: keeps the identity it already has in the archive');
  assert.equal(docs[0].record.internalId, 'OLD|a');
  assert.equal(docs[1].internalId, 'NEW|2', 'a genuinely new movement keeps its own new id');
});

test('two identical charges the same day: each stored one is inherited once, a third identical one is new', () => {
  const stored = [tx('OLD|x|0', '2026-03-02', 2.1, 'CAFE').record, tx('OLD|x|1', '2026-03-02', 2.1, 'CAFE').record];
  const docs = [tx('N|0', '2026-03-02', 2.1, 'CAFE'), tx('N|1', '2026-03-02', 2.1, 'CAFE'), tx('N|2', '2026-03-02', 2.1, 'CAFE')];
  adoptStoredIdentities(docs, stored, naturalKeyFields({ schema: 'transaction@1' }));
  assert.deepEqual(docs.map((d) => d.internalId).sort(), ['N|2', 'OLD|x|0', 'OLD|x|1']);
});

test('a stored record the listing still returns under its OWN id is never given to another', () => {
  // The old charge is still listed with its old id; a new identical one the same day must not take it.
  const stored = [tx('ID-1', '2026-03-02', 2.1, 'CAFE').record];
  const docs = [tx('ID-1', '2026-03-02', 2.1, 'CAFE'), tx('ID-2', '2026-03-02', 2.1, 'CAFE')];
  adoptStoredIdentities(docs, stored, naturalKeyFields({ schema: 'transaction@1' }));
  assert.deepEqual(docs.map((d) => d.internalId), ['ID-1', 'ID-2']);
});

test('different account, sign or currency never match', () => {
  const stored = [tx('OLD', '2026-03-01', 10, 'X').record];
  for (const d of [tx('N', '2026-03-01', 10, 'X', 'Other Card 2222'), tx('N', '2026-03-01', -10, 'X'), { ...tx('N', '2026-03-01', 10, 'X'), record: { ...tx('N', '2026-03-01', 10, 'X').record, currency: 'USD' } }]) {
    const docs = [d];
    adoptStoredIdentities(docs, stored, naturalKeyFields({ schema: 'transaction@1' }));
    assert.equal(docs[0].internalId, 'N');
  }
});

test('records too thin to identify (no date) are left alone, and tombstoned stored records are not revived', () => {
  const stored = [{ ...tx('OLD', '2026-03-01', 10, 'X').record, gone: true }, { internalId: 'NODATE', amount: 1, currency: 'EUR', description: 'Y', group: 'Demo Card 1111' }];
  const docs = [tx('N1', '2026-03-01', 10, 'X'), { internalId: 'N2', record: { internalId: 'N2', amount: 1, currency: 'EUR', description: 'Y', group: 'Demo Card 1111' } }];
  adoptStoredIdentities(docs, stored, naturalKeyFields({ schema: 'transaction@1' }));
  assert.deepEqual(docs.map((d) => d.internalId), ['N1', 'N2']);
});

test('seam: listing a source whose site re-issued every id does not duplicate the archive', async () => {
  const db = {};
  setBackend({ db, async loadSource(id) { return db[id] || null; }, async saveSource(id, d) { db[id] = d; }, async listSources() { return Object.keys(db); } });
  const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  const adapter = (prefix) => ({ id: 'demo-bank', schema: 'transaction@1', api: { host: 'https://h.example', list: { paging: 'none', itemsPath: 'items' } },
    fields: { internalId: `${prefix}{id}`, date: 'd', amount: 'a', currency: 'c', description: 'n' } });
  const items = [{ id: '1', d: '2026-03-01', a: 5, c: 'EUR', n: 'UNO' }, { id: '2', d: '2026-03-02', a: 6, c: 'EUR', n: 'DOS' }];
  await listSourceInto(adapter('old-'), { auth: { byPath: {}, merged: {} }, net: async () => json({ items }), ds: {} });
  // The site changes its identifiers: same movements, new ids — plus one genuinely new movement.
  const r = await listSourceInto(adapter('new-'), { auth: { byPath: {}, merged: {} }, net: async () => json({ items: [...items, { id: '3', d: '2026-03-03', a: 7, c: 'EUR', n: 'TRES' }] }), ds: {} });
  const ids = (await getRecords('demo-bank')).map((x) => x.internalId).sort();
  assert.deepEqual(ids, ['new-3', 'old-1', 'old-2'], 'the archive holds each movement once');
  assert.equal(r.new, 1, 'only the genuinely new movement counts as new');
});

test('delivery: what a destination already received under the old ids is not delivered again', async () => {
  const { adoptForDelivery } = await import('../src/lib/identity.js');
  const delivered = { 'OLD|a': true };
  const stored = [tx('OLD|a', '2026-03-01', 12.5, 'PANADERIA').record];
  const docs = [tx('NEW|1', '2026-03-01', 12.5, 'PANADERIA'), tx('NEW|2', '2026-03-04', 1, 'OTRA')];
  await adoptForDelivery(docs, (id) => !!delivered[id], async () => stored, naturalKeyFields({ schema: 'transaction@1' }));
  assert.deepEqual(docs.filter((d) => !delivered[d.internalId]).map((d) => d.internalId), ['NEW|2']);
});

test('delivery: nothing unknown → the archive is not even read', async () => {
  const { adoptForDelivery } = await import('../src/lib/identity.js');
  let reads = 0;
  await adoptForDelivery([tx('A', '2026-03-01', 1, 'X')], () => true, async () => { reads++; return []; }, ['date', 'amount']);
  assert.equal(reads, 0);
});

test('validation: identity is false or a natural key of at least two fields', async () => {
  const { validateAdapter } = await import('../src/adapters/validate.js');
  const base = { id: 'demo', name: 'Demo', service: 'demo', match: ['https://www.example.com/*'], categories: ['card'], schema: 'transaction@1',
    fields: { internalId: 'id', date: 'date' }, auth: { mode: 'cookie', replayHeaders: [] }, api: { host: 'https://www.example.com', list: { path: '/l', itemsPath: 'x' } } };
  assert.ok(validateAdapter({ ...base, identity: false }).ok);
  assert.ok(validateAdapter({ ...base, identity: { naturalKey: ['date', 'amount'] } }).ok);
  assert.equal(validateAdapter({ ...base, identity: { naturalKey: ['date'] } }).ok, false);
  assert.equal(validateAdapter({ ...base, identity: true }).ok, false);
});
