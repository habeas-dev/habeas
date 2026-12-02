// WiZink España on its NEW website (December 2026): an SPA over a JSON API at api-dc.wizink.es/app. The
// old site — server-rendered HTML with a securityToken per page — is gone (its definition lives on as the
// fixture of wizink-legacy-html.test.mjs). What the new one looks like, as measured in a real session:
//  - auth: a plain opaque bearer the app keeps in sessionStorage.access_token and replaces every two minutes;
//    a request with just `Authorization: Bearer <it>` gets plain JSON (the app also encrypts its traffic,
//    but that is optional on the server's side), and no cookies are involved;
//  - cards: GET /me/cards/details → cards[] {id (opaque), cardName, number "**** **** **** 1234"};
//  - movements: GET /me/cards/{id}/transactions?periodType=CURRENT|PREVIOUS → results[] grouped by day,
//    each with transactions[]; PREVIOUS (the last ~90 days) pages with nextPageId → pageId. Pending charges
//    live on a separate endpoint (/transactions/pendings) and must never be read;
//  - statements: GET /me/cards/{id}/statements → results[] by year, each with statements[] {date,
//    billingPeriod}; the PDF is /statements/download?date=…, the Excel /statements/transactions/download?
//    date=…&movementType=TRANSACTIONS.
// Every value below is invented; only the SHAPE mirrors the real responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { listInventory, fetchPdf } from '../src/runtime/inventory.js';
import { validateAdapter } from '../src/adapters/validate.js';
import { resolveOutput } from '../src/lib/outputs.js';
import { groupLabelOf } from '../src/sinks/format.js';

const here = dirname(fileURLToPath(import.meta.url));
const FULL = JSON.parse(readFileSync(join(here, '../../sources-repo/sources/wizink-es.json'), 'utf8'));
const MOV = resolveOutput(FULL, 'movimientos');
const PDF = resolveOutput(FULL, 'extractos/pdf');
const XLS = resolveOutput(FULL, 'extractos/excel');
const auth = { merged: {}, byPath: {} };

const GOLD = 'a'.repeat(64), CLASSIC = 'b'.repeat(64);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const tx = (id, date, amount, name, extra = {}) => ({
  transactionId: id, date, cardNumber: '**** **** **** 1111', name, city: 'MADRID', country: 'ES',
  amount: { amount, currency: 'EUR' }, merchantCategory: 'FOOD', merchantCategoryCode: 5411,
  allowEditDetails: true, allowEditCategory: true, ...extra,
});
const day = (date, ...transactions) => ({ date, transactions });

const D1 = daysAgo(2), D2 = daysAgo(20), D3 = daysAgo(40), D4 = daysAgo(70);
const API = {
  '/app/me/cards/details': { total: {}, cards: [
    { id: GOLD, cardName: 'WiZink Oro', number: '**** **** **** 1111', isPrincipal: true },
    { id: CLASSIC, cardName: 'WiZink Classic', number: '**** **** **** 2222', isPrincipal: true },
  ] },
  [`/app/me/cards/${GOLD}/transactions?periodType=CURRENT`]: { results: [day(D1, tx('TX-DEMO-1', D1, 12.5, 'PANADERIA EJEMPLO'))] },
  [`/app/me/cards/${GOLD}/transactions?periodType=PREVIOUS`]: {
    results: [day(D2, tx('TX-DEMO-2', D2, 40, 'SUPER EJEMPLO'), tx('TX-DEMO-3', D2, 40, 'SUPER EJEMPLO'))],
    nextPageId: 'PAGE-2',
  },
  [`/app/me/cards/${GOLD}/transactions?periodType=PREVIOUS&pageId=PAGE-2`]: {
    results: [day(D3, tx('TX-DEMO-4', D3, -52.5, 'PAGO RECIBO MES ANTERIOR', { cardNumber: undefined, city: undefined, merchantCategory: 'CHARGES' }))],
  },
  [`/app/me/cards/${CLASSIC}/transactions?periodType=CURRENT`]: { results: [] },
  [`/app/me/cards/${CLASSIC}/transactions?periodType=PREVIOUS`]: { results: [day(D4, tx('TX-DEMO-5', D4, 9.9, 'CAFETERIA EJEMPLO'))] },
  [`/app/me/cards/${GOLD}/statements`]: { results: [
    { year: 2026, statements: [{ date: daysAgo(10), billingPeriod: { start: daysAgo(40), end: daysAgo(10) } }, { date: daysAgo(40), billingPeriod: { start: daysAgo(70), end: daysAgo(40) } }] },
    { year: 2025, statements: [{ date: daysAgo(400), billingPeriod: { start: daysAgo(430), end: daysAgo(400) } }] },
  ] },
  [`/app/me/cards/${CLASSIC}/statements`]: { results: [{ year: 2026, statements: [{ date: daysAgo(10), billingPeriod: { start: daysAgo(40), end: daysAgo(10) } }] }] },
};
function mkNet() {
  const calls = [];
  const net = async (url, init) => {
    const u = new URL(url);
    calls.push({ url: u.pathname + u.search, init });
    if (u.host !== 'api-dc.wizink.es') return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
    if (u.pathname.endsWith('/download')) {
      return { ok: true, status: 200, blob: async () => new Blob(['%PDF-1.4 demo']), arrayBuffer: async () => new ArrayBuffer(4), headers: { get: () => 'application/octet-stream' } };
    }
    const body = API[u.pathname + u.search];
    if (!body) return { ok: false, status: 400, json: async () => ({ code: 'core.error.wrong.input' }), text: async () => 'bad' };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  net.calls = calls;
  return net;
}

test('the WiZink source validates, with a session-storage bearer and no cookies', () => {
  const v = validateAdapter(FULL);
  assert.ok(v.ok, v.errors && v.errors.join('; '));
  assert.equal(FULL.api.host, 'https://api-dc.wizink.es');
  assert.deepEqual(FULL.auth.tokenFromStorage, { key: 'access_token', storage: 'session', scheme: 'Bearer' });
  assert.equal(FULL.auth.cookies, false, 'the API refuses credentialed CORS requests');
});

test('movements: both cards, current period and the paged previous 90 days, no pending charges', async () => {
  const net = mkNet();
  const docs = await listInventory(MOV, auth, net, {});
  const recs = docs.map((d) => d.record);
  assert.equal(recs.length, 5);
  assert.ok(!net.calls.some((c) => c.url.includes('pendings')), 'pending charges are provisional: never read');
  assert.ok(net.calls.some((c) => c.url.includes('pageId=PAGE-2')), 'PREVIOUS is followed to its last page');
  const pan = recs.find((r) => r.description === 'PANADERIA EJEMPLO');
  assert.equal(pan.date, D1);
  assert.equal(pan.amount, 12.5);
  assert.equal(pan.currency, 'EUR');
  assert.equal(pan.location, 'MADRID');
  assert.equal(pan.account, GOLD);
  assert.equal(pan.group, 'WiZink Oro 1111', 'same account label as the old site, so a saved selection and the archive filter keep working');
  const pago = recs.find((r) => r.description === 'PAGO RECIBO MES ANTERIOR');
  assert.equal(pago.amount, -52.5, 'a payment of the previous bill keeps its negative sign');
});

test('identity: account|date|amount|concept|ordinal — two identical charges the same day stay two', async () => {
  const docs = await listInventory(MOV, auth, mkNet(), {});
  const ids = docs.map((d) => d.internalId);
  assert.ok(ids.includes(`${GOLD}|${D2}|40|super ejemplo|0`), ids.join('\n'));
  assert.ok(ids.includes(`${GOLD}|${D2}|40|super ejemplo|1`));
  assert.ok(ids.includes(`${GOLD}|${D1}|12.5|panaderia ejemplo|0`));
  assert.equal(new Set(ids).size, ids.length);
  // Same run, same ids: re-listing never mints new identities.
  const again = (await listInventory(MOV, auth, mkNet(), {})).map((d) => d.internalId);
  assert.deepEqual([...again].sort(), [...ids].sort());
});

test('a saved account selection from the old site (old ids, same labels) still selects the same card', async () => {
  const docs = await listInventory(MOV, auth, mkNet(), { groups: ['OLD-OPAQUE-ID'], groupLabels: ['WiZink Classic 2222'] });
  assert.deepEqual(docs.map((d) => d.record.description), ['CAFETERIA EJEMPLO']);
});

test('statements: flattened from the per-year lists, last 90 days, one per card and date', async () => {
  const docs = await listInventory(PDF, auth, mkNet(), {});
  const ids = docs.map((d) => d.internalId).sort();
  assert.deepEqual(ids, [`${CLASSIC}|${daysAgo(10)}`, `${GOLD}|${daysAgo(10)}`, `${GOLD}|${daysAgo(40)}`].sort());
  const r = docs.find((d) => d.internalId === `${GOLD}|${daysAgo(40)}`).record;
  assert.equal(r.date, daysAgo(40));
  assert.match(r.description, /^Extracto /);
});

test('statement files: the PDF and the Excel of a statement come from the card + date', async () => {
  const docs = await listInventory(PDF, auth, mkNet(), {});
  const doc = docs.find((d) => d.internalId === `${GOLD}|${daysAgo(10)}`);
  const net = mkNet();
  await fetchPdf(PDF, auth, doc, net);
  await fetchPdf(XLS, auth, doc, net);
  const urls = net.calls.map((c) => c.url);
  assert.ok(urls.includes(`/app/me/cards/${GOLD}/statements/download?date=${daysAgo(10)}`), urls.join('\n'));
  assert.ok(urls.includes(`/app/me/cards/${GOLD}/statements/transactions/download?date=${daysAgo(10)}&movementType=TRANSACTIONS`), urls.join('\n'));
});

test('group label helper agrees with the label the old site produced', () => {
  assert.equal(groupLabelOf({ id: GOLD, name: 'WiZink Oro', mask: '**** **** **** 9999' }), 'WiZink Oro 9999');
});
