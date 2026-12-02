// auth.tokenFromStorage: the bearer is read FRESH from the page's localStorage on every request (for SPAs
// that keep + rotate it there, e.g. FECI's aphishi-lws_at.t), instead of relying on capturing it from a seen
// request. We verify the injected page-function by running it in-process with a mocked localStorage + fetch.
// All values SYNTHETIC.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// chrome must exist BEFORE lib/ext.js binds it → set the mock, then dynamic-import.
let lastFetch = null;
globalThis.localStorage = { _v: {}, getItem(k) { return k in this._v ? this._v[k] : null; }, setItem(k, v) { this._v[k] = v; } };
globalThis.fetch = async (url, init) => { lastFetch = { url, init }; return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}', arrayBuffer: async () => new ArrayBuffer(0) }; };
globalThis.chrome = { scripting: { executeScript: async ({ func, args }) => [{ result: await func(args[0]) }] } };
const { makePageFetch } = await import('../src/lib/pagefetch.js');

test('reads the bearer from a JSON localStorage field and injects Authorization: Bearer', async () => {
  globalThis.localStorage.setItem('aphishi-lws_at', JSON.stringify({ tt: 0, t: 'eyJHDR.eyPAYLOAD.SIG', u: 'user' }));
  const adapter = { auth: { mode: 'cookie', tokenFromStorage: { key: 'aphishi-lws_at', field: 't', scheme: 'Bearer' } } };
  const pf = makePageFetch(1, adapter);
  const resp = await pf('https://x.test/dashboard/user', { headers: { accept: 'application/json' } });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer eyJHDR.eyPAYLOAD.SIG', 'fresh token injected');
  assert.equal(lastFetch.init.headers.accept, 'application/json', 'existing headers preserved');
  assert.ok(resp.sentHeaders.includes('authorization'), 'the response reports the REAL sent headers for accurate diagnostics');
});

test('a fresh storage token overrides a stale captured one', async () => {
  globalThis.localStorage.setItem('aphishi-lws_at', JSON.stringify({ t: 'FRESH.TOKEN.SIG' }));
  const adapter = { auth: { mode: 'cookie', tokenFromStorage: { key: 'aphishi-lws_at', field: 't', scheme: 'Bearer' } } };
  const pf = makePageFetch(1, adapter);
  await pf('https://x.test/a', { headers: { authorization: 'Bearer STALE.CAPTURED.SIG' } });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer FRESH.TOKEN.SIG');
});

test('a plain (non-JSON) storage value is used as-is; a missing key adds no header', async () => {
  globalThis.localStorage.setItem('rawtok', 'PLAIN-TOKEN-VALUE');
  const pf1 = makePageFetch(1, { auth: { tokenFromStorage: { key: 'rawtok', scheme: 'Bearer' } } });
  await pf1('https://x.test/a', { headers: {} });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer PLAIN-TOKEN-VALUE');

  const pf2 = makePageFetch(1, { auth: { tokenFromStorage: { key: 'absent', field: 't', scheme: 'Bearer' } } });
  await pf2('https://x.test/b', { headers: { accept: 'x' } });
  assert.equal(lastFetch.init.headers.authorization, undefined, 'no token → no header');
});

test('no tokenFromStorage config → requests are untouched', async () => {
  const pf = makePageFetch(1, { auth: { mode: 'cookie' } });
  await pf('https://x.test/a', { headers: { accept: 'y' } });
  assert.equal(lastFetch.init.headers.authorization, undefined);
});

test('auto-detect (no field): finds the ACCESS token in a token object, skipping id/refresh', async () => {
  // A Keycloak/OAuth token set: only the ACCESS token must be sent — not the refresh or id token (Raisin).
  globalThis.localStorage.setItem('auth_token', JSON.stringify({ refresh_token: 'eyJREFRESH.x.y', id_token: 'eyJID.x.y', access_token: 'eyJACCESS.x.y', expires_at: 123 }));
  const adapter = { auth: { mode: 'bearer', tokenFromStorage: { key: 'auth_token', scheme: 'Bearer' } } };
  const pf = makePageFetch(1, adapter);
  await pf('https://x.test/tams/v1/accounts', { headers: { accept: 'application/json' } });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer eyJACCESS.x.y', 'the access token is injected, not refresh/id');
});

test('auto-detect: keycloak-js shape ({token, refreshToken, idToken}) → token', async () => {
  globalThis.localStorage.setItem('auth_token', JSON.stringify({ token: 'eyJKC.a.b', refreshToken: 'eyJRT.a.b', idToken: 'eyJIDT.a.b' }));
  const pf = makePageFetch(1, { auth: { tokenFromStorage: { key: 'auth_token', scheme: 'Bearer' } } });
  await pf('https://x.test/a', { headers: {} });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer eyJKC.a.b');
});

test('auto-detect: a non-JWT token object adds no header (never sends a non-token)', async () => {
  globalThis.localStorage.setItem('auth_token', JSON.stringify({ session_id: 'abc-123', expires_at: 9 }));
  const pf = makePageFetch(1, { auth: { tokenFromStorage: { key: 'auth_token', scheme: 'Bearer' } } });
  await pf('https://x.test/a', { headers: { accept: 'z' } });
  assert.equal(lastFetch.init.headers.authorization, undefined);
});

test('storage:"session" reads the bearer from sessionStorage, not localStorage', async () => {
  // Some SPAs keep a short-lived access token in sessionStorage (WiZink's new site: a plain opaque value that
  // lives two minutes and that the app replaces on every refresh). The fresh value must come from THERE.
  globalThis.sessionStorage = { _v: {}, getItem(k) { return k in this._v ? this._v[k] : null; }, setItem(k, v) { this._v[k] = v; } };
  globalThis.sessionStorage.setItem('access_token', '00000000-aaaa-bbbb-cccc-000000000001');
  globalThis.localStorage.setItem('access_token', 'WRONG-LOCAL-VALUE');
  const pf = makePageFetch(1, { auth: { tokenFromStorage: { key: 'access_token', storage: 'session', scheme: 'Bearer' } } });
  await pf('https://x.test/app/me/cards/details', { headers: { accept: 'application/json' } });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer 00000000-aaaa-bbbb-cccc-000000000001');
});

test('storage defaults to localStorage', async () => {
  globalThis.localStorage.setItem('tok_default', 'LOCAL-ONE');
  const pf = makePageFetch(1, { auth: { tokenFromStorage: { key: 'tok_default', scheme: 'Bearer' } } });
  await pf('https://x.test/a', { headers: {} });
  assert.equal(lastFetch.init.headers.authorization, 'Bearer LOCAL-ONE');
});
