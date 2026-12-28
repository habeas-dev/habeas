// "What was this charge?" over an entry that has no file: a PayPal movement, an old receipt. Habeas must show what
// it DOES hold, say honestly whether the document does not exist or just could not be read, and offer the useful
// entries before the bank movements that are usually the very charge being asked about.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasNoDocument, isOwnCharge, rankCandidates, cardModel, findEntry, sourceUrlOf } from '../src/lib/entrycard.js';

const src = (id) => JSON.parse(readFileSync(new URL(`../../sources-repo/sources/${id}.json`, import.meta.url), 'utf8'));

test('no document is claimed only when the source declares none for that stream', () => {
  assert.equal(hasNoDocument(src('paypal'), '', {}), true, 'its JSON detail is data, not a document');
  assert.equal(hasNoDocument(src('ing-es'), 'movimientos', {}), true);
  assert.equal(hasNoDocument(src('ing-es'), 'informe', {}), false);
  for (const id of ['carrefour-es', 'amazon', 'hover-com', 'stripe-fees']) assert.equal(hasNoDocument(src(id), '', {}), false, `${id}: it has them, this one may just be unreadable`);
  assert.equal(hasNoDocument(null, '', {}), false, 'unknown source → not known');
});

test('an invoice from the mail has no document only when the mail carried no attachment', () => {
  const derived = { id: 'mail-x', via: 'collection', api: {} };
  const extra = { mailbox: { provider: 'gmail' }, messageId: '<a@b.example>' };
  assert.equal(hasNoDocument(derived, '', { extra }), true);
  assert.equal(hasNoDocument(derived, '', { extra: { ...extra, attachment: { position: 1 } } }), false);
  assert.equal(hasNoDocument(derived, '', {}), false, 'no mail reference: not known');
});

test('bank and card movements are the charge itself; PayPal says who was paid, so it is not', () => {
  assert.equal(isOwnCharge(src('ing-es'), 'movimientos'), true);
  assert.equal(isOwnCharge(src('wizink-es'), 'movimientos'), true);
  assert.equal(isOwnCharge(src('paypal'), ''), false, 'declared in the source');
  assert.equal(isOwnCharge({ ...src('paypal'), explainsCharges: undefined }, ''), true, 'by that declaration, not by its name');
  for (const id of ['amazon', 'carrefour-es', 'stripe-fees', 'pepephone-es']) assert.equal(isOwnCharge(src(id), ''), false, id);
});

test('own charges go last, and BEFORE the list is cut', () => {
  const bank = Array.from({ length: 80 }, (_, i) => ({ id: 'b' + i, ownCharge: true }));
  const out = rankCandidates([...bank, { id: 'shop1' }, { id: 'shop2' }], 60);
  assert.equal(out.length, 60);
  assert.deepEqual(out.slice(0, 3).map((c) => c.id), ['shop1', 'shop2', 'b0'], 'order kept within each group');
});

test('the card carries the stored facts, from any schema, and nothing empty', () => {
  const m = cardModel({ internalId: 'X', date: '2026-03-04', amount: -12.5, currency: 'EUR', counterparty: 'Tienda Inventada', description: 'Pedido de prueba', type: 'PAYMENT', group: 'Cuenta 0042' });
  assert.deepEqual(m.fields, [
    ['merchant', 'Tienda Inventada'], ['date', '2026-03-04'], ['amount', -12.5], ['description', 'Pedido de prueba'], ['account', 'Cuenta 0042'], ['type', 'PAYMENT']]);
  assert.equal(m.currency, 'EUR');
  assert.deepEqual(m.items, []);
  const r = cardModel({ date: '2026-03-04', total: 0, store: { name: 'Súper Ficticio' }, number: 'T-1', items: [{ name: 'Pan', price: 1.2 }, { name: 'Leche', quantity: 2, total: 2.4 }, null, {}] });
  assert.deepEqual(r.fields, [['merchant', 'Súper Ficticio'], ['date', '2026-03-04'], ['amount', 0], ['number', 'T-1']]);
  assert.deepEqual(r.items, [{ name: 'Pan', price: 1.2 }, { name: 'Leche', quantity: 2, price: 2.4 }]);
  const inv = cardModel({ _schema: 'invoice@2', date: '2026-02-01', total: 9, currency: 'USD', issuer: { name: 'Emisor SL' }, account: { id: 'a1', label: 'Principal' }, number: 'F-7' });
  assert.deepEqual(inv.fields, [['merchant', 'Emisor SL'], ['date', '2026-02-01'], ['amount', 9], ['number', 'F-7'], ['account', 'Principal']]);
  assert.deepEqual(cardModel({}).fields, []);
});

test('only an http(s) address becomes a link', () => {
  assert.equal(sourceUrlOf({ sourceUrl: 'https://shop.example/o/1' }), 'https://shop.example/o/1');
  assert.equal(sourceUrlOf({ url: 'http://shop.example/o/1' }), 'http://shop.example/o/1');
  for (const u of ['javascript:alert(1)', 'data:text/html,x', 'chrome-extension://x/y', 'file:///etc/passwd', '/relative', '', 7]) assert.equal(cardModel({ sourceUrl: u }).url, null, String(u));
  assert.equal(cardModel({ sourceUrl: 'https://shop.example/o/1' }).url, 'https://shop.example/o/1');
});

test('findEntry reads the entry from the stream that holds it, and only a live one with a record', async () => {
  const db = { 'shop:': { items: { 1: { record: { date: 'a' } } } }, 'shop:orders': { items: { 2: { record: { date: 'b' } }, 3: { gone: true } } }, 'shopping:': { items: { 9: { record: {} } } }, 'broken:': null };
  const deps = { listSources: async () => Object.keys(db), getSource: async (k) => { if (!db[k]) throw new Error('offline'); return db[k]; } };
  assert.deepEqual(await findEntry(['shop'], '2', deps), { stream: 'orders', record: { date: 'b' } });
  assert.deepEqual(await findEntry(['shop'], 1, deps), { stream: '', record: { date: 'a' } });
  for (const id of ['3', '9', 'constructor']) assert.equal(await findEntry(['shop'], id, deps), null, id);
  assert.equal(await findEntry(['broken'], '1', deps), null);
});

test('findEntry reads only the month when this device knows the date, and never trusts the copy itself', async () => {
  const asked = [], item = (date, o = {}) => ({ items: { 1: { record: { date, v: 'fresh' }, ...o } } });
  const deps = (month, full) => ({ keys: ['a', 'a:b'], listSources: async () => { asked.push('list'); return []; }, getSource: async (k) => { asked.push('full ' + k); return full && k === 'a:b' ? full : null; },
    lastSeen: async (k) => (k === 'a:b' ? { items: { 1: { record: { date: '2026-05-04', v: 'old' } } } } : null), readRange: async (k, r) => { asked.push(`${k} ${r.from}`); if (month === 'down') throw new Error('x'); return month; } });
  assert.deepEqual(await findEntry(['a'], '1', deps(item('2026-05-04'))), { stream: 'b', record: { date: '2026-05-04', v: 'fresh' } });
  assert.deepEqual(asked, ['a:b 2026-05-04']);
  for (const month of [null, 'down']) assert.equal((await findEntry(['a'], '1', deps(month, item('2026-06-01')))).record.v, 'fresh', 'moved or unreadable: the whole source');
  assert.equal(await findEntry(['a'], '1', deps(item('2026-05-04', { gone: true }), null)), null, 'removed: the copy is not shown as if it were there');
});
