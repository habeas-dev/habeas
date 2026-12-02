// api.jose — speak a site's encrypted API exactly as its own web app does, so Habeas's requests are
// indistinguishable from the page's. The ENGINE knows only generic, standard pieces: compact JWE with
// alg "dir" + AES-GCM, keys read from Web Storage or from a captured header (or minted from random bytes),
// a key combination (xor), and header templates. WHICH keys, HOW they combine and WHAT the requests carry is
// the SOURCE's description — here a scheme shaped like WiZink's: a SERVER key cached by the app in
// localStorage, XOR a per-page CLIENT key that travels in clear in a `Request-Key` header.
// Every key and value here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

const subtle = (globalThis.crypto || webcrypto).subtle;
const b64 = (u8) => Buffer.from(u8).toString('base64');
const b64u = (u8) => Buffer.from(u8).toString('base64url');
const SERVER_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255);
const CLIENT_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i < 16 ? (i * 13 + 1) & 255 : 0)); // uuid bytes + zero pad, like the app
const mix = (a, b) => Uint8Array.from({ length: 32 }, (_, i) => a[i % a.length] ^ b[i % b.length]);

async function jweEncrypt(keyBytes, plaintext, cty = 'application/json') {
  const header = b64u(Buffer.from(JSON.stringify({ alg: 'dir', enc: 'A256GCM', cty })));
  const iv = Uint8Array.from({ length: 12 }, (_, i) => i + 1);
  const key = await subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const out = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(header) }, key, plaintext));
  return [header, '', b64u(iv), b64u(out.slice(0, -16)), b64u(out.slice(-16))].join('.');
}
async function jweDecrypt(keyBytes, jwe) {
  const [h, , iv, ct, tag] = jwe.split('.');
  const key = await subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const data = Buffer.concat([Buffer.from(ct, 'base64url'), Buffer.from(tag, 'base64url')]);
  return { header: JSON.parse(Buffer.from(h, 'base64url').toString()), plaintext: new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(iv, 'base64url'), additionalData: new TextEncoder().encode(h) }, key, data)) };
}

// The page: the app's own storage (server key cached as base64 JSON, like WiZink's `wz` blob) and a server
// that answers in JWE under whatever Request-Key the request carried.
const mkStore = () => ({ _v: {}, getItem(k) { return k in this._v ? this._v[k] : null; }, setItem(k, v) { this._v[k] = v; } });
globalThis.localStorage = mkStore();
globalThis.sessionStorage = mkStore();
globalThis.localStorage.setItem('wz', Buffer.from(JSON.stringify({ other: 1, enc: { algorithm: 'AES', key: b64(SERVER_KEY) } })).toString('base64'));
globalThis.sessionStorage.setItem('access_token', 'demo-access-token');
let seen = [];
let serverBody = (url) => ({ ok: true, url });
globalThis.fetch = async (url, init) => {
  const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const rk = Uint8Array.from(Buffer.from(h['request-key'] || '', 'base64'));
  const key = mix(SERVER_KEY, rk);
  const req = { url, headers: h, body: init.body ? await jweDecrypt(key, init.body) : null };
  seen.push(req);
  const payload = serverBody(url);
  const bytes = payload instanceof Uint8Array ? payload : new TextEncoder().encode(JSON.stringify(payload));
  const text = await jweEncrypt(key, bytes);
  const status = url.includes('/missing') ? 404 : 200;
  return { ok: status < 400, status, headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/jose' : null) }, text: async () => text, arrayBuffer: async () => new TextEncoder().encode(text).buffer };
};
globalThis.chrome = { scripting: { executeScript: async ({ func, args }) => [{ result: await func(args[0]) }] } };
const { makePageFetch } = await import('../src/lib/pagefetch.js');

const JOSE = {
  enc: 'A256GCM',
  keys: {
    server: { storage: 'local', key: 'wz', decode: 'base64json', field: 'enc.key', encoding: 'base64' },
    client: { header: 'request-key', encoding: 'base64', generate: { random: 16, uuid: 4, padTo: 32 } },
  },
  contentKey: { xor: ['server', 'client'], length: 32 },
  headers: { 'request-key': '{key.client}', 'content-type': ['application/jose', '{original.content-type}'], accept: 'application/jose, application/json' },
  bodyHeader: { alg: 'dir', enc: 'A256GCM', cty: '{original.content-type|application/json}' },
};
const ADAPTER = {
  api: { jose: JOSE },
  auth: { tokenFromStorage: { key: 'access_token', storage: 'session', scheme: 'Bearer' } },
};

test('a GET goes out exactly like the app\'s: the captured Request-Key, JOSE content type and accept, fresh bearer', async () => {
  seen = [];
  serverBody = () => ({ cards: [{ id: 'c1' }] });
  const pf = makePageFetch(1, ADAPTER);
  const r = await pf('https://api.example.test/app/me/cards/details', { headers: { accept: 'application/json', channelversion: '9.9.9', 'request-key': b64(CLIENT_KEY) } });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { cards: [{ id: 'c1' }] }, 'the JWE response is decrypted');
  const h = seen[0].headers;
  assert.equal(h['request-key'], b64(CLIENT_KEY), 'reuses the key the app is already using in this page');
  assert.equal(h['content-type'], 'application/jose');
  assert.equal(h.accept, 'application/jose, application/json');
  assert.equal(h.channelversion, '9.9.9');
  assert.equal(h.authorization, 'Bearer demo-access-token');
  assert.equal(seen[0].body, null, 'a GET has no body, as in the app');
});

test('without a captured Request-Key one is minted the app\'s way (16 random bytes + 16 zero bytes) and kept for the session', async () => {
  seen = [];
  serverBody = () => ({ ok: 1 });
  const pf = makePageFetch(1, ADAPTER);
  await pf('https://api.example.test/a', { headers: {} });
  await pf('https://api.example.test/b', { headers: {} });
  const k1 = Buffer.from(seen[0].headers['request-key'], 'base64'), k2 = Buffer.from(seen[1].headers['request-key'], 'base64');
  assert.equal(k1.length, 32);
  assert.ok(k1.subarray(16).every((b) => b === 0), 'second half zero-padded like the app');
  assert.ok(!k1.subarray(0, 16).every((b) => b === 0));
  assert.deepEqual(k1, k2, 'one key per page session, not one per request');
});

test('a binary download (statement PDF) is decrypted to its raw bytes', async () => {
  const pdf = new TextEncoder().encode('%PDF-1.4 demo bytes');
  serverBody = () => pdf;
  const pf = makePageFetch(1, ADAPTER);
  const r = await pf('https://api.example.test/app/me/cards/c1/statements/download?date=2026-01-01', { headers: { 'request-key': b64(CLIENT_KEY) }, wantBlob: true });
  const blob = await r.blob();
  assert.equal(new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer())), '%PDF-1.4 demo bytes');
});

test('a request body is sent as JWE too, with the original content type in the header and in cty', async () => {
  seen = [];
  serverBody = () => ({ ok: 1 });
  const pf = makePageFetch(1, ADAPTER);
  await pf('https://api.example.test/app/me/x', { method: 'POST', headers: { 'request-key': b64(CLIENT_KEY), 'content-type': 'application/json' }, body: '{"a":1}' });
  assert.equal(seen[0].headers['content-type'], 'application/jose, application/json');
  assert.equal(seen[0].body.header.cty, 'application/json');
  assert.deepEqual(Object.keys(seen[0].body.header), ['alg', 'enc', 'cty'], 'same header member order as the app');
  assert.equal(new TextDecoder().decode(seen[0].body.plaintext), '{"a":1}');
});

test('an error answer is decrypted as well, so the diagnostic shows the real message', async () => {
  serverBody = () => ({ code: 'demo.not.found' });
  const pf = makePageFetch(1, ADAPTER);
  const r = await pf('https://api.example.test/missing', { headers: { 'request-key': b64(CLIENT_KEY) } });
  assert.equal(r.status, 404);
  assert.match(await r.text(), /demo\.not\.found/);
});

test('no api.jose → nothing changes', async () => {
  seen = [];
  serverBody = () => ({ plain: true });
  const pf = makePageFetch(1, { auth: {} });
  await pf('https://api.example.test/plain', { headers: { accept: 'application/json' } });
  assert.equal(seen[0].headers['content-type'], undefined);
  assert.equal(seen[0].headers.accept, 'application/json');
});

test('validation: api.jose describes its keys, how they combine and the cipher', async () => {
  const { validateAdapter } = await import('../src/adapters/validate.js');
  const base = { id: 'demo', name: 'Demo', service: 'demo', match: ['https://www.example.com/*'], schema: 'transaction@1', categories: ['card'], fields: { internalId: 'id', date: 'date' },
    auth: { mode: 'bearer', replayHeaders: ['authorization'] }, api: { host: 'https://api.example.com', list: { path: '/l', itemsPath: 'items' } } };
  const v = (jose) => validateAdapter({ ...base, api: { ...base.api, jose } });
  assert.ok(v(JOSE).ok, JSON.stringify(v(JOSE).errors));
  assert.equal(v({ ...JOSE, enc: 'A256CBC-HS512' }).ok, false, 'only the AES-GCM encs the engine implements');
  assert.equal(v({ ...JOSE, keys: { ...JOSE.keys, server: { storage: 'cookie', key: 'wz' } } }).ok, false);
  assert.equal(v({ ...JOSE, keys: { ...JOSE.keys, server: { key: 'wz', decode: 'rot13' } } }).ok, false);
  assert.equal(v({ ...JOSE, contentKey: { xor: ['server', 'nope'] } }).ok, false, 'a combination can only name declared keys');
  assert.equal(v({ ...JOSE, keys: { only: { header: 'x' } }, contentKey: { key: 'only' } }).ok, true, 'a single key used as is');
});

test('another scheme, same engine: one key straight from sessionStorage, no client key, a custom header', async () => {
  seen = [];
  const SINGLE = Uint8Array.from({ length: 16 }, (_, i) => i + 100);
  globalThis.sessionStorage.setItem('k128', b64(SINGLE));
  serverBody = () => ({ other: true });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const key = SINGLE;
    seen.push({ url, headers: Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v])) });
    const text = await jweEncrypt(key, new TextEncoder().encode(JSON.stringify({ other: true })));
    return { ok: true, status: 200, headers: { get: () => 'application/jose' }, text: async () => text };
  };
  try {
    const pf = makePageFetch(1, { api: { jose: { enc: 'A128GCM', keys: { k: { storage: 'session', key: 'k128', encoding: 'base64' } }, contentKey: { key: 'k' }, headers: { 'x-enc': 'jwe' } } } });
    const r = await pf('https://api.example.test/o', { headers: {} });
    assert.deepEqual(await r.json(), { other: true });
    assert.equal(seen[0].headers['x-enc'], 'jwe');
    assert.equal(seen[0].headers['request-key'], undefined, 'nothing WiZink-shaped leaks into another scheme');
  } finally { globalThis.fetch = realFetch; }
});

test('a key can list alternatives: what the app cached, else ask the site for it — once per run, like the app', async () => {
  // After a login without a page reload, an app may hold its server key only in memory; it fetches it from
  // the site when it has none cached. The source declares both places, in order.
  const saved = globalThis.localStorage.getItem('wz');
  globalThis.localStorage.setItem('wz', Buffer.from(JSON.stringify({ other: 1 })).toString('base64')); // nothing cached
  const realFetch = globalThis.fetch;
  let keyFetches = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/app/sec/jwe')) { keyFetches++; return { ok: true, status: 200, headers: { get: () => 'application/octet-stream' }, text: async () => JSON.stringify({ algorithm: 'AES', key: b64(SERVER_KEY) }) }; }
    return realFetch(url, init);
  };
  try {
    seen = [];
    serverBody = () => ({ fine: true });
    const spec = { ...JOSE, keys: { ...JOSE.keys, server: [JOSE.keys.server, { request: { path: '/app/sec/jwe', field: 'key' }, encoding: 'base64' }] } };
    const pf = makePageFetch(1, { api: { host: 'https://api.example.test', jose: spec }, auth: ADAPTER.auth });
    const r1 = await pf('https://api.example.test/app/me/a', { headers: { 'request-key': b64(CLIENT_KEY) } });
    const r2 = await pf('https://api.example.test/app/me/b', { headers: { 'request-key': b64(CLIENT_KEY) } });
    assert.deepEqual(await r1.json(), { fine: true });
    assert.deepEqual(await r2.json(), { fine: true });
    assert.equal(keyFetches, 1, 'the key is asked for once, then reused');
  } finally { globalThis.fetch = realFetch; globalThis.localStorage.setItem('wz', saved); }
});

test('validation: a requested key must stay on the source\'s own site', async () => {
  const { validateAdapter } = await import('../src/adapters/validate.js');
  const base = { id: 'demo', name: 'Demo', service: 'demo', match: ['https://www.example.com/*'], schema: 'transaction@1', categories: ['card'], fields: { internalId: 'id', date: 'date' },
    auth: { mode: 'bearer', replayHeaders: ['authorization'] }, api: { host: 'https://api.example.com', list: { path: '/l', itemsPath: 'items' } } };
  const withKey = (k) => validateAdapter({ ...base, api: { ...base.api, jose: { ...JOSE, keys: { ...JOSE.keys, server: k } } } });
  assert.ok(withKey([JOSE.keys.server, { request: { path: '/sec/jwe', field: 'key' } }]).ok);
  assert.equal(withKey({ request: { path: 'https://evil.example.net/k', field: 'key' } }).ok, false);
});
