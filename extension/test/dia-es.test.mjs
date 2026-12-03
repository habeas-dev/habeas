// Dia España — tickets. The "my tickets" page server-renders only the FIRST six (INITIAL_STATE.ticketsList);
// the rest load as the user scrolls, from GET /api/v3/eservice-back/customer/current/tickets/reduced?offset=N&
// page_size=6 → { tickets[], pagination {offset (next), page_size}, total_tickets, currency }. Past the end,
// `tickets` is absent. The source used to read the HTML list, so anyone with more than six tickets only ever
// got six (reported from the Archive by a user with 32). It now pages that endpoint the way the page does.
// Every value below is invented; only the SHAPE mirrors the real responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { listInventory } from '../src/runtime/inventory.js';
import { validateAdapter } from '../src/adapters/validate.js';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = JSON.parse(readFileSync(join(here, '../../sources-repo/sources/dia-es.json'), 'utf8'));
const auth = { merged: {}, byPath: {} };

const ticket = (n) => ({
  detail_params: { begin: 1700000000 + n, business: 1, country: 'ES', pos: 2, store: 9000 + n, ticket: 500 + n },
  invoices: [`DEMO-INV-${n}`], online: false, pilot_invoice: false, return: false,
  store_info: { address: 'CALLE DEMO 1', city: 'VILLADEMO', postal_code: '00000' },
  submitted_date: new Date(Date.UTC(2026, 0, 1) - n * 86400000).toISOString().replace('.000', ''),
  ticket_unique_code: `DEMO-CODE-${n}`, total_amount: 10 + n / 100,
});
const ALL = Array.from({ length: 14 }, (_, i) => ticket(i));

function mkNet(all = ALL) {
  const calls = [];
  const net = async (url, init) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, offset: u.searchParams.get('offset'), size: u.searchParams.get('page_size'), init });
    if (u.host !== 'www.dia.es' || u.pathname !== '/api/v3/eservice-back/customer/current/tickets/reduced') return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
    const off = +u.searchParams.get('offset'), size = +u.searchParams.get('page_size');
    const page = all.slice(off, off + size);
    const body = page.length
      ? { currency: 'EUR', pagination: { offset: off + size, page_size: size }, tickets: page, total_tickets: all.length }
      : { currency: 'EUR', customer: {}, pagination: { offset: off + size, page_size: size } }; // past the end: no `tickets`
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  net.calls = calls;
  return net;
}

test('the Dia source validates', () => {
  const v = validateAdapter(SRC);
  assert.ok(v.ok, v.errors && v.errors.join('; '));
});

test('lists EVERY ticket, six at a time like the page, not just the six the HTML carries', async () => {
  const net = mkNet();
  const docs = await listInventory(SRC, auth, net, {});
  assert.equal(docs.length, 14);
  assert.deepEqual(net.calls.map((c) => [c.offset, c.size]), [['0', '6'], ['6', '6'], ['12', '6'], ['18', '6']]);
  for (const c of net.calls) {
    assert.equal(c.init.headers['x-requested-with'], 'XMLHttpRequest');
    assert.equal(c.init.headers['x-locale'], 'es');
  }
});

test('records keep the same identity and fields the HTML list gave', async () => {
  const [d] = await listInventory(SRC, auth, mkNet(), {});
  assert.equal(String(d.internalId), '500');
  assert.equal(d.record.total, 10);
  assert.equal(d.record.date.slice(0, 10), '2026-01-01');
  assert.equal(d.record.number, 'DEMO-INV-0');
});

test('an account with six tickets or fewer still lists them all and stops', async () => {
  const net = mkNet(ALL.slice(0, 4));
  const docs = await listInventory(SRC, auth, net, {});
  assert.equal(docs.length, 4);
  assert.deepEqual(net.calls.map((c) => c.offset), ['0', '6'], 'the empty page after the last one ends the listing');
});
