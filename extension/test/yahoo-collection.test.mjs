// The Yahoo Mail collection definition (EMAIL-SOURCE.md §3.4), run end to end through the ordinary engine
// against SYNTHETIC answers shaped like Yahoo's /ws/v3 API (shapes verified read-only on a real session on
// 2026-12-14; every value here is invented).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import yahoo from '../src/adapters/collections/yahoo.js';
import { indexCollection, resolveAccount } from '../src/lib/collection.js';
import { fetchFromMailbox } from '../src/lib/mailfetch.js';
import { validateCollectionDef } from '../src/lib/mailbox.js';
import { listInventory } from '../src/runtime/inventory.js';

const NOW = Date.now();
const DAY = 86400000;
const S = (ms) => String(Math.floor(ms / 1000));
const MSGS = [
  { id: 'Y1', mid: '<y1@mx.energy.example>', from: 'billing@energy.example', name: 'Example Energy', subject: 'Your invoice is ready', ts: NOW - 2 * DAY,
    html: '<p>Contract: 334455</p><p>Total: 27,40 €</p>', atts: [{ partId: '2', filename: 'inv.pdf', subtype: 'pdf', type: 'application', size: 999 }] },
  { id: 'Y2', mid: '<y2@mx.shop.example>', from: 'news@shop.example', name: 'Shop', subject: 'Big sale', ts: NOW - 3 * DAY, html: '<p>50% off</p>', atts: [] },
];
const listItem = (m) => ({
  id: m.id, headers: { subject: m.subject, from: [{ name: m.name, email: m.from }], to: [{ email: 'me@myyahoo.example' }], date: S(m.ts), messageIdRfc822: m.mid },
  attachments: m.atts.map((a) => ({ ...a, downloadUrl: `https://apis.mail.yahoo.com/ws/v3/mailboxes/@.id==MBX/messages/@.id==${m.id}/content/parts/@.id==${a.partId}/raw?appid=YMailNovation` })),
});

function fakeYahoo(calls) {
  const reply = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
  return Object.assign(async (url) => {
    calls.push(url);
    const u = new URL(url);
    if (u.pathname.includes('/content/simplebody/full')) {
      const id = /messages\/@\.id==([^/]+)/.exec(decodeURIComponent(u.pathname))[1];
      return reply({ result: { simpleBody: { html: MSGS.find((m) => m.id === id).html } } });
    }
    if (u.pathname.includes('/messages/@.select==q') || decodeURIComponent(u.pathname).includes('/messages/@.select==q')) {
      const q = u.searchParams.get('q');
      const r = /date:\[(\d+) TO (\d+)\]/.exec(q);
      const f = /from:"?([^"\s]+)"?/.exec(q);
      const items = MSGS.filter((m) => (!r || (m.ts / 1000 >= +r[1] && m.ts / 1000 < +r[2])) && (!f || m.from === f[1]));
      return reply({ result: { messages: items.map(listItem) } });
    }
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  }, { tabId: 4 });
}
const AUTH = { byPath: {}, merged: {}, ctx: { wssid: 'W*SS', mailbox: 'MBX' } };

test('the Yahoo definition is valid', () => {
  const v = validateCollectionDef(yahoo);
  assert.ok(v.ok, v.errors.join('; '));
});

test('resolveAccount: Yahoo shows the account in the tab title', async () => {
  assert.deepEqual(await resolveAccount(yahoo, { title: 'Bandeja de entrada (2 no leídos) - me@myyahoo.example - Yahoo Mail', url: 'https://mail.yahoo.com/n/folders/1' }, null, AUTH), { account: 'me@myyahoo.example', u: '0' });
});

test('windows paging can speak epoch seconds (Yahoo dates its search that way)', async () => {
  const seen = [];
  const net = async (url) => { seen.push(new URL(url).searchParams.get('q')); return { ok: true, status: 200, json: async () => ({ result: { messages: [] } }) }; };
  const a = { id: 'x', schema: 'receipt@1', api: { host: 'https://h.example', list: { path: '/s', params: { q: 'date:[{windowFrom} TO {windowTo}]' }, paging: 'windows', windows: { span: '30d', max: '30d', format: 'epoch' }, itemsPath: 'result.messages' } }, fields: { internalId: 'id', date: 'd' } };
  await listInventory(a, {}, net, {});
  const m = /date:\[(\d+) TO (\d+)\]/.exec(seen[0]);
  assert.ok(m, seen[0]);
  assert.equal(+m[2] - +m[1], 30 * 86400, 'a 30-day window in seconds');
  assert.ok(Math.abs(+m[2] * 1000 - NOW) < 2 * DAY, 'ends around now');
});

test('indexCollection on Yahoo: one search per window, the body fetched only for likely invoices, Message-ID from the header', async () => {
  const calls = [];
  let saved = null;
  const res = await indexCollection({ def: yahoo, collectionId: 'yh', account: 'me@myyahoo.example', u: '0', auth: AUTH, net: fakeYahoo(calls), max: '30d', getIdx: async () => ({}), saveIdx: async (id, x) => { saved = x; } });
  const search = calls.filter((c) => c.includes('@.select==q') || decodeURIComponent(c).includes('@.select==q'));
  assert.equal(search.length, 1);
  assert.match(decodeURIComponent(search[0]), /mailboxes\/@\.id==MBX\//, 'the captured mailbox id is in the path');
  assert.match(search[0], /wssid=W\*SS|wssid=W%2ASS/, 'the captured session id rides as a parameter');
  const bodies = calls.filter((c) => c.includes('simplebody'));
  assert.equal(bodies.length, 1, 'the newsletter without PDF or invoice words is not opened');
  const es = Object.values(saved);
  const inv = es.find((e) => e.from === 'billing@energy.example');
  assert.equal(inv.id, '<y1@mx.energy.example>#1');
  assert.equal(inv.fromName, 'Example Energy');
  assert.equal(inv.date, new Date(NOW - 2 * DAY).toISOString().slice(0, 10), 'Yahoo dates are epoch seconds');
  assert.equal(inv.amount, 27.4);
  assert.ok(inv.tokens.includes('334455'));
  assert.equal(res.added, 2);
});

test('fetchFromMailbox on Yahoo: found by sender and date, confirmed by Message-ID, the PDF fetched from the extension (not the page)', async () => {
  const calls = [];
  const extCalls = [];
  const record = { date: new Date(NOW - 2 * DAY).toISOString().slice(0, 10), extra: { messageId: '<y1@mx.energy.example>', messageIdKind: 'header', from: 'billing@energy.example', mailbox: { provider: 'yahoo', account: 'me@myyahoo.example' }, attachment: { position: 1, name: 'inv.pdf' } } };
  const deps = {
    resolveNet: async () => fakeYahoo(calls), getTab: async () => ({ title: 'x - me@myyahoo.example - Yahoo Mail', url: 'https://mail.yahoo.com/n/folders/1' }), loadAuth: async () => AUTH,
    extFetch: async (url, init) => { extCalls.push({ url, init }); return { ok: true, status: 200, blob: async () => new Blob(['%PDF-1.7 Y1']) }; },
  };
  const r = await fetchFromMailbox(record, deps);
  assert.equal(await r.blob.text(), '%PDF-1.7 Y1');
  const q = new URL(calls.find((c) => c.includes('select')).replace(/@\.select==q/, 'select')).searchParams.get('q');
  assert.match(q, /from:"?billing@energy\.example/);
  assert.match(q, /date:\[\d+ TO \d+\]/);
  assert.equal(extCalls.length, 1);
  assert.match(extCalls[0].url, /^https:\/\/apis\.mail\.yahoo\.com\/.*@\.id==Y1\/content\/parts\/@\.id==2\/raw/);
  assert.equal(extCalls[0].init.credentials, 'include');
});
