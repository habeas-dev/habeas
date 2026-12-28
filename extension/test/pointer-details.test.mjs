// What an app gets with a purchase the user links, once the user has allowed it: a few plain facts, with bank details
// and email addresses covered. Invented data only; the long numbers are built here, none is a real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryDetails, maskText, sameEntry } from '../src/lib/pointerdetails.js';
import { sanitizeQuery, QUERY_FEATURES, needsDetailsConsent } from '../src/lib/exthooks.js';

const n = (s, k) => s.repeat(k);
const IBAN = 'ES' + '00' + n('1234', 5), CARD = [n('4', 4), n('0', 4), n('0', 4), '9876'], CCC = ['1111', '2222', '33', n('4', 6) + '5678'];

test('the agreed facts, and only those', () => {
  const r = { internalId: 'i1', date: '2026-05-04T10:00:00', amount: -9.99, currency: 'EUR', counterparty: 'Librería Ficticia', description: 'Dos  libros\nusados', number: 'P-77', type: 'PAYMENT', category: 'retail', account: 'cuenta', sourceUrl: 'https://x.example', items: [{ name: 'Libro de prueba' }], extra: { nif: 'X' }, store: { name: 'Otra', address: 'Calle Falsa' }, paymentMethod: 'Visa' };
  assert.deepEqual(entryDetails(r), { title: 'Dos libros usados', counterparty: 'Librería Ficticia', amount: -9.99, currency: 'EUR', date: '2026-05-04', number: 'P-77', type: 'PAYMENT' });
});

test('what the source does not state is left out, not made up', () => {
  assert.deepEqual(entryDetails({ internalId: 'i1', date: '2026', total: 5, store: { name: 'Tienda' }, items: [{ name: 'Taza secreta' }] }), { counterparty: 'Tienda', amount: 5 }, 'no currency by default, no article name as a title');
  assert.deepEqual(entryDetails({ internalId: 'A-1', number: 'A-1', amount: 'x' }), {}, 'the number Habeas already gives as the id is not repeated');
  assert.deepEqual(entryDetails(null), {});
  assert.deepEqual(entryDetails({ _schema: 'invoice@2', internalId: 'f', issuer: { name: 'Luz Inventada', nif: 'B0' }, number: 'F-9', total: 30, currency: 'EUR', date: '2026-01-02' }), { counterparty: 'Luz Inventada', amount: 30, currency: 'EUR', date: '2026-01-02', number: 'F-9' });
});

test('accounts, cards and email addresses are covered wherever they appear', () => {
  for (const secret of [IBAN, IBAN.replace(/(.{4})/g, '$1 ').trim(), IBAN.toLowerCase(), CARD.join(''), CARD.join(' '), CARD.join('-'), CCC.join(''), CCC.join(' '), CCC.join('-'), CARD[0] + n('*', 8) + CARD[3], n('X', 4) + ' ' + n('X', 4) + ' ' + n('X', 4) + ' ' + CARD[3], n('3', 4) + ' ' + n('1', 6) + ' ' + '00005', '1234' + 'B' + n('0', 7) + '9876' + 'C']) {
    const out = maskText(`Pago ${secret} hecho`);
    assert.ok(out.startsWith('Pago ••••') && out.endsWith(' hecho'), `${secret} → ${out}`);
    assert.ok(!/\d{5}/.test(out.replace(/\s/g, '')), out);
  }
  assert.equal(maskText('De ana.prueba+x@correo.example, gracias'), 'De ••••, gracias');
  const e = entryDetails({ internalId: 'i', description: 'Tarjeta ' + CARD.join(' '), counterparty: 'ana@correo.example', number: CARD.join(''), type: 'x' });
  assert.deepEqual(e, { title: 'Tarjeta •••• 9876', counterparty: '••••', type: 'x' }, 'a number that is a card is no number');
});

test('ordinary numbers stay readable', () => {
  for (const s of ['Pedido 405-1234567-7654321', 'Factura 2026/00123', '14/05/2026 10:30', 'Ref 12345678', '2 x 3,50 €', 'ES una prueba 12']) assert.equal(maskText(s), s);
});

test('plain text, bounded, covered before it is cut', () => {
  const long = entryDetails({ internalId: 'i', description: 'a'.repeat(245) + ' ' + CARD.join('') });
  assert.ok(long.title.length <= 255); assert.ok(!/\d{5}/.test(long.title));
  assert.equal(entryDetails({ internalId: 'i', description: 'uno\u202e\u0000dos' }).title, 'unodos');
});

test('a very long text is dealt with at once', () => {
  const t0 = Date.now(); for (const c of ['1', 'a1', '1 ', '*', 'a@']) entryDetails({ internalId: 'i', description: c.repeat(200000) });
  assert.ok(Date.now() - t0 < 1000, (Date.now() - t0) + ' ms');
});

test('only what the user was shown is sent', () => {
  const now = { title: 'Nuevo', amount: 5, currency: 'EUR' };
  assert.deepEqual(sameEntry(now, { title: 'Viejo', amount: 5 }), { amount: 5 });
  assert.deepEqual(sameEntry(now, undefined), {});
});

test('an app asks for it expressly, and can tell whether this version has it', () => {
  assert.equal(sanitizeQuery({ details: true }).details, true);
  for (const v of ['yes', 1, {}, false, undefined]) assert.equal(sanitizeQuery({ details: v }).details, undefined);
  assert.ok(QUERY_FEATURES.includes('details'));
});

test('an earlier permission does not cover it: asked once, and never again if refused', () => {
  const q = { details: true };
  assert.equal(needsDetailsConsent({ kind: 'query' }, q), true);
  assert.equal(needsDetailsConsent({ kind: 'query' }, {}), false, 'not asked for');
  assert.equal(needsDetailsConsent({ kind: 'query', details: true }, q), false);
  assert.equal(needsDetailsConsent({ kind: 'query', detailsAsked: true }, q), false);
});
