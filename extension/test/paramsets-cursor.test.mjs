// list.paramSets + a cursor: a list split into FIXED views (WiZink's movements come as periodType=CURRENT and
// periodType=PREVIOUS) where a view is itself paged by an opaque cursor (PREVIOUS returns `nextPageId`,
// echoed back as `pageId`). Each set must be followed to its last page, and the cursor of one set must never
// leak into the next. Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listInventory } from '../src/runtime/inventory.js';

const ADP = {
  id: 'demo-cards', service: 'demo', schema: 'transaction@1',
  api: {
    host: 'https://api.example.com',
    list: {
      path: '/me/movements', itemsPath: 'results[].transactions',
      paramSets: [{ periodType: 'CURRENT' }, { periodType: 'PREVIOUS' }],
      nextPath: 'nextPageId', cursorParam: 'pageId',
    },
  },
  fields: { internalId: 'transactionId', date: 'date', amount: 'amount', description: 'name' },
};
const tx = (id, date) => ({ transactionId: id, date, amount: 1, name: 'X ' + id });
const PAGES = {
  'CURRENT|': { results: [{ date: '2026-03-20', transactions: [tx('c1', '2026-03-20')] }] },
  'PREVIOUS|': { results: [{ date: '2026-03-01', transactions: [tx('p1', '2026-03-01'), tx('p2', '2026-02-28')] }], nextPageId: 'CUR-A' },
  'PREVIOUS|CUR-A': { results: [{ date: '2026-02-10', transactions: [tx('p3', '2026-02-10')] }], nextPageId: 'CUR-B' },
  'PREVIOUS|CUR-B': { results: [{ date: '2026-01-05', transactions: [tx('p4', '2026-01-05')] }] },
};
function mkNet(calls) {
  return async (url) => {
    const u = new URL(url);
    const key = u.searchParams.get('periodType') + '|' + (u.searchParams.get('pageId') || '');
    calls.push(key);
    const body = PAGES[key];
    return body ? { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } : { ok: false, status: 400, json: async () => ({}), text: async () => 'bad' };
  };
}

test('each param set is paged by its cursor to the end, and the union is returned', async () => {
  const calls = [];
  const docs = await listInventory(ADP, { merged: {}, byPath: {} }, mkNet(calls), {});
  assert.deepEqual(docs.map((d) => d.internalId).sort(), ['c1', 'p1', 'p2', 'p3', 'p4']);
  assert.deepEqual(calls, ['CURRENT|', 'PREVIOUS|', 'PREVIOUS|CUR-A', 'PREVIOUS|CUR-B']);
});

test('without nextPath, param sets stay one request each (unchanged behaviour)', async () => {
  const calls = [];
  const a = { ...ADP, api: { ...ADP.api, list: { ...ADP.api.list, nextPath: undefined, cursorParam: undefined } } };
  const docs = await listInventory(a, { merged: {}, byPath: {} }, mkNet(calls), {});
  assert.deepEqual(calls, ['CURRENT|', 'PREVIOUS|']);
  assert.deepEqual(docs.map((d) => d.internalId).sort(), ['c1', 'p1', 'p2']);
});
