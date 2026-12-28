// An amount written with a typographic minus, or in the parentheses accountants use, was read as positive: money that
// went out was filed as money that came in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecord } from '../src/sinks/format.js';

const read = (amount) => { const r = buildRecord({ internalId: 'x', date: '2026-05-01', amount, schema: 'transaction@1' }, { id: 'demo', schema: 'transaction@1' }); return [r.amount, r.direction]; };

test('every way of writing a negative amount is negative', () => {
  for (const a of ['-$12.50', '\u2212$12.50', '\u201312,50 €', '$\u221212.50', 'USD \u221212.50', '($12.50)', '(12,50 €)', '$ (12.50)', '(12.50) USD']) assert.deepEqual(read(a), [-12.5, 'debit'], a);
  assert.deepEqual(read('\u22121.234,56 €'), [-1234.56, 'debit']);
});

test('and what was read well stays as it was', () => {
  for (const a of ['$12.50', '+$12.50', '12,50 €', 12.5, '12.50 (IVA incluido)', 'Total (12.50)']) assert.deepEqual(read(a), [12.5, 'credit'], String(a));
  assert.equal(read('10-12')[0], '10-12', 'what is no single amount is kept as it came');
});
