// The charge is in the account's currency; the purchase may be in another. Comparing bare numbers paired 47.85 $ with
// a 47.85 € charge and missed the 49.90 $ behind a 46 € one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRates, matchAmount } from '../src/lib/fxmatch.js';
import { sanitizeQuery } from '../src/lib/exthooks.js';

const rates = { base: 'EUR', days: { '2026-08-14': { USD: 0.9235, GBP: 1.16 }, '2026-08-20': { USD: 0.92 } } };
const q = (o = {}) => ({ amount: -46, currency: 'EUR', rates, ...o });
const e = (amount, currency, date = '2026-08-14', o = {}) => ({ amount, currency, date, ...o });
const kind = (r, query) => { const m = matchAmount(r, query); return m && m.kind; };

test('the shared example: 49.90 USD is the 46 EUR charge; 47.85 USD is compared as the 44.19 EUR it is worth', () => {
  const m = matchAmount(e(49.9, 'USD'), q());
  assert.equal(m.kind, 'converted'); assert.equal(m.currency, 'EUR'); assert.ok(Math.abs(m.value - 46.08) < 0.01); assert.ok(Math.abs(m.off - 0.08) < 0.01);
  const same = matchAmount(e(47.85, 'USD'), q({ amount: -47.85 }));
  assert.equal(same.kind, 'converted', 'within 10 %, but never as an exact match'); assert.ok(Math.abs(same.off - 3.66) < 0.01);
  assert.equal(matchAmount(e(47.85, 'USD'), q({ amount: -47.85, foreignTolerance: 0.05 })), null);
});

test('the same currency keeps its two cents; another gets the wider margin, which can be changed', () => {
  assert.equal(kind(e(46.02, 'eur'), q()), 'exact'); assert.equal(kind(e(46.05, 'EUR'), q()), null);
  assert.equal(kind(e(4.5, 'USD'), q({ amount: 4.88 })), null, '4.50 $ is some 4.16 €');
  assert.equal(kind(e(4.5, 'USD'), q({ amount: 4.88, foreignTolerance: 0.2 })), 'converted');
  assert.equal(kind(e(5.3, 'USD'), q({ amount: 4.88 })), 'converted');
  assert.equal(kind(e(109.9, 'USD', '2026-08-20'), q({ amount: 92 })), 'converted', 'just inside 10 %'); assert.equal(kind(e(110.1, 'USD', '2026-08-20'), q({ amount: 92 })), null, 'just outside');
});

test('the rate is the entry\'s day, or the last one before it within a week — never a later or an invented one', () => {
  assert.ok(Math.abs(matchAmount(e(50, 'USD', '2026-08-16'), q()).value - 46.175) < 1e-9);
  for (const d of ['2026-08-13', '2026-08-28', '2026', '']) assert.equal(kind(e(50, 'USD', d), q()), 'norate', d);
  assert.equal(kind(e(50, 'USD', '2026-08-27'), q()), 'converted');
  assert.equal(kind(e(40, 'GBP', '2026-08-20'), q()), 'converted', 'each currency has its own last day');
  assert.equal(kind(e(9999, 'JPY'), q()), 'norate'); assert.equal(kind(e(50, 'USD'), q({ rates: undefined })), 'norate');
});

test('an entry without a currency is not taken for euros', () => {
  assert.equal(kind(e(46, undefined), q()), 'nocurrency'); assert.equal(kind(e(50, undefined), q()), null);
});

test('the amount may be searched in the other currency too', () => {
  assert.equal(kind(e(46, 'EUR'), q({ amount: 49.9, currency: 'USD' })), 'converted');
  assert.equal(kind(e(43, 'GBP'), q({ amount: 54, currency: 'USD' })), 'converted', 'through the base');
});

test('entries can be narrowed to one currency, with or without an amount', () => {
  assert.equal(kind(e(46, 'EUR'), q({ entryCurrency: 'USD' })), null); assert.equal(kind(e(49.9, 'USD'), q({ entryCurrency: 'USD' })), 'converted');
  assert.equal(kind(e(1, 'USD'), { entryCurrency: 'USD' }), 'any'); assert.equal(kind(e(1, 'EUR'), { entryCurrency: 'USD' }), null);
  assert.equal(kind(e(1, 'EUR'), {}), 'any', 'with no amount nothing is discarded'); assert.equal(kind(e(46, 'USD'), { amount: 46 }), 'exact', 'a charge of unknown currency: the number, as before');
  assert.equal(kind({ total: 'n/a', currency: 'EUR' }, q()), null);
});

test('rates are kept only when sound and in the currency of the charge', () => {
  assert.deepEqual(sanitizeRates(rates, 'EUR'), rates);
  assert.equal(sanitizeRates(rates, 'USD'), undefined); assert.equal(sanitizeRates(rates, undefined), undefined); assert.equal(sanitizeRates('x', 'EUR'), undefined);
  assert.deepEqual(sanitizeRates({ base: 'eur', days: { '2026-08-14': { USD: 0.9, usd: 2, GBP: 0, CHF: -1, JPY: '1', AUD: Infinity, LONG: 1 }, yesterday: { USD: 1 }, '2026-08-15': 'x', '2026-08-16': {} } }, 'eur'), { base: 'EUR', days: { '2026-08-14': { USD: 0.9 } } });
  const code = (i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26), 65);
  const send = (days, curs, pad = '') => sanitizeRates({ base: 'EUR', pad, days: Object.fromEntries(Array.from({ length: days }, (_, i) => [new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), Object.fromEntries(Array.from({ length: curs }, (_, j) => [code(j), 1.2345]))])) }, 'EUR');
  assert.equal(Object.keys(send(130, 1).days).length, 130); assert.equal(Object.keys(send(1, 60).days['2026-01-01']).length, 60); assert.ok(send(81, 34), 'the largest real request');
  for (const over of [send(131, 1), send(1, 61), send(1, 1, 'x'.repeat(128 * 1024))]) assert.equal(over, undefined, 'over a limit: none of them, not some');
  assert.deepEqual(sanitizeQuery({ currency: 'EUR', rates }).rates, rates); assert.equal(sanitizeQuery({ currency: 'EUR' }).rates, undefined);
});

test('several sources may be asked for: text only, capped, no repeats; unknown ones are kept so the window can say so', () => {
  assert.deepEqual(sanitizeQuery({ sources: ['a', 'A', 7, '', ' b ', 'nope', null] }).sources, ['a', 'b', 'nope']);
  assert.equal(sanitizeQuery({ sources: [] }).sources, undefined); assert.equal(sanitizeQuery({ sources: 'a' }).sources, undefined); assert.equal(sanitizeQuery({ sources: [7] }).sources, undefined);
  assert.equal(sanitizeQuery({ sources: Array.from({ length: 500 }, (_, i) => 's' + i) }).sources.length, 100);
  assert.equal(sanitizeQuery({ sources: ['x'.repeat(500)] }).sources[0].length, 80);
});

test('what list-sources declares about `query` is what this version really takes', async () => {
  const { QUERY_FEATURES } = await import('../src/lib/exthooks.js');
  assert.deepEqual(QUERY_FEATURES, ['sources', 'rates', 'details']);
  const kept = sanitizeQuery({ currency: 'EUR', rates, sources: ['a'], details: true });
  for (const f of QUERY_FEATURES) assert.ok(kept[f], f);
});
