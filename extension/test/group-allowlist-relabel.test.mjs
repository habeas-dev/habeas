// A saved account selection (ds.groups = ids, ds.groupLabels = labels) must survive the site RE-ISSUING its
// account ids. WiZink's new site names each card by a fresh opaque id, so the saved ids match nothing: listing
// then silently returned NOTHING for every card. When no saved id matches a live account, the saved LABELS
// ("WiZink Classic 1051", the same text the archive filters by) decide instead — keeping a card the user had
// left out still out. Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listInventory } from '../src/runtime/inventory.js';

const ADP = {
  id: 'demo-bank', service: 'demo', schema: 'transaction@1',
  api: {
    host: 'https://api.example.com',
    groups: { path: '/me/cards', itemsPath: 'cards', fields: { id: 'id', name: 'cardName', mask: 'number' } },
    list: { path: '/me/cards/{group.id}/movements', itemsPath: 'items', paging: 'none' },
  },
  fields: { internalId: 'id', date: 'date', amount: 'amount', description: 'name' },
};
const CARDS = { cards: [{ id: 'new-aaa', cardName: 'Demo Gold', number: '**** **** **** 1111' }, { id: 'new-bbb', cardName: 'Demo Classic', number: '**** **** **** 2222' }] };
const net = async (url) => {
  const body = url.endsWith('/me/cards') ? CARDS
    : { items: [{ id: url.includes('new-aaa') ? 'm-gold' : 'm-classic', date: '2026-03-01', amount: 1, name: 'X' }] };
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
};
const ids = async (opts) => (await listInventory(ADP, { merged: {}, byPath: {} }, net, opts)).map((d) => d.internalId).sort();

test('saved ids that still exist keep filtering by id', async () => {
  assert.deepEqual(await ids({ groups: ['new-bbb'], groupLabels: ['Demo Gold 1111'] }), ['m-classic']);
});

test('saved ids that no longer exist fall back to the saved labels', async () => {
  assert.deepEqual(await ids({ groups: ['old-1'], groupLabels: ['Demo Classic 2222'] }), ['m-classic']);
  assert.deepEqual(await ids({ groups: ['old-1', 'old-2'], groupLabels: ['Demo Classic 2222', 'Demo Gold 1111'] }), ['m-classic', 'm-gold']);
});

test('no labels saved and no id matches → nothing listed, as before (never widen a selection blindly)', async () => {
  assert.deepEqual(await ids({ groups: ['old-1'] }), []);
});
