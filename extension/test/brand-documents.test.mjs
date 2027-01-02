// A source of several countries (Amazon) must fetch its documents in the country the user is in. From 2026-07-23 to
// 0.11.6 every invoice outside amazon.com was refused by our own same-domain guard: it compared the invoice link with
// the source's `domain` (amazon.com) instead of the country in use. The orders kept arriving, so nobody was told.
// All data here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchPdf } from '../src/runtime/inventory.js';
import { withBrandHost } from '../src/lib/pagefetch.js';
import { toRecords } from '../src/sinks/format.js';
import { documentFailed } from '../src/lib/docguard.js';

const PACED = JSON.parse(readFileSync(new URL('../../sources-repo/sources/amazon.json', import.meta.url), 'utf8'));
const AMAZON = { ...PACED, throttle: { minMs: 0 } }; // its pauses have their own test; elsewhere they only slow the suite
const AUTH = { merged: {}, byPath: {} };
const DOC = { internalId: '111-2222222-3333333' };
const LINK = '/documents/download/aaaa1111-bbbb-2222-cccc-333344445555/invoice.pdf';
function site(href = LINK) {
  const asked = [];
  const net = async (url) => {
    asked.push(new URL(url).host);
    return url.includes('/invoice/popover')
      ? { ok: true, status: 200, text: async () => `<a class="a-link-normal" href="${href}">Factura</a>` }
      : { ok: true, status: 200, text: async () => '', blob: async () => new Blob(['%PDF-1.4 fake']) };
  };
  return { net, asked };
}

test('the invoice downloads in every country the source declares', async () => {
  for (const d of AMAZON.domains) {
    const { net, asked } = site();
    const blob = await fetchPdf(withBrandHost(AMAZON, null, { brandDomain: d }), AUTH, DOC, net);
    assert.ok((await blob.text()).startsWith('%PDF'), d);
    assert.deepEqual([...new Set(asked)], ['www.' + d], 'every request stays in that country');
  }
});

test('without a pinned country, the one of the open tab counts', async () => {
  const { net } = site();
  await fetchPdf(withBrandHost(AMAZON, { origin: 'https://www.amazon.de' }, {}), AUTH, DOC, net);
});

test('the guard stays closed: neither another site nor another country of the same brand', async () => {
  const wide = JSON.parse(JSON.stringify(AMAZON));
  wide.api.pdf.resolve.linkMatch = 'href="([^"]+)"';
  const es = withBrandHost(wide, null, { brandDomain: 'amazon.es' });
  for (const href of ['https://evil.example/invoice.pdf', 'https://www.amazon.com/invoice.pdf', 'https://amazon.es.evil.example/invoice.pdf']) {
    await assert.rejects(() => fetchPdf(es, AUTH, DOC, site(href).net), /host not allowed/, href);
  }
  // A host the source does not declare never becomes the boundary.
  const odd = { ...wide, api: { ...wide.api, host: 'https://www.evil.example' } };
  await assert.rejects(() => fetchPdf(odd, AUTH, DOC, site('https://www.evil.example/invoice.pdf').net), /host not allowed/);
});

test('`pdf` says whether a document was saved, not whether any file was', () => {
  const docs = ['data', 'doc', 'kept', 'keptjson', 'none'].map((internalId) => ({ internalId, record: { internalId } }));
  const files = new Map([
    ['data', [{ kind: 'data', ext: 'json' }]],
    ['doc', [{ kind: 'data', ext: 'json' }, { kind: 'document', ext: 'pdf' }]],
    ['kept', [{ ext: 'pdf' }]], // read back from a destination: no kind
    ['keptjson', [{ ext: 'json' }]],
  ]);
  const flag = (o) => toRecords(docs, files, o).map((r) => r.pdf);
  assert.deepEqual(flag(), [false, true, true, false, false]);
  assert.deepEqual(flag({ normalize: true }), [false, true, true, false, false]);
});

test('a document that should have come and did not is told apart from one that does not exist', () => {
  const yes = ['document URL host not allowed: www.shop.example', 'pdf 500 oops', 'resolve 403 ', 'Failed to fetch'];
  const no = ['no document for this item', 'no document for this source', 'no PDF for this source', 'pdf 404 ', 'pdf 406 Not Acceptable', 'resolve 410 ', 'pdf 400 (no longer available from the site) x'];
  for (const m of yes) assert.equal(documentFailed(new Error(m)), true, m);
  for (const m of no) assert.equal(documentFailed(new Error(m)), false, m);
  assert.equal(documentFailed(Object.assign(new Error('timed out'), { timeout: true })), false, 'owed and reported on its own');
});

// The background cannot be loaded here (it starts on import), so its wiring is checked on the source.
const bg = readFileSync(new URL('../src/background.js', import.meta.url), 'utf8');
const cut = (a, b) => bg.slice(bg.indexOf(a), bg.indexOf(b));
test('a run tells the user how many documents failed', () => {
  const run = cut('async function runRoute(', '// ---- Download planner');
  assert.match(run, /if \(k\.kind === 'document' && !timedOut && documentFailed\(e\)\) failedDocs\+\+;/);
  assert.match(run, /if \(failedDocs\)[\s\S]{0,300}err_docs_failed/);
  const send = cut('async function sendStoredDocs(', 'async function runRoute(');
  assert.match(send, /documentFailed\(e\)\) failedDocs\+\+;/);
  assert.match(send, /if \(failedDocs \|\| unasked\)[\s\S]{0,300}err_docs_failed/);
});

test('re-downloading from the archive asks the right country from the first document on', () => {
  const send = cut('async function sendStoredDocs(', 'async function runRoute(');
  const pin = send.indexOf('adapter = withBrandHost(adapter, null, ds)');
  assert.ok(pin > 0 && pin < send.indexOf('resolveOutput('), 'a pinned country is set before anything is resolved');
  assert.match(send, /const nf = await ensureNet\(\);[\s\S]{0,400}fetchArtifact\(resolveOutput\(adapter,/, 'resolved again once the tab is known');
});

test('the classic window also sends from the country in use', () => {
  const pop = readFileSync(new URL('../src/ui/popup.js', import.meta.url), 'utf8');
  const send = pop.slice(pop.indexOf('async function onSend()'));
  assert.match(send, /adapter = withBrandHost\(adapter, net, ds\)/);
});

test('Amazon is asked with a pause between requests, documents included', async () => {
  const at = [];
  const { net } = site();
  await fetchPdf(withBrandHost(PACED, null, { brandDomain: 'amazon.es' }), AUTH, DOC, async (u, i) => { at.push(Date.now()); return net(u, i); });
  assert.equal(at.length, 2);
  assert.ok(at[1] - at[0] >= 750, `the invoice waited ${at[1] - at[0]} ms after its page`);
});
