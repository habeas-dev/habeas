// The testbench can say which request of a source failed, without showing ids, query strings or page contents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failuresOf } from '../src/lib/testbench.js';

test('the recorded failures: which step, which status, where; never an id or a query', () => {
  const out = failuresOf({ entries: [
    { at: '2027-01-02T08:50:41.000Z', phase: 'document', kind: 'document', item: '2026-12-03', method: 'GET', url: 'https://www.shop.example/invoice/popover?orderId=111-2222222-3333333', status: 503, message: 'resolve 503 <html><head><title>x</title> order 111-2222222-3333333 a@b.example' },
    { at: '2027-01-02T08:50:42.000Z', phase: 'document', method: 'GET', url: 'https://www.shop.example/documents/download/aaaa1111-bbbb-2222-cccc-333344445555/invoice.pdf', message: 'Failed to fetch' },
  ] });
  assert.deepEqual(out[0], { at: '2027-01-02T08:50:42', phase: 'document', method: 'GET', where: 'www.shop.example/documents/download/[id]/invoice.pdf', status: null, error: 'Failed to fetch' }, 'newest first');
  assert.equal(out[1].where, 'www.shop.example/invoice/popover'); assert.equal(out[1].error, 'resolve 503');
  assert.ok(!/111-|@|<|\?/.test(JSON.stringify(out)));
  assert.deepEqual(failuresOf(null), []);
});
