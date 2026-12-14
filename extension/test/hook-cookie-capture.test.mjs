// A webmail signed in by cookies (Gmail) sends no Authorization: its session is the companion headers its page
// adds (x-gmail-btai, x-framework-xsrf-token). The in-page hook must copy THOSE, on the declared paths only, so a
// capture never depends on the background's request observer (which sleeps with the service worker).
// Synthetic values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadHook(host) {
  const posted = [], listeners = [];
  const win = {
    location: { hostname: host, href: `https://${host}/mail/u/0/` },
    addEventListener: (t, f) => { if (t === 'message') listeners.push(f); },
    postMessage: (d) => { posted.push(d); for (const f of listeners) f({ source: win, data: d }); },
    fetch: async () => ({ ok: true }),
  };
  win.window = win;
  function XHR() {} XHR.prototype.open = function () {}; XHR.prototype.setRequestHeader = function () {}; XHR.prototype.send = function () {};
  win.XMLHttpRequest = XHR;
  const document = { addEventListener: () => {}, readyState: 'complete', documentElement: {} };
  win.document = document;
  const ctx = vm.createContext({ window: win, document, XMLHttpRequest: XHR, location: win.location, URL, URLSearchParams, Headers: globalThis.Headers, setTimeout, clearTimeout, console, JSON, Promise });
  vm.runInContext(readFileSync(new URL('../src/content/hook.js', import.meta.url), 'utf8'), ctx);
  return { win, posted, auth: () => posted.filter((p) => p.type === 'auth') };
}
const cookieCfg = { __habeas: true, type: 'config', hosts: [], context: [], tokenMatch: [], replay: [], seeds: [],
  cookie: [{ paths: ['/sync/u/'], replay: ['x-gmail-btai', 'x-framework-xsrf-token'] }] };
const H = { 'x-gmail-btai': 'synthetic-btai', 'x-framework-xsrf-token': 'synthetic-xsrf', 'content-type': 'application/json' };

test('cookie-session webmail: the declared headers are captured from the page on its declared paths', () => {
  const h = loadHook('mail.google.com');
  h.win.postMessage(cookieCfg);
  h.win.fetch('https://mail.google.com/sync/u/0/i/bv', { method: 'POST', headers: H });
  const a = h.auth();
  assert.equal(a.length, 1);
  assert.equal(a[0].path, '/sync/u/0/i/bv');
  assert.deepEqual({ ...a[0].headers }, { 'x-gmail-btai': 'synthetic-btai', 'x-framework-xsrf-token': 'synthetic-xsrf' }, 'only the declared headers');
});

test('cookie-session webmail: nothing off the declared paths, nothing without the config, nothing partial', () => {
  const h = loadHook('mail.google.com');
  h.win.fetch('https://mail.google.com/sync/u/0/i/bv', { method: 'POST', headers: H });
  assert.equal(h.auth().length, 0, 'no config → nothing (as before)');
  h.win.postMessage(cookieCfg);
  h.win.fetch('https://mail.google.com/accounts/login', { method: 'POST', headers: H });
  assert.equal(h.auth().length, 0, 'not on a declared path (never the login flow)');
  h.win.fetch('https://mail.google.com/sync/u/0/i/bv', { method: 'POST', headers: { 'x-gmail-btai': 'only-one' } });
  assert.equal(h.auth().length, 0, 'every declared header must be there');
});
