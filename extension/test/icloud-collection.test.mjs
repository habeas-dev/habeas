// iCloud Mail as a collection (EMAIL-SOURCE.md §3.4), end to end through the ordinary engine against SYNTHETIC
// answers shaped like icloud.com's mailws2 API (shapes verified read-only on a real session on 2026-12-14; every
// value here is invented). Also the MIME reader the attachment download relies on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import icloud from '../src/adapters/collections/icloud.js';
import { parseMime, mimePart } from '../src/lib/mime.js';
import { indexCollection, resolveAccount } from '../src/lib/collection.js';
import { fetchFromMailbox } from '../src/lib/mailfetch.js';
import { validateCollectionDef } from '../src/lib/mailbox.js';

const CRLF = '\r\n';
const PDF = '%PDF-1.7 synthetic invoice bytes éÿ';
const b64 = (s) => Buffer.from(s, 'latin1').toString('base64').replace(/(.{76})/g, '$1' + CRLF);
const eml = (mid) => [
  'From: Example Energy <billing@energy.example>', 'To: me@icloud.example', 'Subject: =?UTF-8?Q?Tu_factura_de_energ=C3=ADa?=',
  'Message-ID: ' + mid, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="OUTER"', '',
  '--OUTER', 'Content-Type: multipart/alternative; boundary="INNER"', '',
  '--INNER', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', 'Total: 19,90 =E2=82=AC', '',
  '--INNER', 'Content-Type: text/html; charset=utf-8', '', '<p>Total: 19,90 &euro;</p>', '',
  '--INNER--', '',
  '--OUTER', 'Content-Type: application/pdf; name="inv.pdf"', 'Content-Disposition: attachment; filename="inv.pdf"', 'Content-Transfer-Encoding: base64', '', b64(PDF), '',
  '--OUTER--', '',
].join(CRLF);

test('parseMime: nested multiparts with IMAP part numbers, encodings decoded, binary intact', () => {
  const m = parseMime(eml('<i1@mx.energy.example>'));
  assert.equal(m.headers['message-id'], '<i1@mx.energy.example>');
  assert.equal(m.headers.subject, 'Tu factura de energía', 'encoded-word subject decoded');
  const pdf = mimePart(m, '2');
  assert.equal(pdf.contentType, 'application/pdf');
  assert.equal(pdf.filename, 'inv.pdf');
  assert.equal(new TextDecoder('latin1').decode(pdf.bytes), PDF, 'base64 decoded byte for byte');
  assert.equal(mimePart(m, '1.1').text, 'Total: 19,90 €', 'quoted-printable decoded as UTF-8');
  assert.equal(mimePart(m, '1.2').contentType, 'text/html');
});

const NOW = Date.now();
const DAY = 86400000;
const MSGS = [
  { uid: 7, mid: '<i1@mx.energy.example>', from: 'Example Energy <billing@energy.example>', subject: 'Tu factura', t: NOW - DAY, box: '31', att: true, html: '<p>Contrato: 991122</p><p>Total: 19,90 €</p>', guid: 'GUID7' },
  { uid: 8, mid: '<i2@mx.shop.example>', from: 'news@shop.example', subject: 'Ofertas', t: NOW - 2 * DAY, box: '31', att: false, html: '<p>sale</p>', guid: 'GUID8' },
  { uid: 3, mid: '<i3@mx.energy.example>', from: 'Example Energy <billing@energy.example>', subject: 'Tu factura', t: NOW - 3 * DAY, box: '52', att: true, html: '<p>See attached</p>', guid: 'GUID3' },
];
const parts = (m) => [{ contentType: 'text/html', partId: '1.2', attach: false }, ...(m.att ? [{ contentType: 'application/pdf', partId: '2', attach: true }] : [])];

function fakeIcloud(calls) {
  const reply = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => (typeof j === 'string' ? j : JSON.stringify(j)), blob: async () => new Blob([typeof j === 'string' ? j : JSON.stringify(j)]) });
  return Object.assign(async (url, init) => {
    const u = new URL(url);
    const body = init && init.body ? JSON.parse(init.body || '{}') : null;
    calls.push({ host: u.host, path: u.pathname, q: Object.fromEntries(u.searchParams), body });
    if (u.host === 'setup.icloud.com') return reply({ dsInfo: { dsid: '424242', primaryEmail: 'me@example.com', iCloudAppleIdAlias: 'Me@iCloud.example' }, webservices: { mccgateway: { url: 'https://p99-mccgateway.icloud.com:443' } } });
    if (u.pathname.endsWith('/geqs/query')) return reply({ domainObjects: [{ identifier: '31', name: 'INBOX' }, { identifier: '52', name: 'Archive' }] });
    if (u.pathname.endsWith('/message/list')) {
      const p = JSON.stringify(body.predicate);
      const byMid = /"messageId"\},"value":"([^"]+)"/.exec(p);
      const gt = /"type":"gt","expression":\{"property":"stateInternalDate"\},"value":(\d+)/.exec(p);
      const items = MSGS.filter((m) => (!byMid || m.mid === byMid[1]) && (!gt || m.t > +gt[1]));
      return reply({ domainObjects: items.map((m) => ({ uid: m.uid, identifier: 'id' + m.uid, messageId: m.mid, from: m.from, subject: m.subject, stateInternalDate: m.t, hasAttachment: m.att, mboxRef: { id: m.box, type: 'MAILBOX' }, parts: parts(m) })) });
    }
    if (u.pathname.endsWith('/message/get')) {
      const m = MSGS.find((x) => x.uid === body.uid);
      assert.equal(body.dontMarkAsRead, true, 'never marks anything read');
      assert.equal(body.sessionHeaders.folder, m.box === '31' ? 'INBOX' : 'Archive', 'the folder NAME of the message, looked up');
      return reply({ guid: m.guid, parts: [{ content: m.html }] });
    }
    if (u.pathname.endsWith('/message/download')) return reply(eml(MSGS.find((x) => x.guid === u.searchParams.get('guid')).mid));
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  }, { tabId: 5 });
}

test('the iCloud definition is valid', () => {
  const v = validateCollectionDef(icloud);
  assert.ok(v.ok, v.errors.join('; '));
});

test('resolveAccount: iCloud names its account, dsid and mail server through its own start-up call', async () => {
  const calls = [];
  const a = await resolveAccount(icloud, { title: 'Bandeja de entrada | iCloud Mail', url: 'https://www.icloud.com/mail/' }, fakeIcloud(calls), {});
  assert.deepEqual(a, { account: 'me@icloud.example', u: '0', ctx: { dsid: '424242', gateway: 'https://p99-mccgateway.icloud.com' } });
  assert.equal(calls[0].host, 'setup.icloud.com');
});

test('indexCollection on iCloud: message/list by date window, folder names looked up, bodies read without marking read', async () => {
  const calls = [];
  let saved = null;
  const res = await indexCollection({ def: icloud, collectionId: 'ic', account: 'me@icloud.example', u: '0', ctx: { dsid: '424242', gateway: 'https://p99-mccgateway.icloud.com' }, auth: {}, net: fakeIcloud(calls), max: '30d',
    getIdx: async () => ({}), saveIdx: async (id, x) => { saved = x; } });
  const list = calls.filter((c) => c.path.endsWith('/message/list'));
  assert.equal(list[0].host, 'p99-mccgateway.icloud.com', 'the account\'s own mail server');
  assert.equal(list[0].q.dsid, '424242');
  assert.match(JSON.stringify(list[0].body.predicate), /stateInternalDate/);
  assert.equal(calls.filter((c) => c.path.endsWith('/geqs/query')).length, 1, 'folders looked up once');
  assert.deepEqual(calls.filter((c) => c.path.endsWith('/message/get')).map((c) => c.body.uid).sort(), [3, 7], 'only likely invoices are opened');
  const inv = Object.values(saved).find((e) => e.messageId === '<i1@mx.energy.example>');
  assert.equal(inv.from, 'billing@energy.example', 'address parsed out of "Name <address>"');
  assert.equal(inv.fromName, 'Example Energy');
  assert.equal(inv.amount, 19.9);
  assert.ok(inv.tokens.includes('991122'));
  assert.equal(inv.id, '<i1@mx.energy.example>#1');
  assert.equal(res.added, 3);
});

test('fetchFromMailbox on iCloud: one search by Message-ID, then the PDF out of the original message', async () => {
  const calls = [];
  const record = { date: new Date(NOW - 3 * DAY).toISOString().slice(0, 10), extra: { messageId: '<i3@mx.energy.example>', messageIdKind: 'header', mailbox: { provider: 'icloud', account: 'me@icloud.example' }, attachment: { position: 1 } } };
  const r = await fetchFromMailbox(record, { resolveNet: async () => fakeIcloud(calls), getTab: async () => ({ title: 'iCloud Mail', url: 'https://www.icloud.com/mail/' }), loadAuth: async () => ({}) });
  assert.equal(new TextDecoder('latin1').decode(new Uint8Array(await r.blob.arrayBuffer())), PDF);
  assert.match(JSON.stringify(calls.find((c) => c.path.endsWith('/message/list')).body.predicate), /"messageId".*i3@mx\.energy\.example/);
  assert.equal(calls.find((c) => c.path.endsWith('/message/download')).q.guid, 'GUID3');
});
