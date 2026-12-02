import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { listInventory, fetchPdf, _resetSessionCaches } from '../src/runtime/inventory.js';
import { validateAdapter } from '../src/adapters/validate.js';
import { resolveOutput } from '../src/lib/outputs.js';

const here = dirname(fileURLToPath(import.meta.url));
// WiZink's OLD website (until 2026-12): server-rendered HTML pages, a securityToken per page and one
// statement page per period. WiZink replaced it with a JSON API (see wizink-es.test.mjs), but the runtime
// features this definition exercised — html rows, `periods`, the CSRF prelude, idOverride ordinals — remain
// for other sources, so the last definition of that site is kept here as a fixture and tested as it was.
const FULL = JSON.parse(readFileSync(join(here, 'fixtures/wizink-legacy-html.json'), 'utf8'));
const SRC = resolveOutput(FULL, 'movimientos');

// The token and the card list are kept in memory for the run (see fetchCsrf); start every test without them.
beforeEach(() => _resetSessionCaches());

// Statement dates are computed RELATIVE TO NOW so the maxAgeDays (90) cut is exercised deterministically
// regardless of when the suite runs: two within the window, one well beyond it.
const isoDaysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const D30 = isoDaysAgo(30);   // reachable
const D60 = isoDaysAgo(60);   // reachable
const D120 = isoDaysAgo(120); // older than 90 days → must be dropped BEFORE any request (avoids the SMS)

// ---- synthetic fixtures (invented values; never the real capture) --------------------------------
const CSRF = '<input type="hidden" name="securityToken" value="TOK1234567890" />';
const GROUPS = "<a onclick=\"goToCardDetail('ACC1', 'CARD1', 'today');\" class=\"card-link\">"
  + "<div class=\"c-card__summary\">"
  + "<span class=\"card-product-name\"><span class=\"sr-only\">Nombre: </span>Test Card</span>"
  + "<span class=\"card-security-code\"><span class=\"sr-only\">N: </span> **** **** **** 1234 </span></div></a>";

// Real block: each movement has a unique id="movItem_<n>_<CATEGORY>" (the canonical row — WiZink renders
// each movement TWICE, once per-category and once responsive; anchoring on the id de-duplicates). <h4> =
// merchant, movement-item CLASS = category, movement-location = city, card-number-masked = which card.
let MOV_N = 0;
function movRow(cat, merchant, date, loc, amount, responsive) {
  const amt = responsive
    ? `<span class="movement-amount hidden-xs hidden-sm hidden-md">${amount}</span><span class="movement-amount hidden-lg">${amount}</span>`
    : `<span class="movement-amount" style="text-align:right">${amount}</span>`;
  const location = loc ? `<span class="movement-location">${loc} </span>` : '';
  const dup = `<div class="movement-item ${cat}"><h4>${merchant}</h4><span class="movement-date">${date}</span><span class="movement-amount">${amount}</span></div>`; // the responsive duplicate (no movItem id) must be ignored
  return `<li><div id="movItem_${MOV_N++}_${cat.toUpperCase()}" class="movement-item ${cat}"><div class="layout--left"><div class="layout--group">`
    + `<h4>${merchant}</h4><span class="card-number-masked">*4321</span></div>`
    + `<div class="layout--group-2"><span class="movement-date">${date}</span>${location}</div></div>`
    + `<div class="layout--right">${amt}</div></div>${dup}</li>`;
}
// A payment (settling the previous statement) lives in a SEPARATE list with id="movItemR_<n>" (no
// category suffix) and a NEGATIVE amount — must be captured too (gastos + pagos combined).
let PAY_N = 0;
function payRow(concept, date, amount) {
  return `<li><div id="movItemR_${PAY_N++}" class="movement-item cargos"><div class="layout--left"><div class="layout--group">`
    + `<h4>${concept}</h4><span class="card-number-masked"></span></div>`
    + `<div class="layout--group-2"><span class="movement-date">${date}</span><span class="movement-location"></span></div></div>`
    + `<div class="layout--right"><span class="movement-amount" style="text-align:right">${amount}</span></div></div></li>`;
}
const wrap = (rows) => `<div class="card-movements"><ul>${rows.join('')}</ul></div>`;

// Current (UNBILLED) view (CardDetail/NewToday). WiZink lists "Operaciones por confirmar" (provisional
// pre-authorisations — amount, date and wording can all still change until they settle) ABOVE "Movimientos
// a día de hoy" (already-settled charges of the current period). The source's periods.current.after trims to
// the confirmed header, so a pending charge is never collected — even here, where it is given the SAME
// movItem markup as a settled one, to prove the exclusion is by position, not by luck of markup. Settled
// current movements ARE collected; each also appears in the statement that later bills it, and the stable
// natural-key id (account|date|amount|description) makes the two one record.
const CURRENT =
  '<div class="card-movement-detail"><header><h3>Operaciones por confirmar</h3></header>'
  + wrap([movRow('alimentacion', 'PENDIENTE SUPER SL', '15 sep', 'BILBAO', '236,55 €', false)]) // provisional → must be dropped
  + '</div>'
  + '<div class="card-movement-detail"><header class="has-action-panel"><h3>Movimientos a día de hoy</h3></header>'
  + wrap([
    movRow('restaurante', 'MC DONALD\'S ALGETE', '13 sep', 'SAN SEBASTIAN', '9,90 €', true),
    movRow('coche', 'REPSOL E.S.', '10 sep', 'MADRID', '55,00 €', false),
  ])
  + '</div>';
const DATES = `<script>callOperations('${D30}'); callOperations('${D60}'); callOperations('${D120}');</script>`;
const PAST = {
  [D30]: wrap([
    movRow('alimentacion', 'MERCADONA', '18 may', 'MADRID', '21,00 €', false),
    movRow('cargos', '', '15 may', 'MADRID', '3,50 €', false), // a charge → no merchant → empty description
    payRow('PAGO RECIBO MES ANTERIOR', '11 may', '-2.884,03&euro;'), // a payment (movItemR, negative)
  ]),
  [D60]: wrap([
    movRow('alimentacion', 'ALIEXPRESS.COM', '06 abr', 'Luxembourg', '14,34 €', true), // responsive duplicate amount spans
    movRow('compras', 'AMAZON EU', '10 abr', 'Luxembourg', '1.234,56 €', false),
    movRow('servicios', 'NETFLIX', '05 abr', 'AMSTERDAM', '12,00 €', false),
    movRow('otros', 'PAYPAL *STEAM', '02 abr', 'LONDON', '7,77 €', false),
  ]),
  // D120 is intentionally absent — but with maxAgeDays it must never be requested in the first place.
};

// `valid` (optional): a predicate over the securityToken a POST carries. WiZink answers an invalid token with
// HTTP 400 (measured against the live site), so the mock does too. Every page load mints a new token
// (TOK…0001, TOK…0002, …) — and, as measured, an earlier one stays valid unless `valid` says otherwise.
function mockNet({ valid } = {}) {
  const requested = []; // statementDates actually fetched (to prove the >90-day one is never asked for)
  const net = async (url, init) => {
    const u = new URL(url);
    const pn = u.searchParams.get('pagename') || '';
    const body = (init && init.body) || '';
    if (body.includes('{csrf}')) throw new Error('unfilled {csrf} in body');
    const reply = (text, ok = true, status = 200) => ({ ok, status, text: async () => text, json: async () => JSON.parse(text) });
    if (u.pathname === '/clientes/posicion-global') {
      net.csrfGets++;
      return reply(CSRF.replace('TOK1234567890', 'TOK12345' + String(net.csrfGets).padStart(4, '0')));
    }
    const tok = (body.match(/securityToken=([A-Za-z0-9]*)/) || [])[1];
    if (valid && tok != null && !valid(tok)) return reply('<html>Bad Request</html>', false, 400);
    if (pn.endsWith('NewGlobalPosition')) { net.groupPosts++; return reply(GROUPS); }
    if (pn.endsWith('CardDetail/ExtractOnScreen')) return reply(`<option data-statementDate="${D30}" data-inRepository="true" data-docId="DOC1" data-fileName="f1.pdf">`);
    if (pn.endsWith('CardDetail/NewToday')) { net.current = true; return reply(CURRENT); } // the unbilled/current view
    if (pn.endsWith('Today/ListExtracts')) return reply(DATES);
    if (pn.endsWith('ExtractOnScreenDetail')) {
      const d = (body.match(/statementDate=([0-9-]+)/) || [])[1];
      requested.push(d);
      if (PAST[d]) return reply(PAST[d]);
      return reply('<html>extra-auth required</html>', false, 500);
    }
    return reply('', false, 404);
  };
  net.requested = requested;
  net.csrfGets = 0;
  net.groupPosts = 0;
  return net;
}

test('wizink-movimientos source is valid (validateAdapter + JSON-schema-shaped)', () => {
  const v = validateAdapter(FULL); // the whole multi-output source validates
  assert.ok(v.ok, 'validateAdapter errors: ' + v.errors.join('; '));
  assert.equal(SRC.schema, 'transaction@1');
  assert.deepEqual(SRC.categories, ['card']);
  assert.equal(SRC.api.list.maxAgeDays, 90, 'source caps document age at 90 days');
});

test('multi-period pipeline: reachable past statements only; >90-day statement never requested', async () => {
  const logs = [];
  const net = mockNet();
  const docs = await listInventory(SRC, { byPath: {}, merged: {} }, net, { log: (m) => logs.push(m) });

  // The current (unbilled) view IS listed now — its SETTLED movements ("Movimientos a día de hoy"), never the
  // provisional "Operaciones por confirmar" section (excluded by periods.current.after). current(2 settled) +
  // D30(3: 2 gastos + 1 pago) + D60(4) = 9; the pending charge and D120 are both excluded.
  assert.ok(net.current, 'the current/unbilled view IS requested');
  assert.equal(docs.length, 9, 'expected 2 current (settled) + 3 (2 gastos + 1 pago) + 4 past = 9');
  assert.ok(docs.some((d) => d._raw._period === 'current'), 'settled current-period movements ARE listed');
  // The provisional pre-authorisation ("Operaciones por confirmar", above the confirmed header) must be gone.
  assert.ok(!docs.some((d) => d.record.amount === 236.55), 'a pending pre-authorisation is never collected');
  assert.ok(!docs.some((d) => d.record.description === 'PENDIENTE SUPER SL'), 'the pending charge is excluded by position');
  assert.ok(docs.some((d) => d.record.amount === 55 && d._raw._period === 'current'), 'a settled current movement IS collected');

  for (const d of docs) {
    assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/, 'date normalized: ' + d.date);
    assert.equal(typeof d.record.amount, 'number', 'amount normalized: ' + JSON.stringify(d.record));
    assert.equal(typeof d.record.description, 'string');
    assert.equal(d.record.category, 'card');
    assert.equal(d.record.currency, 'EUR');
  }

  // First amount captured despite the responsive duplicate spans; Spanish thousands; empty-merchant charge.
  assert.ok(docs.some((d) => d.record.amount === 14.34), 'first responsive amount captured');
  assert.ok(docs.some((d) => d.record.amount === 1234.56), 'parsed 1.234,56 €');
  const charge = docs.find((d) => d.record.amount === 3.5);
  assert.equal(charge.record.description, '', 'a charge with no <h4> → empty description');

  // ALL available movement data is exported: merchant (description), city (location), card, and category.
  const amazon = docs.find((d) => d.record.amount === 1234.56);
  assert.equal(amazon.record.description, 'AMAZON EU', 'description = the merchant/concept (the <h4>), not the city');
  assert.equal(amazon.record.location, 'Luxembourg', 'location = the movement city');
  assert.equal(amazon.record.card, '*4321', 'card mask carried');
  assert.equal(amazon.record.type, 'compras', 'WiZink spending category carried');

  // Payments (movItemR, in the receiptAndPaymentsTable) are captured too — gastos + pagos combined —
  // with their NEGATIVE amount preserved.
  const pago = docs.find((d) => d.record.description === 'PAGO RECIBO MES ANTERIOR');
  assert.ok(pago, 'the payment (movItemR) is captured, not just the category gastos');
  assert.equal(pago.record.amount, -2884.03, 'negative payment amount preserved');

  // The KEY guarantee: the >90-day statement was never requested (that request is what fires the SMS).
  assert.ok(!net.requested.includes(D120), `>90-day statement ${D120} must not be requested; got ${JSON.stringify(net.requested)}`);
  assert.deepEqual([...net.requested].sort(), [D60, D30].sort(), 'only the two reachable statements were fetched');
  assert.ok(!docs.some((d) => d._raw._period === D120), '>90-day statement excluded from results');
  assert.ok(logs.some((m) => /older than 90d|90d/.test(m)), 'the age cut was logged, got: ' + JSON.stringify(logs));
});

test('per-period tagging carries the period into each movement', async () => {
  const docs = await listInventory(SRC, { byPath: {}, merged: {} }, mockNet());
  const periods = new Set(docs.map((d) => d._raw._period));
  assert.deepEqual([...periods].sort(), ['current', D60, D30].sort(), 'the current period plus the billed statements');
});

test('internalId is synthesized, unique, and stable across re-runs (delivery ledger dedupes)', async () => {
  const run1 = await listInventory(SRC, { byPath: {}, merged: {} }, mockNet());
  const ids1 = run1.map((d) => d.internalId);
  assert.equal(new Set(ids1).size, ids1.length, 'internalIds are unique');
  assert.ok(ids1.every((id) => id.startsWith('ACC1|')), 'internalId composite keyed by account');

  const run2 = await listInventory(SRC, { byPath: {}, merged: {} }, mockNet());
  assert.deepEqual(new Set(run2.map((d) => d.internalId)), new Set(ids1), 'same input → same ids (stable)');
});

test('runtime synthesizes an internalId even when the source omits fields.internalId', async () => {
  const bare = JSON.parse(JSON.stringify(SRC));
  delete bare.fields.internalId;
  const docs = await listInventory(bare, { byPath: {}, merged: {} }, mockNet());
  assert.equal(docs.length, 9);
  assert.ok(docs.every((d) => d.internalId && d.internalId.startsWith('ACC1|')), 'fallback id built');
  assert.equal(new Set(docs.map((d) => d.internalId)).size, 9, 'fallback ids unique');
});

// ---- speed: WiZink answers each request in ~1 s, so every avoidable one is felt ----------------------------
// Measured on the live site (2026-09-29): the securityToken is NOT single-use — one token served five POSTs in a
// row and still worked after three more page loads — and a bad one gets a plain HTTP 400. Fetching the whole
// global-position page before EVERY request (the old assumption) was roughly a third of all traffic.

test('the CSRF page is loaded once per listing, not before every period request', async () => {
  const net = mockNet();
  const docs = await listInventory(SRC, { byPath: {}, merged: {} }, net);
  assert.equal(docs.length, 9, 'same movements as before');
  assert.equal(net.csrfGets, 1, `one token for current + dates + 2 statements; got ${net.csrfGets} page loads`);
});

test('a rejected token (HTTP 400) is renewed once and the request retried', async () => {
  // The prelude's token (0001) serves the groups and the current month, then the site stops accepting it:
  // the walk must notice the 400, load a new token once, and carry on with that one.
  let uses = 0;
  const net = mockNet({ valid: (t) => t !== 'TOK123450001' || ++uses <= 2 });
  const docs = await listInventory(SRC, { byPath: {}, merged: {} }, net);
  assert.equal(docs.length, 9, 'nothing lost to the stale token');
  assert.equal(net.csrfGets, 2, 'renewed exactly once, then reused');
});

test('incremental: a closed statement with nothing new stops the walk — older ones are never re-read', async () => {
  // A closed statement never changes. If the newest one holds only movements already known, every older one
  // was read by an earlier sync too, so asking for them again is a wasted ~1 s round trip each.
  const first = await listInventory(SRC, { byPath: {}, merged: {} }, mockNet());
  const known = first.map((d) => d.internalId);
  const net = mockNet();
  const docs = await listInventory(SRC, { byPath: {}, merged: {} }, net, { knownIds: known });
  assert.equal(docs.length, 0, 'nothing new');
  assert.deepEqual(net.requested, [D30], `only the newest statement is checked; got ${JSON.stringify(net.requested)}`);
});

test('incremental: a statement that still brings something new keeps the walk going', async () => {
  const first = await listInventory(SRC, { byPath: {}, merged: {} }, mockNet());
  // The newest statement's movements are unknown (it closed since the last sync) → it brings news, so the
  // walk must go on to the next one rather than assume the rest is known.
  const known = first.filter((d) => d._raw._period !== D30).map((d) => d.internalId);
  const net = mockNet();
  const docs = await listInventory(SRC, { byPath: {}, merged: {} }, net, { knownIds: known });
  assert.equal(docs.length, 3, 'the three movements of the newest statement');
  assert.deepEqual(net.requested, [D30, D60], 'the newest had news → the next one is checked too');
});

test('a full re-scan (no knownIds) still reads every reachable statement', async () => {
  const net = mockNet();
  await listInventory(SRC, { byPath: {}, merged: {} }, net);
  assert.deepEqual(net.requested, [D30, D60]);
});

test('statement downloads reuse the token instead of reloading the CSRF page per document', async () => {
  const PDF = resolveOutput(FULL, 'extractos/pdf');
  const XLS = resolveOutput(FULL, 'extractos/excel');
  const docTokens = [];
  const base = mockNet();
  const net = async (url, init) => {
    if (/DownloadIC2File|DownloadXLSFileExtract/.test(url)) {
      docTokens.push(new URL(url).searchParams.get('securityToken'));
      return { ok: true, status: 200, text: async () => '', blob: async () => new Blob(['%PDF']) };
    }
    return base(url, init);
  };
  const mk = (d) => ({ internalId: 'ACC1|' + d, date: d, _group: { accountNumber: 'ACC1', cardNumber: 'CARD1' },
    _raw: { statementDate: d, docId: 'DOC' + d, fileName: 'f' + d + '.pdf' } });
  for (const d of [D30, D60]) { await fetchPdf(PDF, {}, mk(d), net); await fetchPdf(XLS, {}, mk(d), net); }
  assert.equal(docTokens.length, 4);
  assert.ok(docTokens.every((t) => /^TOK/.test(t)), 'every download carries a token');
  assert.ok(base.csrfGets <= 1, `four documents, at most one CSRF page load; got ${base.csrfGets}`);
});

test('a document refused with HTTP 400 renews the token once and retries', async () => {
  const PDF = resolveOutput(FULL, 'extractos/pdf');
  const base = mockNet();
  let seen = [];
  const net = async (url, init) => {
    if (/DownloadIC2File/.test(url)) {
      const t = new URL(url).searchParams.get('securityToken'); seen.push(t);
      if (seen.length === 1) return { ok: false, status: 400, text: async () => 'Bad Request', blob: async () => new Blob([]) };
      return { ok: true, status: 200, text: async () => '', blob: async () => new Blob(['%PDF']) };
    }
    return base(url, init);
  };
  const doc = { internalId: 'ACC1|' + D30, date: D30, _group: { accountNumber: 'ACC1', cardNumber: 'CARD1' },
    _raw: { statementDate: D30, docId: 'DOCX', fileName: 'x.pdf' } };
  const blob = await fetchPdf(PDF, { __csrf: 'TOKSTALE00000' }, doc, net);
  assert.ok(blob, 'the retry delivered the document');
  assert.equal(seen.length, 2, 'one refusal, one retry');
  assert.equal(seen[0], 'TOKSTALE00000');
  assert.notEqual(seen[1], 'TOKSTALE00000', 'the retry used a fresh token');
});

// One sync lists BOTH outputs — statements and movements — and each listing used to load the CSRF page and ask
// for the card list again: ~3 s of pure repetition per sync. Both are shared now for the run.
test('listing statements and then movements loads the token and the card list only once', async () => {
  const net = mockNet();
  const stm = await listInventory(resolveOutput(FULL, 'extractos'), { byPath: {}, merged: {} }, net);
  const mov = await listInventory(SRC, { byPath: {}, merged: {} }, net);
  assert.equal(stm.length, 1, 'the statement is listed');
  assert.equal(mov.length, 9, 'the movements are listed');
  assert.equal(net.csrfGets, 1, `one CSRF page load for the whole sync; got ${net.csrfGets}`);
  assert.equal(net.groupPosts, 1, `one card list for the whole sync; got ${net.groupPosts}`);
});

test('a kept token the site no longer accepts (new session) is replaced and the listing still completes', async () => {
  // First sync mints token 0001; then the user logs in again and 0001 dies. The next listing starts from the
  // kept token, gets a 400 on the card list, and must load a fresh one instead of failing the whole sync.
  await listInventory(SRC, { byPath: {}, merged: {} }, mockNet());
  const net = mockNet({ valid: (t) => t !== 'TOK123450001' });
  net.csrfGets = 1; // the new session's page mints 0002 next
  const docs = await listInventory(resolveOutput(FULL, 'extractos'), { byPath: {}, merged: {} }, net);
  assert.equal(docs.length, 1, 'listed with the renewed token');
});
