// The seam a derived source crosses to reach the Archive: the REAL lister (listSourceInto) over the index, with the
// datasource exactly as Settings → Mailboxes creates it (contracts as groups, all selected). Synthetic values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listSourceInto } from '../src/runtime/lister.js';
import { setBackend, getRecords } from '../src/lib/store.js';
import { derivedSource, contractSelection, healDerivedLabels, upgradeDerived } from '../src/lib/derived.js';
import { collectionNet } from '../src/lib/collection.js';
import { refreshDerived } from '../src/lib/mailbox.js';
import { storeKeyOf, outputsOf } from '../src/lib/outputs.js';

const mem = () => { const db = {}; return { db, async loadSource(id) { return db[id] || null; }, async saveSource(id, d) { db[id] = d; }, async listSources() { return Object.keys(db); } }; };
const entry = (n, contract) => ({
  id: `<m${n}@mx.energy.example>#1`, messageId: `<m${n}@mx.energy.example>`, messageIdKind: 'header', position: 1,
  mailbox: { provider: 'gmail', account: 'me@example.com' }, from: 'facturas@energy.example', fromName: 'Example Energy',
  subject: `Tu factura de gas ${n}`, date: `2026-0${n}-05`, amount: 30 + n, currency: 'EUR', invoiceNumber: `F-000${n}`,
  attachment: { name: `f${n}.pdf`, position: 1 }, extraction: 'text', tokens: [contract], pairs: [], contract,
});
const index = { a: entry(1, 'CTRA0001'), b: entry(2, 'CTRA0001'), c: entry(3, 'CTRB0002') };
const adapter = () => derivedSource({ id: 'mail-example-energy', name: 'Example Energy', service: 'energy.example', groupNoun: 'contract',
  rule: { senders: ['energy.example'], subjects: ['^tu factura de .+$'] }, categories: ['energy'] });
const contracts = [{ id: 'CTRA0001', label: 'Gas · Home A', aliases: ['CTRA0001'] }, { id: 'CTRB0002', label: 'Gas · Home B', aliases: ['CTRB0002'] }];
const ds = () => ({ id: 'mail-example-energy', adapter: 'mail-example-energy', enabled: true, contracts, ...contractSelection(contracts) });
// What 0.10.14.5–.14 saved: labels as an id → label object, where every other source keeps a list.
const legacyDs = () => ({ ...ds(), groupLabels: Object.fromEntries(contracts.map((c) => [c.id, c.label])) });

test('contractSelection: the account allow-list in the shape every source uses (parallel lists)', () => {
  const s = contractSelection(contracts);
  assert.deepEqual(s.groups, ['CTRA0001', 'CTRB0002']);
  assert.deepEqual(s.groupLabels, ['Gas · Home A', 'Gas · Home B']);
  assert.deepEqual(s.groupsSeen, [{ id: 'CTRA0001', label: 'Gas · Home A' }, { id: 'CTRB0002', label: 'Gas · Home B' }]);
});

test('healDerivedLabels: a source saved with the object shape is repaired in place, once', () => {
  const cfg = { datasources: [legacyDs(), { id: 'other', groupLabels: ['x'] }] };
  assert.equal(healDerivedLabels(cfg), true);
  assert.deepEqual(cfg.datasources[0].groupLabels, ['Gas · Home A', 'Gas · Home B']);
  assert.deepEqual(cfg.datasources[1].groupLabels, ['x']);
  assert.equal(healDerivedLabels(cfg), false, 'nothing left to repair');
});

test('a derived source created in Mailboxes lists its invoices into the canonical store', async () => {
  setBackend(mem());
  const a = adapter();
  const r = await listSourceInto(a, { ds: ds(), auth: {}, net: collectionNet(index, a.rule, contracts), persistDs: async () => {} });
  assert.equal(r.listed, 3, JSON.stringify(r));
  const sk = storeKeyOf('mail-example-energy', outputsOf(a)[0].stream);
  const recs = await getRecords(sk);
  assert.equal(recs.length, 3);
  assert.deepEqual(recs.map((x) => x.account && x.account.id).sort(), ['CTRA0001', 'CTRA0001', 'CTRB0002']);

});

test('refreshDerived with the real lister fills the store, even for a source saved by the broken build', async () => {
  setBackend(mem());
  const a = adapter();
  const cfg = { collections: [{ id: 'gmail-x', def: 'gmail' }], datasources: [legacyDs()] }; // as saved by the broken build
  const out = await refreshDerived({ cfg, adapters: { [a.id]: a }, getIdx: async () => index,
    listInto: (ad, opts) => listSourceInto(ad, { ...opts, persistDs: async () => {} }) });
  assert.equal(out[0].error, undefined, out[0].error);
  assert.equal(out[0].listed, 3);
});

test('upgradeDerived: a source made by an earlier build gets the contract label mapped (no card-style digits appended)', () => {
  const old = adapter(); delete old.api.groups.fields.label;
  const up = upgradeDerived(old);
  assert.equal(up.api.groups.fields.label, 'label');
  assert.equal(upgradeDerived(up), null, 'nothing to upgrade');
  assert.equal(upgradeDerived({ id: 'x', api: { host: 'https://x.example' } }), null, 'only mail-derived sources');
});

import { accountOfRecord } from '../src/lib/accountlineage.js';
test('accountOfRecord: the Archive files an invoice under its contract; other records by their group', () => {
  assert.equal(accountOfRecord({ _schema: 'invoice@2', account: { id: 'CTRA0001', label: 'Gas · Home A' } }), 'Gas · Home A');
  assert.equal(accountOfRecord({ _schema: 'invoice@2', account: { id: 'CTRA0001' } }), 'CTRA0001');
  assert.equal(accountOfRecord({ group: 'Card 1234', account: { label: 'x' } }), 'Card 1234', 'a group wins');
  assert.equal(accountOfRecord({ _schema: 'transaction@1', account: { label: 'x' } }), '', 'only invoices fall back to account');
  assert.equal(accountOfRecord(null), '');
});

test('a derived source lists invoices whose contract label is exactly the one the user sees', async () => {
  setBackend(mem());
  const a = adapter();
  await listSourceInto(a, { ds: ds(), auth: {}, net: collectionNet(index, a.rule, contracts), persistDs: async () => {} });
  const recs = await getRecords(storeKeyOf('mail-example-energy', outputsOf(a)[0].stream));
  assert.deepEqual(recs.map(accountOfRecord).sort(), ['Gas · Home A', 'Gas · Home A', 'Gas · Home B'], 'no card-style digits appended');
});
