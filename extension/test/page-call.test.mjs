// api.pageCall — "call the page's own SDK function", described by the source. Some sites sign every API call
// inside their own JavaScript SDK (Alibaba's mtop is one), so the only faithful way in is to let the page's
// SDK make the call. The ENGINE knows nothing about any SDK: the source declares
//   fn         — the global function path(s) to call (the first that exists);
//   args       — the call's argument object, where the string "{payload}" stands for the payload;
//   seed       — where the payload comes from: a request the page itself made, captured by a declared
//                URL pattern (the hook stashes it) — or, for a one-off call, `params` from the item;
//   nudge      — how to make the page fetch if it has not yet (scroll, click a control whose text matches);
//   pagePath / morePath / moreValue — how to page (a field inside the payload, possibly inside stringified
//                JSON layers marked `~`, and the response field saying there is more).
// Two unrelated SDKs go through the same code below. Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.chrome = { scripting: { executeScript: async ({ func, args }) => [{ result: await func(args[0]) }] } };
const { makePageCall } = await import('../src/lib/pagefetch.js');

function fakePage() {
  globalThis.window = globalThis;
  globalThis.document = { scrollingElement: { scrollHeight: 0, clientHeight: 0 }, documentElement: { scrollHeight: 0 }, querySelectorAll: () => [] };
  globalThis.window.scrollTo = () => {};
  globalThis.window.dispatchEvent = () => {};
  globalThis.Event = class { constructor(t) { this.type = t; } };
  delete globalThis.__habeas_seeds;
}

test('list: the seed the page made is re-sent through the page SDK, paging a field inside stringified layers', async () => {
  fakePage();
  const calls = [];
  // An SDK shaped like a signed gateway: lib.gw.request({...}) → response.
  globalThis.lib = { gw: { request: async (a) => {
    calls.push(a);
    const inner = JSON.parse(JSON.parse(a.data.params).data);
    const page = inner.list_body_7.fields.pageIndex;
    return { data: { rows: ['r' + page], more: page < 3 ? 'yes' : 'no' } };
  } } };
  globalThis.__habeas_seeds = { 'demo.order.list': JSON.stringify({ params: JSON.stringify({ data: JSON.stringify({ list_body_7: { fields: { pageIndex: 1 } } }) }) }) };
  const call = makePageCall(1);
  const out = await call({
    fn: ['lib.gw.request', 'gw.request'],
    args: { api: 'demo.order.list', v: '2.0', data: '{payload}', signed: true },
    seed: { key: 'demo.order.list', timeoutMs: 200 },
    pagePath: 'params~.data~.list_body_*.fields.pageIndex', morePath: 'data.more', moreValue: 'yes', startPage: 1, maxPages: 10,
  });
  assert.equal(out.error, undefined);
  assert.deepEqual(out.pages.map((p) => p.data.rows[0]), ['r1', 'r2', 'r3']);
  assert.equal(calls[0].api, 'demo.order.list');
  assert.equal(calls[0].v, '2.0');
  assert.equal(calls[0].signed, true, 'every declared argument is passed through as is');
});

test('a different SDK, a one-off call with params and in-session directives', async () => {
  fakePage();
  let got = null;
  globalThis.App = { api: { invoke: async (a) => { got = a; return { ok: 1 }; } } };
  globalThis.__habeas_seeds = { 'anything': JSON.stringify({ region: 'ES', lang: 'es_ES' }) };
  const out = await makePageCall(1)({
    fn: 'App.api.invoke', args: { method: 'receipt.get', body: '{payload}' },
    data: { orderId: 'O-1', region: '@seed:region', missing: '@seed:nope', tz: '@tz' },
  });
  assert.deepEqual(out.pages, [{ ok: 1 }]);
  assert.equal(got.method, 'receipt.get');
  assert.equal(got.body.orderId, 'O-1');
  assert.equal(got.body.region, 'ES', '@seed:FIELD reads the page\'s own captured payload');
  assert.ok(!('missing' in got.body), 'an unresolved directive is dropped, not sent empty');
  assert.match(got.body.tz, /^GMT[+-]\d{4}$/);
});

test('no SDK at the declared path → a clear error naming it', async () => {
  fakePage();
  delete globalThis.lib;
  const out = await makePageCall(1)({ fn: 'lib.gw.request', args: { data: '{payload}' }, seed: { key: 'k', timeoutMs: 50 } });
  assert.match(out.error, /lib\.gw\.request/);
});

test('no seed captured in time → says so (the page never made the call)', async () => {
  fakePage();
  globalThis.lib = { gw: { request: async () => ({}) } };
  const out = await makePageCall(1)({ fn: 'lib.gw.request', args: { data: '{payload}' }, seed: { key: 'k', timeoutMs: 50 } });
  assert.match(out.error, /no seed/);
});

// The hook side: stash the page's own request under a key taken from its URL, by a rule the SOURCE declares.
// hook.js is a classic content script; its stash function is pure and is evaluated here on its own.
const hookSrc = readFileSync(new URL('../src/content/hook.js', import.meta.url), 'utf8');
const fnSrc = (() => {
  const i = hookSrc.indexOf('function stashSeed(');
  let k = hookSrc.indexOf('{', i), d = 0;
  for (; k < hookSrc.length; k++) { if (hookSrc[k] === '{') d++; else if (hookSrc[k] === '}' && --d === 0) break; }
  return hookSrc.slice(i, k + 1);
})();
const stashSeed = new Function('return ' + fnSrc)();
const RULE = { url: '/h5/(demo\\.[^/]+)/', bodyParam: 'data', queryParam: 'data' };

test('hook: a POST body (form field) is the preferred seed; a later GET does not clobber it', () => {
  const store = {};
  stashSeed([RULE], 'https://gw.example.com/h5/demo.order.list/1.0/?data=' + encodeURIComponent('{"q":1}'), 'GET', null, store);
  assert.equal(store['demo.order.list'], '{"q":1}');
  stashSeed([RULE], 'https://gw.example.com/h5/demo.order.list/1.0/', 'POST', 'data=' + encodeURIComponent('{"page":1}'), store);
  assert.equal(store['demo.order.list'], '{"page":1}');
  stashSeed([RULE], 'https://gw.example.com/h5/demo.order.list/1.0/?data=' + encodeURIComponent('{"q":2}'), 'GET', null, store);
  assert.equal(store['demo.order.list'], '{"page":1}');
});

test('hook: nothing is stashed without a declared rule, or for a URL the rule does not match', () => {
  const store = {};
  stashSeed([], 'https://gw.example.com/h5/demo.order.list/1.0/', 'POST', 'data=%7B%7D', store);
  stashSeed([RULE], 'https://gw.example.com/other/path', 'POST', 'data=%7B%7D', store);
  assert.deepEqual(Object.keys(store), []);
});

test('AliExpress\'s source: hook stash by its rule → its page call, exactly the exchange the engine used to hard-code', async () => {
  fakePage();
  const ali = JSON.parse(readFileSync(new URL('../../sources-repo/sources/aliexpress.json', import.meta.url), 'utf8'));
  const pc = ali.api.pageCall;
  // The page's own pager request, as the SPA sends it: form-encoded data=<json with stringified layers>.
  const inner = { pc_om_list_body_109702: { fields: { pageIndex: 1 } } };
  const pagePayload = { params: JSON.stringify({ data: JSON.stringify(inner) }), shipToCountry: 'ES' };
  const store = {};
  stashSeed([pc.seed.capture], 'https://acs.aliexpress.com/h5/' + pc.seed.key + '/1.0/?t=1', 'POST', 'data=' + encodeURIComponent(JSON.stringify(pagePayload)), store);
  globalThis.__habeas_seeds = store;
  const calls = [];
  globalThis.lib = { mtop: { request: async (a) => {
    calls.push(a);
    const pi = JSON.parse(JSON.parse(a.data.params).data).pc_om_list_body_109702.fields.pageIndex;
    return { data: { data: { pc_om_list_body_109702: { fields: { hasMore: pi < 2 } } } } };
  } } };
  const out = await makePageCall(1)({ ...pc, seed: { ...pc.seed, timeoutMs: 200 } });
  assert.equal(out.error, undefined);
  assert.equal(out.pages.length, 2);
  // What the old engine always sent, now coming from the source: the SDK flags and the api name.
  for (const k of ['H5Request', 'type', 'dataType', 'ecode']) assert.ok(k in calls[0], k + ' comes from the source');
  assert.equal(calls[0].api, 'mtop.aliexpress.trade.buyer.order.list');
  assert.equal(calls[0].type, 'post');
  assert.equal(calls[0].data.shipToCountry, 'ES', 'the page\'s own payload, re-used');
});
