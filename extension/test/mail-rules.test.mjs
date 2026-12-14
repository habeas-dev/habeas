// Detection proposes, the user confirms (EMAIL-SOURCE.md §7), and contracts are found by comparing repetitions
// (§8.2) — no AI, any language. Every value below is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreEntry, induceTemplates, proposals, ruleFromChoice, driftTemplates } from '../src/lib/mailrules.js';
import { discoverContracts, assignEntry } from '../src/lib/contracts.js';
import { ruleMatches } from '../src/lib/collection.js';
import { isSafeTemplate } from '../src/lib/saferegex.js';

const E = (id, o) => ({ id, from: 'billing@energy.example', fromName: 'Example Energy', subject: 's', date: '2026-01-01', tokens: [], pairs: [], ...o });

test('scoreEntry: strong signals alone propose; weak ones must add up', () => {
  assert.ok(scoreEntry(E('a', { extraction: 'xml', amount: 1 })) >= 2, 'an e-invoice is a candidate by itself');
  assert.ok(scoreEntry(E('b', { extraction: 'structured', amount: 1 })) >= 2);
  assert.ok(scoreEntry(E('c', { attachment: { name: 'x.pdf' }, amount: 3, extraction: 'text', subject: 'Your invoice' })) >= 2);
  assert.ok(scoreEntry(E('d', { from: 'news@shop.example', subject: 'Big sale' })) < 2, 'a newsletter is not');
});

test('induceTemplates: variable parts become holes, wording variants stay apart, regexes are safe', () => {
  const subjects = [
    'Ya tienes disponible tu factura de electricidad de Curenergía', 'Ya tienes disponible tu factura de gas de Curenergía',
    'Ya tienes disponible tu factura de gas de Curenergia', 'Aviso de disponibilidad de Factura 2026/0012',
    'Aviso de disponibilidad de Factura 2026/0013', 'Ya puedes darnos la lectura de tu contador de gas',
  ];
  const ts = induceTemplates(subjects);
  const byRe = Object.fromEntries(ts.map((t) => [t.re, t]));
  const fact = ts.find((t) => /factura de \.\+ de curenergia/.test(t.re));
  assert.ok(fact, JSON.stringify(ts.map((t) => t.readable)));
  assert.equal(fact.count, 3, 'electricity and gas (and the accentless spelling) share one template');
  assert.equal(fact.readable, 'ya tienes disponible tu factura de * de curenergia');
  const aviso = ts.find((t) => t.readable.startsWith('aviso de disponibilidad'));
  assert.equal(aviso.count, 2);
  assert.equal(aviso.readable, 'aviso de disponibilidad de factura *');
  assert.ok(ts.some((t) => t.readable.startsWith('ya puedes darnos la lectura')), 'the meter reminder is its own template');
  for (const t of ts) assert.ok(isSafeTemplate(t.re), t.re);
  assert.ok(Object.keys(byRe).length === ts.length, 'no duplicate templates');
});

test('proposals: candidates grouped per provider across its sender domains, already-ruled senders left out', () => {
  const idx = {};
  const add = (id, o) => { idx[id] = E(id, o); };
  for (let i = 1; i <= 4; i++) add('inv' + i, { from: i % 2 ? 'billing@energy.example' : 'facturas@my-energy.example', subject: `Your invoice ${i} is ready`, attachment: { name: 'i.pdf' }, amount: 10 + i, extraction: 'text' });
  add('meter', { subject: 'Please send your meter reading' });
  add('news', { from: 'news@shop.example', fromName: 'Shop', subject: 'Big sale' });
  add('ruled', { from: 'billing@phone.example', fromName: 'Phone Co', subject: 'Invoice 1', attachment: { name: 'p.pdf' }, amount: 5, extraction: 'text' });
  const ps = proposals(idx, { rules: [{ senders: ['phone.example'] }] });
  assert.equal(ps.length, 1, 'only Example Energy is proposed');
  const p = ps[0];
  assert.equal(p.name, 'Example Energy');
  assert.deepEqual(p.senders.sort(), ['energy.example', 'my-energy.example']);
  assert.equal(p.candidates, 4);
  const inv = p.templates.find((t) => t.readable === 'your invoice * is ready');
  assert.equal(inv.suggested, true, 'a template made of candidates is pre-ticked');
  const meter = p.templates.find((t) => t.readable.startsWith('please send your meter'));
  assert.equal(meter.suggested, false, 'the reminder is offered but not ticked');
});

test('ruleFromChoice: the rule is the sender set plus the accepted templates; rejected ones are remembered', () => {
  const rule = ruleFromChoice({ senders: ['energy.example'] }, { accepted: ['^your invoice .+ is ready$'], rejected: ['^please send your meter reading$'] });
  assert.ok(ruleMatches(rule, { from: 'billing@energy.example', subject: 'Your invoice 7 is ready' }));
  assert.ok(!ruleMatches(rule, { from: 'billing@energy.example', subject: 'Please send your meter reading' }));
  assert.ok(!ruleMatches(rule, { from: 'billing@other.example', subject: 'Your invoice 7 is ready' }));
});

test('driftTemplates: a ruled sender\'s new invoice-like subject is proposed, never dropped silently', () => {
  const rule = { senders: ['energy.example'], subjects: ['^your invoice .+ is ready$'], rejected: ['^please send your meter reading$'] };
  const idx = {
    a: E('a', { subject: 'Your invoice 1 is ready', attachment: { name: 'x.pdf' }, amount: 1, extraction: 'text' }),
    b: E('b', { subject: 'Invoice available: March', attachment: { name: 'x.pdf' }, amount: 2, extraction: 'text' }),
    c: E('c', { subject: 'Invoice available: April', attachment: { name: 'x.pdf' }, amount: 3, extraction: 'text' }),
    d: E('d', { subject: 'Please send your meter reading' }),
  };
  const drift = driftTemplates(idx, rule);
  assert.deepEqual(drift.map((t) => t.readable), ['invoice available: *']);
});

// Contract discovery: the real-world shape (two homes; home A has power AND gas; one contract number changed).
const inv = (id, date, tokens, pairs = []) => E(id, { date, tokens, pairs });
test('discoverContracts: keys are what repeats within a group and differs between groups', () => {
  const es = [
    inv('g1', '2026-01-05', ['CUST9001', 'GASA0001', '28001X'], [{ label: 'Contract number', value: 'GASA0001' }]),
    inv('g2', '2026-02-05', ['CUST9001', 'GASA0001', '28001X', 'INV00001'], [{ label: 'Contract number', value: 'GASA0001' }]),
    inv('p1', '2026-01-07', ['CUST9001', 'POWA0001', '28001X'], [{ label: 'Contract number', value: 'POWA0001' }]),
    inv('p2', '2026-02-07', ['CUST9001', 'POWA0001', '28001X', 'INV00002'], [{ label: 'Contract number', value: 'POWA0001' }]),
    inv('b1', '2026-01-09', ['CUST9001', 'GASB0001', '28999Y'], [{ label: 'Contract number', value: 'GASB0001' }]),
    inv('b2', '2026-02-09', ['CUST9001', 'GASB0001', '28999Y'], [{ label: 'Contract number', value: 'GASB0001' }]),
    inv('x', '2026-02-10', ['CUST9001']),
  ];
  const r = discoverContracts(es);
  assert.deepEqual(r.contracts.map((c) => c.id).sort(), ['GASA0001', 'GASB0001', 'POWA0001'], 'home A\'s shared address does not merge power and gas');
  assert.deepEqual(r.customer, ['CUST9001'], 'present in every invoice → the customer, not a contract');
  assert.equal(r.assign.g2, 'GASA0001');
  assert.equal(r.assign.b1, 'GASB0001');
  assert.deepEqual(r.ambiguous, ['x'], 'no key → to assign, never guessed');
  assert.equal(r.contracts.find((c) => c.id === 'POWA0001').label, 'Contract number POWA0001', 'the label is shown verbatim');
});

test('discoverContracts: a changed contract number over the same supply point continues, not splits', () => {
  const es = [
    inv('o1', '2025-01-01', ['SUPPLY777', 'OLDC0001'], [{ label: 'Contract', value: 'OLDC0001' }]),
    inv('o2', '2025-02-01', ['SUPPLY777', 'OLDC0001'], [{ label: 'Contract', value: 'OLDC0001' }]),
    inv('n1', '2025-03-01', ['SUPPLY777', 'NEWC0001'], [{ label: 'Contract', value: 'NEWC0001' }]),
    inv('n2', '2025-04-01', ['SUPPLY777', 'NEWC0001'], [{ label: 'Contract', value: 'NEWC0001' }]),
    inv('z1', '2025-01-15', ['OTHER555'], []), inv('z2', '2025-02-15', ['OTHER555'], []),
  ];
  const r = discoverContracts(es);
  const ids = r.contracts.map((c) => c.id).sort();
  assert.deepEqual(ids, ['OTHER555', 'SUPPLY777'], 'one contract for the supply point across both numbers');
  assert.deepEqual(r.contracts.find((c) => c.id === 'SUPPLY777').lineage, ['OLDC0001', 'NEWC0001']);
});

test('discoverContracts: one invoice is not enough to tell contracts apart; one contract only is fine', () => {
  assert.deepEqual(discoverContracts([inv('a', '2026-01-01', ['K1234567'])]).contracts, []);
  const one = discoverContracts([inv('a', '2026-01-01', ['K1234567', 'I1111111'], [{ label: 'Contract', value: 'K1234567' }]), inv('b', '2026-02-01', ['K1234567', 'I2222222'], [{ label: 'Contract', value: 'K1234567' }])]);
  assert.deepEqual(one.contracts.map((c) => c.id), ['K1234567']);
  assert.deepEqual(one.ambiguous, []);
});

test('assignEntry: a manual assignment sticks and teaches the distinguishing token', () => {
  const contracts = [{ id: 'A', label: 'A', aliases: ['A'] }, { id: 'B', label: 'B', aliases: ['B'] }];
  const idx = { x: inv('x', '2026-01-01', ['ZZ998877']), a1: { ...inv('a1', '2026-01-01', ['A']), contract: 'A' } };
  const r = assignEntry(idx, contracts, 'x', 'B');
  assert.equal(r.index.x.contract, 'B');
  assert.equal(r.index.x.contractBy, 'user');
  assert.ok(r.contracts.find((c) => c.id === 'B').aliases.includes('ZZ998877'));
});

test('proposals: one provider across display names of one domain, and across domains of one name; generic names never join', () => {
  const idx = {};
  const add = (id, from, fromName) => { idx[id] = E(id, { from, fromName, subject: 'Invoice ' + id, attachment: { name: 'x.pdf' }, amount: 1, extraction: 'text' }); };
  add('p1', 'no-reply@power.example', 'Power Co - no-reply');
  add('p2', 'facturas@mail.power.example', 'Power Co - billing');
  add('c1', 'billing@clients-energy.example', 'Energía Uno');
  add('c2', 'billing@energy-uno.example', 'Energia Uno');
  add('g1', 'billing@cloud-a.example', 'Billing Team');
  add('g2', 'billing@cloud-b.example', 'Billing Team');
  const ps = proposals(idx);
  const by = (d) => ps.find((p) => p.senders.includes(d));
  assert.equal(by('power.example'), by('mail.power.example'), 'subdomains and display-name variants of one domain are one provider');
  assert.equal(by('clients-energy.example'), by('energy-uno.example'), 'one display name across domains is one provider');
  assert.notEqual(by('cloud-a.example'), by('cloud-b.example'), 'a generic name like "Billing Team" never merges two companies');
  assert.equal(ps.length, 4);
});
