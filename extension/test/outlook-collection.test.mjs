// The Outlook.com collection definition (EMAIL-SOURCE.md §3.4), run end to end through the ordinary engine
// against SYNTHETIC answers shaped like Outlook web's service.svc (shapes verified read-only on a real session on
// 2026-12-14; every value here is invented).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import outlook from '../src/adapters/collections/outlook.js';
import gmail from '../src/adapters/collections/gmail.js';
import { indexCollection, resolveAccount, messagesFromDocs } from '../src/lib/collection.js';
import { fetchFromMailbox, messageUrlAtClick } from '../src/lib/mailfetch.js';
import { validateCollectionDef } from '../src/lib/mailbox.js';

const NOW = Date.now();
const DAY = 86400000;
const b64 = (s) => Buffer.from(s, 'latin1').toString('base64');
const MSGS = [
  { id: 'ITEM-1', mid: '<o1@mx.energy.example>', from: 'billing@energy.example', name: 'Example Energy', subject: 'Your invoice is ready', ts: NOW - 2 * DAY,
    html: '<p>Contract: 445566</p><p>Total: 31,20 €</p>', atts: [{ id: 'ATT-1a', name: 'logo.jpg', ct: 'image/jpeg', size: 9 }, { id: 'ATT-1b', name: 'inv.pdf', ct: 'application/pdf', size: 999 }] },
  { id: 'ITEM-2', mid: '<o2@mx.shop.example>', from: 'news@shop.example', name: 'Shop', subject: 'Sale', ts: NOW - 5 * DAY, html: '<p>50% off</p>', atts: [] },
];
const listItem = (m) => ({ __type: 'Message:#Exchange', ItemId: { Id: m.id }, Subject: m.subject, DateTimeReceived: new Date(m.ts).toISOString(), HasAttachments: !!m.atts.length, InternetMessageId: m.mid, From: { Mailbox: { Name: m.name, EmailAddress: m.from } } });
const fullItem = (m) => ({ ...listItem(m), Body: { BodyType: 'HTML', Value: m.html }, ToRecipients: [{ EmailAddress: 'me@outlook.example' }], Attachments: m.atts.map((a) => ({ __type: 'FileAttachment:#Exchange', AttachmentId: { Id: a.id }, Name: a.name, ContentType: a.ct, Size: a.size })) });

function fakeOwa(calls) {
  const reply = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
  return Object.assign(async (url, init) => {
    const action = init && init.headers && init.headers.action;
    const body = init && init.body ? JSON.parse(init.body) : null;
    calls.push({ url, action, body, headers: init && init.headers });
    if (action === 'GetOwaUserConfiguration') return reply({ SessionSettings: { UserEmailAddress: 'Me@Outlook.example' } });
    if (action === 'FindItem') {
      const r = body.Body.Restriction.Item;
      const byId = JSON.stringify(r).match(/"InternetMessageId"[^}]*\}\s*,\s*"FieldURIOrConstant":\{[^}]*"Value":"([^"]+)"/);
      const items = byId ? MSGS.filter((m) => m.mid === byId[1]) : MSGS;
      return reply({ Body: { ResponseMessages: { Items: [{ ResponseCode: 'NoError', RootFolder: { TotalItemsInView: items.length, Items: items.map(listItem) } }] } } });
    }
    if (action === 'GetItem') {
      const ids = body.Body.ItemIds.map((x) => x.Id);
      return reply({ Body: { ResponseMessages: { Items: MSGS.filter((m) => ids.includes(m.id)).reverse().map((m) => ({ ResponseCode: 'NoError', Items: [fullItem(m)] })) } } });
    }
    if (action === 'GetAttachment') {
      const id = body.Body.AttachmentIds[0].Id;
      return reply({ Body: { ResponseMessages: { Items: [{ ResponseCode: 'NoError', Attachments: [{ Name: id, Content: b64('%PDF-1.7 ' + id) }] }] } } });
    }
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  }, { tabId: 9 });
}
const AUTH = { byPath: {}, merged: { authorization: 'MSAuth1.0 usertoken="x"' } };
const TAB = { title: 'Correo: Someone - Outlook', url: 'https://outlook.live.com/mail/0/inbox' };

test('both bundled collection definitions are valid', () => {
  for (const d of [gmail, outlook]) { const v = validateCollectionDef(d); assert.ok(v.ok, d.id + ': ' + v.errors.join('; ')); }
});

test('resolveAccount: Outlook names its account through a request, Gmail through the tab title', async () => {
  const calls = [];
  assert.deepEqual(await resolveAccount(outlook, TAB, fakeOwa(calls), AUTH), { account: 'me@outlook.example', u: '0' });
  assert.equal(calls[0].action, 'GetOwaUserConfiguration');
  assert.equal(calls[0].url, 'https://outlook.live.com/owa/0/service.svc?action=GetOwaUserConfiguration&app=Mail');
  assert.deepEqual(await resolveAccount(gmail, { title: 'x - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/3/' }, null, {}), { account: 'me@example.com', u: '3' });
});

test('indexCollection on Outlook: FindItem by date window, batched GetItem, Message-ID from the standard header', async () => {
  const calls = [];
  let saved = null;
  const net = fakeOwa(calls);
  const res = await indexCollection({ def: outlook, collectionId: 'ol', account: 'me@outlook.example', u: '0', auth: AUTH, net, max: '60d', getIdx: async () => ({}), saveIdx: async (id, x) => { saved = x; } });
  const find = calls.find((c) => c.action === 'FindItem');
  const restr = JSON.stringify(find.body.Body.Restriction);
  assert.match(restr, /DateTimeReceived/);
  assert.match(restr, /\d{4}-\d{2}-\d{2}T00:00:00Z/, 'the window is filled into the restriction');
  assert.match(restr, /HasAttachments/, 'the prefilter is part of the restriction');
  assert.equal(find.headers.authorization, 'MSAuth1.0 usertoken="x"', 'the captured session token rides the request');
  const get = calls.find((c) => c.action === 'GetItem');
  assert.deepEqual(get.body.Body.ItemIds.map((x) => x.Id).sort(), ['ITEM-1', 'ITEM-2']);
  const es = Object.values(saved);
  const inv = es.find((e) => e.from === 'billing@energy.example');
  assert.equal(inv.id, '<o1@mx.energy.example>#1', 'only the PDF counts as an invoice attachment');
  assert.equal(inv.fromName, 'Example Energy');
  assert.equal(inv.amount, 31.2);
  assert.ok(inv.tokens.includes('445566'));
  assert.equal(inv.messageUrl, undefined, 'Outlook has no link by Message-ID: it is resolved at click time');
  assert.equal(res.added, 2);
});

test('indexCollection on Outlook: a PDF is read through GetAttachment (base64) when the body has no figures', async () => {
  const calls = [];
  const saved = {};
  const read = [];
  MSGS[0].html = '<p>See attached</p>';
  try {
    await indexCollection({ def: outlook, collectionId: 'ol', account: 'me@outlook.example', u: '0', auth: AUTH, net: fakeOwa(calls), max: '60d', rules: [{ senders: ['energy.example'] }],
      getIdx: async () => ({}), saveIdx: async (id, x) => Object.assign(saved, x),
      readPdf: async (bytes) => { read.push(new TextDecoder('latin1').decode(bytes)); return { hasText: true, text: 'Contract 778899\nTotal 12,00 EUR', xml: null }; } });
  } finally { MSGS[0].html = '<p>Contract: 445566</p><p>Total: 31,20 €</p>'; }
  assert.deepEqual(read, ['%PDF-1.7 ATT-1b']);
  assert.equal(calls.find((c) => c.action === 'GetAttachment').body.Body.AttachmentIds[0].Id, 'ATT-1b');
  assert.equal(saved['<o1@mx.energy.example>#1'].amount, 12);
});

test('fetchFromMailbox + messageUrlAtClick on Outlook: one search by Message-ID, then the PDF or the message link', async () => {
  const calls = [];
  const net = fakeOwa(calls);
  const record = { extra: { messageId: '<o1@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'outlook', account: 'me@outlook.example' }, attachment: { position: 1, name: 'inv.pdf' } } };
  const deps = { resolveNet: async () => net, getTab: async () => TAB, loadAuth: async () => AUTH };
  const r = await fetchFromMailbox(record, deps);
  assert.equal(await r.blob.text(), '%PDF-1.7 ATT-1b');
  assert.match(JSON.stringify(calls.find((c) => c.action === 'FindItem').body), /InternetMessageId.*<o1@mx\.energy\.example>/);
  assert.equal(await messageUrlAtClick(record, deps), 'https://outlook.live.com/mail/0/deeplink/read/ITEM-1');
  await assert.rejects(fetchFromMailbox(record, { ...deps, getTab: async () => TAB, loadAuth: async () => AUTH, resolveNet: async () => Object.assign(async (u, i) => ((i.headers.action === 'GetOwaUserConfiguration') ? { ok: true, status: 200, json: async () => ({ SessionSettings: { UserEmailAddress: 'other@outlook.example' } }) } : net(u, i)), { tabId: 9 }) }), /otheraccount/);
});

test('messagesFromDocs: one Outlook doc is one message (no thread fan-out)', () => {
  const doc = { _raw: Object.assign(listItem(MSGS[0]), { _detail: { ResponseCode: 'NoError', Items: [fullItem(MSGS[0])] } }) };
  const [m] = messagesFromDocs(outlook, [doc]);
  assert.equal(m.messageId, '<o1@mx.energy.example>');
  assert.equal(m.thread, 'ITEM-1');
  assert.deepEqual(m.attachments.map((a) => a.part), ['ATT-1a', 'ATT-1b']);
});
