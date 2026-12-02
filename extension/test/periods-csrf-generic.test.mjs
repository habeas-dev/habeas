// list.periods, api.csrf and pdf.unavailableOn are GENERIC mechanisms: whatever was particular to the site
// they were first written for (WiZink's old HTML site: its statement-date field, "stop after two empty
// statements", "renew the token on a 400"; Carrefour's 406 for old tickets) is now declared by the source.
// Without the declaration the engine assumes none of it. Every value is invented.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { listInventory, fetchPdf, _resetSessionCaches } from '../src/runtime/inventory.js';

beforeEach(() => _resetSessionCaches());

const row = (d, amt) => `<li class="mv"><span class="d">${d}</span><span class="a">${amt}</span></li>`;
const base = (over = {}) => ({
  id: 'demo-periods', service: 'demo', schema: 'transaction@1', domain: 'example.com', auth: { mode: 'cookie', replayHeaders: [] },
  api: {
    host: 'https://www.example.com',
    csrf: { path: '/home', match: 'tok="([A-Z0-9]+)"', ...(over.csrf || {}) },
    list: {
      from: 'html', path: '/p', method: 'POST',
      periods: {
        dates: { body: 'k={csrf}', rows: { each: "closing\\('([0-9-]+)'\\)", fields: { closing: { group: 1 } } }, field: 'closing' },
        past: { body: 'k={csrf}&d={period}' },
      },
      rows: { each: '<li class="mv">[\\s\\S]*?</li>', fields: { date: { sel: 'd' }, amount: { sel: 'a' } } },
      ...(over.list || {}),
    },
  },
  fields: { date: 'date', amount: 'amount' },
});
const DATES = ['2026-03-01', '2026-02-01', '2026-01-01', '2025-12-01'];
function mkNet({ empty = [], status400Once = false } = {}) {
  let tok = 0, refused = false;
  const calls = [];
  const net = async (url, init) => {
    const u = new URL(url); const body = (init && init.body) || '';
    calls.push(u.pathname + ' ' + body);
    const reply = (text, status = 200) => ({ ok: status < 400, status, text: async () => text, json: async () => JSON.parse(text) });
    if (u.pathname === '/home') return reply(`tok="T${++tok}"`);
    if (status400Once && !refused && body.includes('d=')) { refused = true; return reply('bad token', 400); }
    if (!body.includes('d=')) return reply(DATES.map((d) => `closing('${d}')`).join(' '));
    const d = body.match(/d=([0-9-]+)/)[1];
    return reply(empty.includes(d) ? '<ul></ul>' : '<ul>' + row(d, '1,00') + '</ul>');
  };
  net.calls = calls;
  return net;
}

test('periods: the statement-date field is the source\'s (not a field name the engine assumes)', async () => {
  const docs = await listInventory(base(), { merged: {}, byPath: {} }, mkNet(), {});
  assert.deepEqual(docs.map((d) => d.record.date).sort(), [...DATES].sort());
});

test('periods: no stopAfterMisses declared → empty statements do not end the walk', async () => {
  const docs = await listInventory(base(), { merged: {}, byPath: {} }, mkNet({ empty: ['2026-02-01', '2026-01-01'] }), {});
  assert.deepEqual(docs.map((d) => d.record.date).sort(), ['2025-12-01', '2026-03-01']);
});

test('periods: stopAfterMisses declared → the walk ends after that many empty statements in a row', async () => {
  const docs = await listInventory(base({ list: { stopAfterMisses: 2 } }), { merged: {}, byPath: {} }, mkNet({ empty: ['2026-02-01', '2026-01-01'] }), {});
  assert.deepEqual(docs.map((d) => d.record.date), ['2026-03-01']);
});

test('csrf: a refused request is NOT retried unless the source declares which statuses renew the token', async () => {
  const net = mkNet({ status400Once: true });
  const docs = await listInventory(base(), { merged: {}, byPath: {} }, net, { log: () => {} });
  assert.equal(net.calls.filter((c) => c.startsWith('/home')).length, 1, 'one token load, no renewal');
  assert.equal(docs.length, DATES.length - 1, 'the refused statement is skipped, not retried');
});

test('csrf: renewOn [400] → a fresh token is loaded and the refused request repeated', async () => {
  const net = mkNet({ status400Once: true });
  const docs = await listInventory(base({ csrf: { renewOn: [400] } }), { merged: {}, byPath: {} }, net, {});
  assert.equal(net.calls.filter((c) => c.startsWith('/home')).length, 2);
  assert.equal(docs.length, DATES.length);
});

test('pdf.unavailableOn: the statuses the site answers for a document it no longer keeps are the source\'s', async () => {
  const adapter = { id: 'demo-docs', service: 'demo', schema: 'receipt@1', domain: 'example.com', api: { host: 'https://www.example.com', pdf: { path: '/doc/{internalId}', unavailableOn: [406] } } };
  const net = async () => ({ ok: false, status: 406, text: async () => '' });
  await assert.rejects(fetchPdf(adapter, { merged: {}, byPath: {} }, 'X1', net), /pdf 406 \(no longer available from the site\)/);
  const plain = { ...adapter, api: { ...adapter.api, pdf: { path: '/doc/{internalId}' } } };
  await assert.rejects(fetchPdf(plain, { merged: {}, byPath: {} }, 'X1', net), (e) => /^pdf 406 ?$/.test(e.message.trim()) || !/no longer|sin PDF/.test(e.message));
});
