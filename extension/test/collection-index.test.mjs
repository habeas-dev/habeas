// The collection index core (EMAIL-SOURCE.md §4–§6): message identity, entries per (message, attachment),
// merging scans without ever losing an entry, and the "derived source" view over the index.
// All data below is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMessageId, computedMessageId, foldText } from '../src/lib/mailid.js';
import { entriesFromMessages, mergeIndex, collectionNet, messageLink } from '../src/lib/collection.js';

test('Message-ID: normalized with angle brackets, junk refused', () => {
  assert.equal(normalizeMessageId(' <Abc.123@mx.Example.net> '), '<Abc.123@mx.Example.net>');
  assert.equal(normalizeMessageId('abc.123@mx.example.net'), '<abc.123@mx.example.net>', 'brackets added');
  assert.equal(normalizeMessageId(''), null);
  assert.equal(normalizeMessageId('no-at-sign'), null);
  assert.equal(normalizeMessageId(null), null);
});

test('foldText: case, accents and spacing folded', () => {
  assert.equal(foldText('  Factura   ELÉCTRICA de Énergie  '), 'factura electrica de energie');
});

test('computed id: stable for the same message, different when an attachment differs', () => {
  const m = { from: 'Billing@Shop.example', date: '2026-03-01T10:00:00Z', subject: 'Your  invoice', to: 'me@example.com', attachments: [{ name: 'a.pdf', size: 10 }] };
  const a = computedMessageId(m);
  assert.match(a, /^computed:[0-9a-z]+$/);
  assert.equal(computedMessageId({ ...m, from: 'billing@shop.example', subject: 'your invoice' }), a, 'case/space-insensitive');
  assert.notEqual(computedMessageId({ ...m, attachments: [{ name: 'b.pdf', size: 10 }] }), a);
  assert.notEqual(computedMessageId({ ...m, date: '2026-03-01T10:00:01Z' }), a);
});

const mailbox = { provider: 'gmail', account: 'me@example.com' };
const msg = (n, extra = {}) => ({
  messageId: `<m${n}@mx.example>`, from: 'billing@energy.example', fromName: 'Example Energy',
  subject: `Your invoice ${n} is ready`, date: Date.UTC(2026, 0, n), text: `Contract number: C-${n % 2} Amount 12,3${n} €`,
  attachments: [{ name: `inv${n}.pdf`, size: 1000 + n, mime: 'application/pdf', part: '0.1' }],
  ...extra,
});

test('entries: one per PDF attachment, one for a message without any, ids from the Message-ID', () => {
  const two = msg(1, { attachments: [{ name: 'a.pdf', size: 1, mime: 'application/pdf', part: '0.1' }, { name: 'logo.png', size: 2, mime: 'image/png', part: '0.2' }, { name: 'b.pdf', size: 3, mime: 'application/pdf', part: '0.3' }] });
  const none = msg(2, { attachments: [] });
  const noId = msg(3, { messageId: '' });
  const es = entriesFromMessages([two, none, noId], mailbox);
  const ids = es.map((e) => e.id);
  assert.deepEqual(ids.slice(0, 2), ['<m1@mx.example>#1', '<m1@mx.example>#2'], 'PDFs only, numbered by their order among PDFs');
  assert.equal(es[0].attachment.name, 'a.pdf');
  assert.equal(es[1].attachment.part, '0.3');
  assert.equal(ids[2], '<m2@mx.example>#0', 'no attachment → one entry, position 0');
  assert.equal(es[2].attachment, null);
  assert.match(ids[3], /^computed:[0-9a-z]+#1$/);
  assert.equal(es[3].messageIdKind, 'computed');
  assert.equal(es[0].messageIdKind, 'header');
  assert.deepEqual(es[0].mailbox, mailbox);
  assert.equal(es[0].date, '2026-01-01', 'date as a UTC day');
  assert.equal('text' in es[0], false, 'the body text is never stored');
});

test('mergeIndex: adds, updates, never deletes; marks gone only inside a complete scan window', () => {
  const first = entriesFromMessages([msg(1), msg(2), msg(20)], mailbox);
  let r = mergeIndex({}, first, { from: '2026-01-01', to: '2026-02-01', complete: true });
  assert.equal(r.added, 3);
  const idx = r.index;
  idx['<m2@mx.example>#1'].contract = 'user-assigned';
  // a later scan of January sees only message 1; message 20 is outside that window
  r = mergeIndex(idx, entriesFromMessages([msg(1)], mailbox), { from: '2026-01-01', to: '2026-01-15', complete: true });
  assert.equal(Object.keys(r.index).length, 3, 'nothing is ever removed');
  assert.equal(r.index['<m2@mx.example>#1'].gone, true, 'unseen inside a complete scanned window → gone');
  assert.equal(r.index['<m2@mx.example>#1'].contract, 'user-assigned', 'user decisions survive');
  assert.equal(r.index['<m20@mx.example>#1'].gone, undefined, 'outside the window: untouched');
  // an incomplete scan never marks anything gone, and a re-seen entry comes back
  r = mergeIndex(r.index, entriesFromMessages([msg(2)], mailbox), { from: '2026-01-01', to: '2026-01-15', complete: false });
  assert.equal(r.index['<m2@mx.example>#1'].gone, undefined, 'seen again → no longer gone');
  assert.equal(r.index['<m1@mx.example>#1'].gone, undefined);
});

test('collectionNet: a derived source lists the index through the ordinary engine (rule + contract filters)', async () => {
  const idx = mergeIndex({}, entriesFromMessages([msg(1), msg(2), msg(3, { from: 'news@energy.example', subject: 'Newsletter' })], mailbox), {}).index;
  idx['<m1@mx.example>#1'].contract = 'C-1';
  idx['<m2@mx.example>#1'].contract = 'C-0';
  const rule = { senders: ['billing@energy.example'], subjects: ['^your invoice .+ is ready$'] };
  const contracts = [{ id: 'C-0', label: 'Gas · Home B' }, { id: 'C-1', label: 'Power · Home A' }];
  const net = collectionNet(idx, rule, contracts);
  const all = await (await net('collection:/entries')).json();
  assert.deepEqual(all.entries.map((e) => e.id).sort(), ['<m1@mx.example>#1', '<m2@mx.example>#1'], 'the newsletter does not match the rule');
  const one = await (await net('collection:/entries?contract=C-1')).json();
  assert.deepEqual(one.entries.map((e) => e.id), ['<m1@mx.example>#1']);
  const cs = await (await net('collection:/contracts')).json();
  assert.deepEqual(cs.contracts.map((c) => c.id), ['C-0', 'C-1']);
});

test('messageLink: the webmail link is built from the Message-ID, never an internal id', () => {
  const def = { open: { message: 'https://mail.example/?authuser={account}#search/rfc822msgid%3A{messageId}' } };
  assert.equal(messageLink(def, { messageId: '<a+b@mx.example>', mailbox: { account: 'me@example.com' } }),
    'https://mail.example/?authuser=me%40example.com#search/rfc822msgid%3A%3Ca%2Bb%40mx.example%3E');
  assert.equal(messageLink(def, { messageId: 'computed:abc', messageIdKind: 'computed', mailbox: { account: 'x' } }), null, 'a computed id has no link');
});

// The seam: a derived source is an ordinary, valid source definition, listed by the ordinary engine.
import { derivedSource } from '../src/lib/derived.js';
import { listInventory, listGroups } from '../src/runtime/inventory.js';
import { validateAdapter } from '../src/adapters/validate.js';
import { originsFor } from '../src/lib/capture.js';

const energyIndex = () => {
  const idx = mergeIndex({}, entriesFromMessages([msg(1), msg(2), msg(3), msg(4, { from: 'news@energy.example', subject: 'Newsletter' })], mailbox, {
    extract: (m) => ({ amount: 10 + Number(m.messageId.match(/\d+/)[0]), currency: 'EUR' }),
  }), {}).index;
  for (const [id, e] of Object.entries(idx)) e.contract = /m[13]@/.test(id) ? 'C-1' : 'C-0';
  return idx;
};
const def = () => derivedSource({
  id: 'mail-example-energy', name: 'Example Energy', service: 'energy.example', groupNoun: 'contract',
  rule: { senders: ['energy.example'], subjects: ['^your invoice .+ is ready$'] }, grouped: true,
});

test('derived source: a valid source definition that needs no host, no capture and no permission', () => {
  const a = def();
  const v = validateAdapter(a);
  assert.ok(v.ok, v.errors.join('; '));
  assert.equal(a.via, 'collection');
  assert.deepEqual(originsFor(a), [], 'never asks for a host permission');
  const bad = validateAdapter({ ...a, rule: { senders: [] } });
  assert.equal(bad.ok, false, 'a derived source without senders is refused');
});

test('derived source: listed by the ordinary engine from the index, contracts as groups', async () => {
  const contracts = [{ id: 'C-0', label: 'Gas · Home B' }, { id: 'C-1', label: 'Power · Home A' }];
  const a = def();
  const net = collectionNet(energyIndex(), a.rule, contracts);
  const groups = await listGroups(a, {}, net);
  assert.deepEqual(groups.map((g) => [g.id, g.name]), [['C-0', 'Gas · Home B'], ['C-1', 'Power · Home A']]);
  const docs = await listInventory(a, {}, net, {});
  assert.equal(docs.length, 3, 'the newsletter is not an invoice of this source');
  const d1 = docs.find((d) => d.internalId === '<m1@mx.example>#1');
  assert.equal(d1.record._schema, 'invoice@2');
  assert.equal(d1.record.total, 11);
  assert.equal(d1.record.currency, 'EUR');
  assert.equal(d1.record.issuer.name, 'Example Energy');
  assert.equal(d1.record.account.id, 'C-1');
  assert.equal(d1.record.extra.messageId, '<m1@mx.example>', 'the message identity travels with the record');
  assert.equal(d1.record.extra.attachment.name, 'inv1.pdf');
});

// A mailbox removed (or lost) leaves its index behind in storage.local, where it counts against the quota: the
// next search of a new mailbox then could not be saved at all.
import { orphanIndexKeys } from '../src/lib/collection.js';
test('orphanIndexKeys: the indexes of mailboxes that no longer exist', () => {
  const keys = ['habeas:collection:gmail-old', 'habeas:collection:gmail-new', 'habeas:config', 'habeas:collection-progress', 'habeas:mail-progress'];
  assert.deepEqual(orphanIndexKeys(keys, [{ id: 'gmail-new' }]), ['habeas:collection:gmail-old']);
  assert.deepEqual(orphanIndexKeys(keys, []), ['habeas:collection:gmail-old', 'habeas:collection:gmail-new']);
});
