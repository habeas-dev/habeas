// Contract discovery must not take per-document or per-party identifiers for contracts. Every value is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverContracts } from '../src/lib/contracts.js';

const E = (id, date, tokens, pairs = []) => ({ id, date, tokens, pairs });
const ids = (d) => d.contracts.map((c) => c.id).sort();

test('an invoice and its receipt share a number for ONE charge: that is not a contract per month', () => {
  // Each month: an invoice mail and a receipt mail, both carrying the invoice number; the receipt number is the
  // receipt's own. The customer's invoice prefix (QWERTY77) runs across every month.
  const es = [];
  for (let m = 1; m <= 5; m++) {
    const inv = `QWERTY77-000${m}`;
    es.push(E(`i${m}`, `2026-0${m}-03`, [inv]), E(`r${m}`, `2026-0${m}-03`, [inv, `3141-59${m}6-5358`]));
  }
  const d = discoverContracts(es);
  assert.deepEqual(ids(d), ['QWERTY77'], JSON.stringify(d.contracts));
  assert.equal(d.ambiguous.length, 0);
});

test('two customer invoice prefixes running at the same time are two accounts', () => {
  const es = [];
  for (let m = 1; m <= 4; m++) {
    es.push(E(`a${m}`, `2026-0${m}-02`, [`AAAA1111-000${m}`]), E(`b${m}`, `2026-0${m}-09`, [`BBBB2222-000${m}`]));
  }
  assert.deepEqual(ids(discoverContracts(es)), ['AAAA1111', 'BBBB2222']);
});

test('a transaction id seen in two mails of the same day is not a contract', () => {
  const es = [
    E('p1', '2026-02-10', ['7XK3209ZQ81']), E('p2', '2026-02-10', ['7XK3209ZQ81']),
    E('p3', '2026-03-14', ['9WM5521HT07']), E('p4', '2026-03-14', ['9WM5521HT07']),
    E('p5', '2026-04-20', []),
  ];
  assert.deepEqual(ids(discoverContracts(es)), []);
});

test('a copyright year range and a payment card are not contracts', () => {
  const es = [
    E('c1', '2025-02-01', ['1999-2025', 'Visa-4242']), E('c2', '2025-06-01', ['1999-2025', 'Mastercard-8181']),
    E('c3', '2026-02-01', ['1999-2026', 'Visa-4242']), E('c4', '2026-06-01', ['1999-2026', 'Mastercard-8181']),
    E('c5', '2026-07-01', []),
  ];
  assert.deepEqual(ids(discoverContracts(es)), []);
});

test('a tax id (the issuer\'s or the customer\'s) is a party, not a contract; the line number is', () => {
  const es = [
    E('t1', '2026-01-05', ['B-12345674', '611222333']), E('t2', '2026-02-05', ['B-12345674', '611222333']),
    E('t3', '2026-01-05', ['B-12345674', '622333444', '12345678Z']), E('t4', '2026-02-05', ['B-12345674', '622333444', '12345678Z']),
    E('t5', '2026-03-01', ['12345678Z']),
  ];
  assert.deepEqual(ids(discoverContracts(es)), ['611222333', '622333444']);
});

test('a real contract billed monthly is still found', () => {
  const es = [1, 2, 3].flatMap((m) => [E(`x${m}`, `2026-0${m}-01`, ['SUPPLY0042']), E(`y${m}`, `2026-0${m}-01`, ['SUPPLY0099'])]);
  assert.deepEqual(ids(discoverContracts(es)), ['SUPPLY0042', 'SUPPLY0099']);
});

import { derivedSource } from '../src/lib/derived.js';
import { updateContracts } from '../src/lib/mailbox.js';

test('updateContracts drops stale per-charge contracts an earlier build saved, but keeps what the user named', async () => {
  const mk = (id, d, toks, extra = {}) => ({ id, from: 'billing@saas.example', subject: 'Receipt', date: d, tokens: toks, pairs: [], ...extra });
  const idx = {};
  for (let m = 1; m <= 3; m++) {
    idx[`i${m}`] = mk(`i${m}`, `2026-0${m}-03`, [`ZXCVBN42-000${m}`], { contract: `ZXCVBN42-000${m}` });
    idx[`r${m}`] = mk(`r${m}`, `2026-0${m}-03`, [`ZXCVBN42-000${m}`], { contract: `ZXCVBN42-000${m}` });
  }
  idx.u = mk('u', '2026-04-03', ['ZXCVBN42-0004'], { contract: 'KEEPME01', contractBy: 'user' });
  const store = { g: idx }; const saved = {};
  const saas = derivedSource({ id: 'mail-saas', name: 'S', service: 'saas.example', rule: { senders: ['saas.example'] } });
  const stale = [1, 2, 3].map((m) => ({ id: `ZXCVBN42-000${m}`, label: `ZXCVBN42-000${m}`, aliases: [`ZXCVBN42-000${m}`] }));
  const cfg = { collections: [{ id: 'g' }], datasources: [{ id: 'mail-saas', adapter: 'mail-saas', enabled: true, contracts: [
    ...stale, { id: 'NAMED001', label: 'Mi cuenta', aliases: ['NAMED001'] }, { id: 'KEEPME01', label: 'KEEPME01', aliases: ['KEEPME01'] }] }] };
  await updateContracts({ cfg, adapters: { 'mail-saas': saas }, getIdx: async (id) => store[id], saveIdx: async (id, x) => { store[id] = x; }, saveDs: async (id, patch) => { saved[id] = patch; } });
  const kept = saved['mail-saas'].contracts.map((c) => c.id).sort();
  assert.deepEqual(kept, ['KEEPME01', 'NAMED001', 'ZXCVBN42'], 'per-charge ones gone; renamed and user-filled kept; the account found');
  for (const k of ['i1', 'r1', 'i3']) assert.equal(store.g[k].contract, 'ZXCVBN42', k);
  assert.equal(store.g.u.contract, 'KEEPME01', 'the user\'s own filing stays');
});

test('contracts the user gave the same name are one contract, and stay one after a rename and a new search', async () => {
  const mk = (id, d, tok, contract, by) => ({ id, from: 'billing@saas.example', subject: 'Receipt', date: d, tokens: [tok], pairs: [], contract, ...(by ? { contractBy: by } : {}) });
  const idx = {};
  for (let m = 1; m <= 3; m++) {
    idx[`a${m}`] = mk(`a${m}`, `2026-0${m}-03`, `ZXCVBN42-000${m}`, `3141-000${m}`, m === 2 ? 'user' : null);
    idx[`b${m}`] = mk(`b${m}`, `2026-0${m}-09`, `POIUYT88-000${m}`, `2718-000${m}`);
  }
  const store = { g: idx };
  const saas = derivedSource({ id: 'mail-saas', name: 'S', service: 'saas.example', rule: { senders: ['saas.example'] } });
  const c = (id, label, tok) => ({ id, label, aliases: [id, tok] });
  const cfg = { collections: [{ id: 'g' }], datasources: [{ id: 'mail-saas', adapter: 'mail-saas', enabled: true, groups: ['3141-0001', '2718-0001'], contracts: [
    ...[1, 2, 3].map((m) => c(`3141-000${m}`, 'ZXCVBN42', `ZXCVBN42-000${m}`)), ...[1, 2, 3].map((m) => c(`2718-000${m}`, 'POIUYT88', `POIUYT88-000${m}`))] }] };
  const ds = cfg.datasources[0];
  const run = () => updateContracts({ cfg, adapters: { 'mail-saas': saas }, getIdx: async (id) => store[id], saveIdx: async (id, x) => { store[id] = x; }, saveDs: async (id, patch) => { Object.assign(ds, patch); } });
  await run();
  assert.deepEqual(ds.contracts.map((x) => [x.id, x.label]), [['3141-0001', 'ZXCVBN42'], ['2718-0001', 'POIUYT88']], 'the first one of each name survives, so it is still in the account selection');
  for (const k of ['a1', 'a2', 'a3']) assert.equal(store.g[k].contract, '3141-0001', k);
  assert.equal(store.g.a2.contractBy, 'user', 'what the user filed is still theirs');
  assert.equal(store.g.b3.contract, '2718-0001');
  // Renamed: the next search must not bring the account back as a second contract.
  ds.contracts = ds.contracts.map((x) => (x.id === '3141-0001' ? { ...x, label: 'Personal' } : x));
  store.g.a4 = mk('a4', '2026-04-03', 'ZXCVBN42-0004');
  await run();
  assert.deepEqual(ds.contracts.map((x) => x.label), ['Personal', 'POIUYT88']);
  assert.equal(store.g.a4.contract, '3141-0001', 'the next invoice files itself');
});
