// Fetch FROM the target site's own page context (a tab on the site) instead of from an
// extension page. This is the core of the "in-session" thesis: a request made inside the site's
// tab inherits the user's full session — cookies, cf_clearance, and the browser's TLS/header
// fingerprint — so Cloudflare/Akamai let it through. A fetch from a chrome-extension:// page looks
// different and gets challenged (HTTP 403 "Just a moment…").
import { chrome } from './ext.js';

// Returns a fetch-like function bound to a tab, yielding a minimal Response ({ ok, status, text,
// json, blob }). Binary bodies (PDFs) are marshalled as base64 across the executeScript boundary.
// A page-context WebSocket lister. Some services (Trade Republic) expose transactions ONLY over a WS API
// (wss://…): the SPA opens a socket, sends `connect <ver> {…}`, subscribes with `sub <id> {type,…}`, and the
// server streams back `<id> A {payload}` frames ending in `<id> C`. Run entirely in the site's tab (via
// executeScript) so the session cookie + anti-bot token ride the handshake — no token replay needed.
// Phase 1 paginates the list (follow the `after` cursor). Phase 2 (optional `cfg.detail`) then subscribes
// per item for its detail (Trade Republic's timelineDetailV2 — the asset, quantity × price, fees, docs)
// and attaches it to the item, so the mapped record carries the full detail. Returns the flat items array.
// The WebSocket exchange itself, as ONE implementation used in two places. It is deliberately
// self-contained — it touches only its argument and globals that exist in a page and in the extension
// alike (WebSocket, setTimeout, JSON) — because chrome.scripting.executeScript serializes a function to
// inject it, and because the Firefox fallback below has to run the very same exchange outside the page.
// Don't close over anything here: it would work in the background and silently do nothing when injected.
export function wsSession(c) {
  return new Promise((resolve) => {
  const get = (o, p) => (p ? String(p).split('.').reduce((x, k) => (x == null ? x : x[k]), o) : o);
  const P = c.protocol;
  if (!P || !P.subscribe || !P.frame || !P.kinds) return resolve({ items: [], error: 'api.ws.protocol is not described by this source (update the source)' });
  const fill = (t, v) => String(t).replace(/\{(\w+)\}/g, (_, k) => (v[k] == null ? '' : String(v[k])));
  const isKind = (list, k) => Array.isArray(list) && list.map(String).includes(String(k));
  const skip = (d) => !!P.skip && d && typeof d === 'object' && (P.skip.has || []).every((k) => k in d) && !(P.skip.lacks || []).some((k) => k in d);
  const parse = (s) => {
    const F = P.frame;
    if (F.json) { let o; try { o = JSON.parse(s); } catch (e) { return null; } return o && typeof o === 'object' ? { id: get(o, F.id), kind: get(o, F.kind), body: get(o, F.body) } : null; }
    const m = s.match(new RegExp(F.re));
    if (!m) return null;
    let body = m[F.body];
    if (body != null && body !== '') { try { body = JSON.parse(body); } catch (e) { return null; } } else body = null;
    return { id: m[F.id], kind: m[F.kind], body };
  };
  const items = []; let subId = 1, ready = false, done = false;
  const pending = new Map(); // subId → callback(dataObj)
  let ws; try { ws = new WebSocket(c.url); } catch (e) { return resolve({ items: [], error: String(e) }); }
  const finish = (extra) => { if (done) return; done = true; clearTimeout(to); try { ws.close(); } catch (e) {} resolve({ items, ...(extra || {}) }); };
  const to = setTimeout(() => finish({ timeout: true }), c.timeoutMs || 60000);
  const send = (payload, cb) => { const id = ++subId; pending.set(id, cb); try { ws.send(fill(P.subscribe, { id, payload: JSON.stringify(payload) })); } catch (e) { finish({ error: 'send' }); } };
  const start = () => { if (ready) return; ready = true; listPage(); };
  ws.onopen = () => {
    if (P.connect) { try { ws.send(fill(P.connect, { ...c, connect: JSON.stringify(c.connect || {}) })); } catch (e) { return finish({ error: 'send connect' }); } }
    if (!P.ready || !P.ready.firstFrame) start();
  };
  ws.onmessage = (ev) => {
    const s = String(ev.data);
    if (!ready) { start(); return; } // the protocol's readiness signal: its first frame (a connect ack)
    const f = parse(s);
    if (!f || f.id == null) return;
    const id = +f.id;
    if (isKind(P.kinds.data, f.kind) && f.body != null) {
      if (skip(f.body)) return;              // status noise the protocol declares, keep waiting for data
      const cb = pending.get(id); if (!cb) return;
      pending.delete(id); if (P.unsubscribe) { try { ws.send(fill(P.unsubscribe, { id })); } catch (e) {} }
      cb(f.body);
    } else if (isKind(P.kinds.error, f.kind)) { const cb = pending.get(id); pending.delete(id); if (cb) cb(null); }
  };
  ws.onerror = () => finish({ error: 'ws error' });
  ws.onclose = () => finish({ closed: true });
  // Phase 1: page the list by its cursor (the parameter it is sent back in is the source's).
  let pages = 0;
  const listPage = (after) => send({ type: c.sub.type, ...(c.sub.extra || {}), ...(after && c.cursorParam ? { [c.cursorParam]: after } : {}) }, (d) => {
    if (!d) return finish({ error: 'sub failed' });
    for (const it of (get(d, c.itemsPath) || [])) items.push(it);
    const next = c.cursorPath && c.cursorParam ? get(d, c.cursorPath) : null;
    if (next && ++pages < (c.maxPages || 100)) listPage(next);
    else phase2();
  });
  // Phase 2: enrich each item with its detail subscription (optional).
  const phase2 = () => {
    if (!c.detail || !items.length) return finish();
    let i = 0;
    const nextDetail = () => {
      if (i >= items.length || i >= (c.detail.max || 2000)) return finish();
      const it = items[i++];
      const detId = get(it, c.detail.idField || 'id');
      if (detId == null || detId === '') return nextDetail();
      send({ type: c.detail.subType, [c.detail.idParam || 'id']: detId }, (d) => { if (d) it[c.detail.attachAs || 'detail'] = d; nextDetail(); });
    };
    nextDetail();
  };
  });
}

// Firefox refuses to open this socket inside the page: the page's own CSP (connect-src) applies to a script
// an extension injects — MAIN world and ISOLATED alike — so the constructor throws NS_ERROR_CONTENT_BLOCKED
// before any handshake. Chrome exempts injected scripts from the page CSP, which is why the same source
// works there. Measured against Firefox 153.
// Firefox-only, and detected by a Firefox-only API rather than by sniffing a user agent.
export function isFirefox() {
  try { return typeof browser !== 'undefined' && !!(browser.runtime && browser.runtime.getBrowserInfo); } catch (e) { return false; }
}

export function isContentBlocked(err) {
  return /NS_ERROR_CONTENT_BLOCKED|The load for this content was blocked/i.test(String(err || ''));
}

// Try the page first — that is what works today, and a handshake made inside the tab carries the session
// most faithfully. Fall back to the extension's own context ONLY when the page refused to open the socket
// at all. Any other failure is a real one and is reported as such: quietly changing context on an auth
// error or a rejected subscription would hide it.
export function wsWithFallback(pageWs, bgWs) {
  return async (cfg) => {
    const out = (await pageWs(cfg)) || { items: [] };
    if (!isContentBlocked(out.error)) return out;
    const alt = (await bgWs(cfg)) || { items: [] };
    if (alt.error) return { ...alt, error: out.error + ' — and outside the page: ' + alt.error };
    return { ...alt, viaBackground: true };
  };
}

// The Chrome path, kept EXACTLY as it shipped and as it works: the protocol injected as an inline arrow.
// Not refactored to share wsSession() below, deliberately — the Firefox problem must not be able to change
// what Chrome does, and I cannot test a change to this against the real service. ws-fallback.test.mjs pins
// the two bodies as identical so they cannot drift apart in silence.
export function makePageWs(tabId) {
  return async (cfg) => {
    let out;
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', args: [cfg],
        func: (c) => new Promise((resolve) => {
          const get = (o, p) => (p ? String(p).split('.').reduce((x, k) => (x == null ? x : x[k]), o) : o);
          const P = c.protocol;
          if (!P || !P.subscribe || !P.frame || !P.kinds) return resolve({ items: [], error: 'api.ws.protocol is not described by this source (update the source)' });
          const fill = (t, v) => String(t).replace(/\{(\w+)\}/g, (_, k) => (v[k] == null ? '' : String(v[k])));
          const isKind = (list, k) => Array.isArray(list) && list.map(String).includes(String(k));
          const skip = (d) => !!P.skip && d && typeof d === 'object' && (P.skip.has || []).every((k) => k in d) && !(P.skip.lacks || []).some((k) => k in d);
          const parse = (s) => {
            const F = P.frame;
            if (F.json) { let o; try { o = JSON.parse(s); } catch (e) { return null; } return o && typeof o === 'object' ? { id: get(o, F.id), kind: get(o, F.kind), body: get(o, F.body) } : null; }
            const m = s.match(new RegExp(F.re));
            if (!m) return null;
            let body = m[F.body];
            if (body != null && body !== '') { try { body = JSON.parse(body); } catch (e) { return null; } } else body = null;
            return { id: m[F.id], kind: m[F.kind], body };
          };
          const items = []; let subId = 1, ready = false, done = false;
          const pending = new Map(); // subId → callback(dataObj)
          let ws; try { ws = new WebSocket(c.url); } catch (e) { return resolve({ items: [], error: String(e) }); }
          const finish = (extra) => { if (done) return; done = true; clearTimeout(to); try { ws.close(); } catch (e) {} resolve({ items, ...(extra || {}) }); };
          const to = setTimeout(() => finish({ timeout: true }), c.timeoutMs || 60000);
          const send = (payload, cb) => { const id = ++subId; pending.set(id, cb); try { ws.send(fill(P.subscribe, { id, payload: JSON.stringify(payload) })); } catch (e) { finish({ error: 'send' }); } };
          const start = () => { if (ready) return; ready = true; listPage(); };
          ws.onopen = () => {
            if (P.connect) { try { ws.send(fill(P.connect, { ...c, connect: JSON.stringify(c.connect || {}) })); } catch (e) { return finish({ error: 'send connect' }); } }
            if (!P.ready || !P.ready.firstFrame) start();
          };
          ws.onmessage = (ev) => {
            const s = String(ev.data);
            if (!ready) { start(); return; } // the protocol's readiness signal: its first frame (a connect ack)
            const f = parse(s);
            if (!f || f.id == null) return;
            const id = +f.id;
            if (isKind(P.kinds.data, f.kind) && f.body != null) {
              if (skip(f.body)) return;              // status noise the protocol declares, keep waiting for data
              const cb = pending.get(id); if (!cb) return;
              pending.delete(id); if (P.unsubscribe) { try { ws.send(fill(P.unsubscribe, { id })); } catch (e) {} }
              cb(f.body);
            } else if (isKind(P.kinds.error, f.kind)) { const cb = pending.get(id); pending.delete(id); if (cb) cb(null); }
          };
          ws.onerror = () => finish({ error: 'ws error' });
          ws.onclose = () => finish({ closed: true });
          // Phase 1: page the list by its cursor (the parameter it is sent back in is the source's).
          let pages = 0;
          const listPage = (after) => send({ type: c.sub.type, ...(c.sub.extra || {}), ...(after && c.cursorParam ? { [c.cursorParam]: after } : {}) }, (d) => {
            if (!d) return finish({ error: 'sub failed' });
            for (const it of (get(d, c.itemsPath) || [])) items.push(it);
            const next = c.cursorPath && c.cursorParam ? get(d, c.cursorPath) : null;
            if (next && ++pages < (c.maxPages || 100)) listPage(next);
            else phase2();
          });
          // Phase 2: enrich each item with its detail subscription (optional).
          const phase2 = () => {
            if (!c.detail || !items.length) return finish();
            let i = 0;
            const nextDetail = () => {
              if (i >= items.length || i >= (c.detail.max || 2000)) return finish();
              const it = items[i++];
              const detId = get(it, c.detail.idField || 'id');
              if (detId == null || detId === '') return nextDetail();
              send({ type: c.detail.subType, [c.detail.idParam || 'id']: detId }, (d) => { if (d) it[c.detail.attachAs || 'detail'] = d; nextDetail(); });
            };
            nextDetail();
          };
        }),
      });
      out = res && res.result;
    } catch (e) { out = { items: [], error: String((e && e.message) || e) }; }
    return out || { items: [] };
  };
}

// The same exchange, run from the extension's own context, where no page CSP applies. The session rides on
// the cookies the browser attaches to the target host, exactly as it does for the page's own socket.
export function makeBackgroundWs() {
  return async (cfg) => {
    try { return (await wsSession(cfg)) || { items: [] }; }
    catch (e) { return { items: [], error: String((e && e.message) || e) }; }
  };
}

// api.pageCall — call the page's OWN SDK function (for sites that sign every API call inside their own
// JavaScript), described entirely by the source: `fn` (global function path or paths), `args` (the argument
// object; the string "{payload}" stands for the payload), `seed` (the payload is a request the page itself
// made, stashed by hook.js under `seed.key` by the source's capture rule) or `data` (a one-off payload whose
// "@seed:FIELD" / "@tz" directives resolve from the user's own session), `nudge` (how to make the page fetch:
// scroll, and click a control whose text matches), and paging (`pagePath` into the payload — `~` marks a
// stringified-JSON layer, a trailing `*` a key prefix — with `morePath` = `moreValue` meaning another page).
// Runs in the site's tab (MAIN world). Returns each page's raw response.
export function makePageCall(tabId) {
  return async (cfg) => {
    let out;
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', args: [cfg],
        func: async (c) => {
          const wildKey = (obj, seg) => seg.endsWith('*') ? Object.keys(obj || {}).find((k) => k.startsWith(seg.slice(0, -1))) : seg;
          const get = (o, p) => { let c2 = o; for (const s of String(p).split('.')) { if (c2 == null) return undefined; c2 = c2[wildKey(c2, s)]; } return c2; };
          const setDeep = (node, segs, v) => {
            if (node == null || !segs.length) return false;
            let seg = segs[0]; const str = seg.endsWith('~'); if (str) seg = seg.slice(0, -1);
            const k = wildKey(node, seg); if (k == null) return false;
            if (segs.length === 1) { node[k] = v; return true; }
            let child = node[k]; const parse = str && typeof child === 'string';
            if (parse) { try { child = JSON.parse(child); } catch (e) { return false; } }
            const ok = setDeep(child, segs.slice(1), v);
            if (parse && ok) node[k] = JSON.stringify(child);
            return ok;
          };
          const fns = [].concat(c.fn || []);
          let fn = null, self = null;
          for (const path of fns) {
            const parts = String(path).split('.'); const name = parts.pop();
            const owner = parts.reduce((x, k) => (x == null ? x : x[k]), window);
            if (owner && typeof owner[name] === 'function') { fn = owner[name]; self = owner; break; }
          }
          if (!fn) return { pages: [], error: 'page function not found: ' + fns.join(' | ') };
          const seeds = () => window.__habeas_seeds || {};
          let payload;
          if (c.data && typeof c.data === 'object') {
            const resolve = (d) => {
              try {
                if (d === '@tz') { const o = -new Date().getTimezoneOffset(), sg = o >= 0 ? '+' : '-', ab = Math.abs(o); return 'GMT' + sg + String(Math.floor(ab / 60)).padStart(2, '0') + String(ab % 60).padStart(2, '0'); }
                const m = /^@seed:(.+)$/.exec(d);
                if (m) { const st = seeds(); for (const key of Object.keys(st)) { if (key.indexOf('post:') === 0) continue; let pl; try { pl = JSON.parse(st[key]); } catch (e) { continue; } if (pl && pl[m[1]] != null) return pl[m[1]]; } return ''; }
                return d;
              } catch (e) { return ''; }
            };
            payload = {};
            for (const k of Object.keys(c.data)) { let v = c.data[k]; if (typeof v === 'string' && v[0] === '@') v = resolve(v); if (v != null && v !== '') payload[k] = v; }
          } else {
            const key = String((c.seed && c.seed.key) || '').toLowerCase();
            const n = c.nudge || {};
            const clickRe = n.click ? new RegExp(n.click, 'i') : null;
            let dir = 1;
            const nudge = () => { try {
              if (n.scroll) {
                const els = [document.scrollingElement || document.documentElement]; let k = 0;
                try { for (const el of document.querySelectorAll('div,main,section,ul')) { if (k >= 3) break; if (el.scrollHeight > el.clientHeight + 300 && el.clientHeight > 300) { els.push(el); k++; } } } catch (e) {}
                for (const el of els) { const max = el.scrollHeight - el.clientHeight; el.scrollTop = dir > 0 ? max : Math.max(0, max - el.clientHeight); }
                window.scrollTo(0, dir > 0 ? document.documentElement.scrollHeight : 0);
                window.dispatchEvent(new Event('scroll')); dir = -dir;
              }
              if (clickRe) for (const b of document.querySelectorAll('button,a,[role=button]')) { if (b.offsetParent !== null && clickRe.test((b.textContent || '').trim())) { b.click(); break; } }
            } catch (e) {} };
            const t0 = Date.now(); let raw = null;
            while (Date.now() - t0 < ((c.seed && c.seed.timeoutMs) || 20000)) {
              raw = seeds()[key];
              if (raw) break;
              nudge();
              await new Promise((r) => setTimeout(r, 400));
            }
            if (!raw) return { pages: [], error: 'no seed request captured — open the page that lists them (it must fetch at least once)' };
            try { payload = JSON.parse(raw); } catch (e) { return { pages: [], error: 'seed payload parse failed' }; }
          }
          const argsFor = () => { const a = {}; for (const [k, v] of Object.entries(c.args || {})) a[k] = v === '{payload}' ? payload : v; return a; };
          const errStr = (e) => { if (typeof e === 'string') return e; if (e && e.ret) return [].concat(e.ret).join(','); if (e && e.message) return e.message; try { return JSON.stringify(e).slice(0, 300); } catch (_) { return String(e); } };
          const pages = [];
          let page = c.startPage || 1;
          for (let i = 0; i < (c.maxPages || 100); i++) {
            const bumped = c.pagePath ? (() => { try { return setDeep(payload, String(c.pagePath).split('.'), page); } catch (e) { return false; } })() : false;
            let resp; try { resp = await fn.call(self, argsFor()); } catch (e) { if (!pages.length) return { pages: [], error: 'page call rejected: ' + errStr(e) }; break; }
            pages.push(resp);
            const more = c.morePath ? String(get(resp, c.morePath)) === String(c.moreValue ?? 'true') : false;
            if (!bumped || !more) break;
            page++;
          }
          return { pages };
        },
      });
      out = res && res.result;
    } catch (e) { out = { pages: [], error: String((e && e.message) || e) }; }
    return out || { pages: [] };
  };
}

export function makePageFetch(tabId, adapter) {
  // Some SPAs (WSO2/Akamai-fronted, e.g. FECI) keep the bearer in the page's localStorage and rotate it, so
  // CAPTURING it from a seen request is fragile (missing after a browser restart, or if we list before the
  // SPA made an authed call). `auth.tokenFromStorage {key,field,scheme,header}` reads it FRESH from localStorage
  // in the page on every request — the reliable path. Read here (background can't see the page's localStorage).
  const tfs = adapter && adapter.auth && adapter.auth.tokenFromStorage;
  // api.jose: the site's web app encrypts its API traffic as compact JWE (alg "dir", AES-GCM), and Habeas
  // speaks it the same way so its requests cannot be told apart from the page's. The engine only knows the
  // generic pieces; the SOURCE describes the scheme (see docs/AUTHORING-SOURCES.md → api.jose):
  //   keys        — named byte strings, each read from Web Storage {storage,key,decode?,field?}, from a
  //                 request header {header} the app sends (captured with its other headers), or asked from
  //                 the site {request:{path, field}} (relative to api.host — fetched ONCE per page-fetch, as
  //                 the app does when it has none cached), with an optional `generate {random, uuid?, padTo?}`
  //                 when not found — minted ONCE per page-fetch, as an app holds one per page load. A key may
  //                 be an ARRAY of such alternatives, tried in order;
  //   contentKey  — the AES key: {key: name} or {xor: [names…], length};
  //   headers     — what every request carries, as templates ({key.<name>}, {original.<header>}; an array is
  //                 joined with ", " skipping empty parts); bodyHeader — the JWE protected header of a body.
  const jose = adapter && adapter.api && adapter.api.jose;
  const minted = {}, fetchedKeys = {};
  if (jose && jose.keys) {
    for (const [name, spec] of Object.entries(jose.keys)) {
      const g = ([].concat(spec || []).find((k) => k && k.generate) || {}).generate;
      if (!g) continue;
      const u = new Uint8Array(g.padTo || g.random || 32);
      (globalThis.crypto || {}).getRandomValues(u.subarray(0, g.random || u.length));
      if (g.uuid === 4) { u[6] = (u[6] & 0x0f) | 0x40; u[8] = (u[8] & 0x3f) | 0x80; }
      let bin = ''; for (const x of u) bin += String.fromCharCode(x);
      minted[name] = btoa(bin);
    }
  }
  const pf = async (url, init = {}) => {
    const arg = {
      url: String(url),
      method: (init.method || 'GET'),
      headers: init.headers || {},
      body: typeof init.body === 'string' ? init.body : null,
      wantBlob: !!init.wantBlob,
      referrer: init.referrer || null, // set from the tab (same-origin) — the reliable way to spoof Referer
      credentials: init.credentials || 'include', // honor a source's cookie opt-out (auth.cookies:false → 'omit')
      jose: jose ? { spec: jose, minted, fetched: fetchedKeys, base: String((adapter.api && adapter.api.host) || '') } : null,
      tfs: tfs && tfs.key ? { key: String(tfs.key), storage: tfs.storage === 'session' ? 'session' : 'local', field: tfs.field ? String(tfs.field) : '', scheme: tfs.scheme || '', header: (tfs.header || 'authorization').toLowerCase() } : null,
    };
    let out;
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [arg],
        func: async (o) => {
          try {
            const headers = { ...(o.headers || {}) };
            if (o.tfs) {
              try {
                const raw = (o.tfs.storage === 'session' ? sessionStorage : localStorage).getItem(o.tfs.key);
                let val = raw;
                if (raw != null) {
                  let obj = null; try { obj = JSON.parse(raw); } catch (e) {}
                  if (obj && typeof obj === 'object') {
                    if (o.tfs.field) { val = o.tfs.field.split('.').reduce((x, k) => (x == null ? x : x[k]), obj); }
                    else {
                      // Auto-detect the ACCESS token inside a stored token object ({access_token, refresh_token,
                      // id_token, …} or keycloak-js {token, refreshToken, idToken}) — require a real JWT and skip
                      // id/refresh tokens, so we never send the wrong one (FECI's mistake was a non-JWT field).
                      const isJwt = (v) => typeof v === 'string' && v.indexOf('eyJ') === 0;
                      val = undefined;
                      for (const k of ['access_token', 'accessToken', 'token']) { if (isJwt(obj[k])) { val = obj[k]; break; } }
                      if (!val) for (const [k, v] of Object.entries(obj)) { if (isJwt(v) && !/refresh|id[_-]?token|idtoken/i.test(k)) { val = v; break; } }
                    }
                  }
                }
                if (val) headers[o.tfs.header] = (o.tfs.scheme ? o.tfs.scheme + ' ' : '') + val; // fresh token wins over any captured one
              } catch (e) {}
            }
            let body = o.body || undefined, joseKey = null, keysFetched = null;
            if (o.jose) {
              const spec = o.jose.spec;
              const bin = (u8) => { let x = ''; for (const c of u8) x += String.fromCharCode(c); return x; };
              const fromB64 = (v) => Uint8Array.from(atob(String(v).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(v).length + 3) % 4)), (c) => c.charCodeAt(0));
              const fromHex = (v) => Uint8Array.from(String(v).match(/../g) || [], (h) => parseInt(h, 16));
              const decodeAs = (v, enc) => (enc === 'hex' ? fromHex(v) : enc === 'utf8' ? new TextEncoder().encode(String(v)) : fromB64(v));
              const b64u = (u8) => btoa(bin(u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
              const original = {};
              for (const k of Object.keys(headers)) { original[k.toLowerCase()] = headers[k]; }
              const keyB64 = {}, keyBytes = {};
              const pick = (obj, field) => (field ? String(field).split('.').reduce((x, f) => (x == null ? x : x[f]), obj) : obj);
              for (const [name, kspec] of Object.entries(spec.keys || {})) {
                let bytes = null, enc = 'base64';
                for (const k of [].concat(kspec || [])) {
                  let v;
                  try {
                    if (k.header) v = original[String(k.header).toLowerCase()];
                    else if (k.key) {
                      const raw = (k.storage === 'session' ? sessionStorage : localStorage).getItem(k.key);
                      let obj = raw;
                      if (raw != null && k.decode === 'base64json') obj = JSON.parse(atob(raw));
                      else if (raw != null && k.decode === 'json') obj = JSON.parse(raw);
                      v = pick(obj, k.field);
                    } else if (k.request && k.request.path) {
                      v = o.jose.fetched[name];
                      if (!v) {
                        const kr = await fetch(o.jose.base + k.request.path, { headers: { accept: 'application/json, text/plain, */*' }, credentials: o.credentials || 'include' });
                        if (kr.ok) { v = pick(JSON.parse(await kr.text()), k.request.field); if (v) (keysFetched = keysFetched || {})[name] = v; }
                      }
                    }
                  } catch (e) { v = null; }
                  if (v) { bytes = decodeAs(v, k.encoding); enc = k.encoding || 'base64'; break; }
                }
                if (!bytes && o.jose.minted[name]) bytes = fromB64(o.jose.minted[name]);
                if (!bytes) throw new Error('api.jose: key "' + name + '" not found');
                keyBytes[name] = bytes;
                keyB64[name] = enc === 'hex' ? Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('') : btoa(bin(bytes));
              }
              const ck = spec.contentKey || {};
              let kb;
              if (Array.isArray(ck.xor)) {
                const parts = ck.xor.map((n) => keyBytes[n]);
                kb = new Uint8Array(ck.length || parts[0].length);
                for (let i = 0; i < kb.length; i++) { let x = 0; for (const p of parts) x ^= p[i % p.length]; kb[i] = x; }
              } else kb = keyBytes[ck.key];
              joseKey = await crypto.subtle.importKey('raw', kb, 'AES-GCM', false, ['encrypt', 'decrypt']);
              const fill = (t) => {
                const one = (str) => String(str).replace(/\{([^}|]+)(?:\|([^}]*))?\}/g, (_, path, dflt) => {
                  const [ns, ...rest] = path.split('.'); const nm = rest.join('.');
                  const val = ns === 'key' ? keyB64[nm] : ns === 'original' ? original[nm.toLowerCase()] : undefined;
                  return val != null && val !== '' ? String(val) : (dflt || '');
                });
                return Array.isArray(t) ? t.map(one).filter((x) => x !== '').join(', ') : one(t);
              };
              for (const [name, t] of Object.entries(spec.headers || {})) {
                for (const k of Object.keys(headers)) if (k.toLowerCase() === name.toLowerCase()) delete headers[k];
                const v = fill(t);
                if (v !== '') headers[name.toLowerCase()] = v;
              }
              if (body != null && body !== '') {
                const hdr = {};
                for (const [k, t] of Object.entries(spec.bodyHeader || { alg: 'dir', enc: spec.enc || 'A256GCM' })) { const v = fill(t); if (v !== '') hdr[k] = v; }
                const ph = b64u(new TextEncoder().encode(JSON.stringify(hdr)));
                const iv = crypto.getRandomValues(new Uint8Array(12));
                const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(ph) }, joseKey, new TextEncoder().encode(body)));
                body = [ph, '', b64u(iv), b64u(ct.subarray(0, ct.length - 16)), b64u(ct.subarray(ct.length - 16))].join('.');
              }
            }
            const r = await fetch(o.url, { method: o.method, headers, body, credentials: o.credentials || 'include', ...(o.referrer ? { referrer: o.referrer, referrerPolicy: 'unsafe-url' } : {}) });
            const d = { ok: r.ok, status: r.status, contentType: r.headers.get('content-type') || '', sentHeaders: Object.keys(headers), joseFetched: keysFetched }; // real headers (incl. a tokenFromStorage-injected one) for accurate diagnostics
            // Decode the SENT bearer's claims (exp / iss / aud only — NEVER the raw token) so a failed auth
            // request can say in the diagnostic whether the token was expired or fresh, without DevTools.
            try {
              const ak = Object.keys(headers).find((k) => k.toLowerCase() === 'authorization');
              const av = ak ? String(headers[ak]) : '';
              // The SHAPE of the authorization we sent (never the value) — so a 401 can say whether a real user
              // JWT went out at all, or something else (empty / a non-JWT bearer / Basic) was replayed.
              d.authForm = !av ? 'none' : /^Bearer\s+eyJ/i.test(av) ? 'jwt' : /^Bearer\s+\S/i.test(av) ? 'bearer-nonjwt' : /^Basic\s/i.test(av) ? 'basic' : 'other';
              const m = av.match(/eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\./);
              if (m) { const b = m[1].replace(/-/g, '+').replace(/_/g, '/'); const p = JSON.parse(atob(b + '==='.slice((b.length + 3) % 4))); d.sentToken = { exp: p.exp, iss: p.iss, aud: p.aud, now: Math.floor(Date.now() / 1000) }; }
            } catch (e) {}
            // A JWE answer (data, file or error alike) is decrypted here, in the page, under the same key.
            let joseBytes = null;
            if (joseKey) {
              const t = await r.text();
              const parts = t.split('.');
              if (parts.length === 5 && /^eyJ/.test(parts[0])) {
                const un = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
                const ct = un(parts[3]), tag = un(parts[4]), data = new Uint8Array(ct.length + tag.length);
                data.set(ct); data.set(tag, ct.length);
                joseBytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(parts[2]), additionalData: new TextEncoder().encode(parts[0]) }, joseKey, data));
              } else joseBytes = new TextEncoder().encode(t);
              d.contentType = o.wantBlob ? 'application/octet-stream' : 'application/json';
            }
            if (o.wantBlob) {
              const bytes = joseBytes || new Uint8Array(await r.arrayBuffer());
              let s = ''; const chunk = 0x8000;
              for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
              d.b64 = btoa(s);
            } else { d.text = joseBytes ? new TextDecoder().decode(joseBytes) : await r.text(); }
            return d;
          } catch (e) { return { ok: false, status: 0, error: String(e && e.message || e) }; }
        },
      });
      out = res && res.result;
    } catch (e) { out = { ok: false, status: 0, error: String(e && e.message || e) }; }
    out = out || { ok: false, status: 0, error: 'no result' };
    if (out.joseFetched) Object.assign(fetchedKeys, out.joseFetched); // a key asked from the site: once per run
    return {
      ok: out.ok, status: out.status, sentHeaders: out.sentHeaders, sentToken: out.sentToken, authForm: out.authForm,
      text: async () => out.text || out.error || '',
      json: async () => JSON.parse(out.text || 'null'),
      blob: async () => {
        const bin = atob(out.b64 || '');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return new Blob([arr], { type: out.contentType || 'application/octet-stream' });
      },
    };
  };
  // Page first, extension context only if the page's CSP refuses the socket (Firefox) — see wsWithFallback.
  // Chrome keeps the path it has always used. Only Firefox, where the page's CSP refuses the socket, gets
  // the fallback — a browser-specific problem must not change the browser that has no problem.
  pf.ws = isFirefox() ? wsWithFallback(makePageWs(tabId), makeBackgroundWs()) : makePageWs(tabId);
  pf.pageCall = makePageCall(tabId); // api.pageCall sources list through the page's own SDK, in this same tab
  pf.tabId = tabId; // so a user-initiated op that FAILS on auth can surface THIS tab for re-login
  return pf;
}

// Bring a tab (and its window) to the foreground — surface a source's tab so the user can re-login when a
// user-initiated op FAILED on auth (not on a transient 401 that recovered).
export async function foregroundTab(tabId) {
  try { const tab = await chrome.tabs.update(tabId, { active: true }); if (tab && tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) {}
}

// Find an open tab on the source's site and return a page-bound fetch (or null if none is open —
// the caller then falls back to a direct extension fetch, which works for non-anti-bot APIs).
export async function resolveSiteFetch(adapter, ds) {
  const tab = await findSiteTab(adapter, ds);
  if (!tab) return null;
  const pf = makePageFetch(tab.id, adapter);
  try { pf.origin = new URL(tab.url).origin; } catch (e) {} // the domain this session is on — for brand (multi-TLD) sources
  pf.url = tab.url || ''; // the FULL url, so a source gated on its data view (auth.readyStrict) can be checked
  return pf;
}

// For a brand (multi-TLD) source, resolve api.host. A datasource pinned to a country (an INSTANCE — ds.brandDomain)
// ALWAYS uses that country: its store, ledger and session are that country's, so the tab must not override it.
// An UNPINNED source follows the domain of the tab the user is on (the in-page fetch runs in THAT tab, so cookies
// match). A single-domain source is returned unchanged.
// A country's host follows the shape of the source's own api.host: the same subdomain in front of the brand
// domain (https://shop.example.com → https://shop.example.de; https://example.com → https://example.fr).
export function brandHostFor(adapter, brandDomain) {
  let h = ''; try { h = new URL((adapter.api && adapter.api.host) || '').host; } catch (e) {}
  const own = (adapter.domains || []).find((d) => h === d || h.endsWith('.' + d));
  const sub = own ? h.slice(0, h.length - own.length) : '';
  return 'https://' + sub + brandDomain;
}
export function withBrandHost(adapter, net, ds) {
  if (!adapter || !Array.isArray(adapter.domains) || !adapter.domains.length) return adapter;
  const pinned = ds && ds.brandDomain && adapter.domains.includes(ds.brandDomain) ? brandHostFor(adapter, ds.brandDomain) : null;
  const host = pinned || (net && net.origin) || null;
  return host ? { ...adapter, api: { ...adapter.api, host } } : adapter;
}

// The open browser tab (if any) sitting on the source's site — the in-session context to fetch through. For a
// pinned brand INSTANCE, only a tab on THAT country counts (an amazon.es tab must not serve the amazon.com
// instance — it would write .es data into the .com store).
export async function findSiteTab(adapter, ds) {
  return (await siteTabs(adapter, ds))[0] || null;
}
// Every open tab on the source's site, in the browser's order.
export async function siteTabs(adapter, ds) {
  const pinned = ds && ds.brandDomain && Array.isArray(adapter.domains) && adapter.domains.includes(ds.brandDomain) ? ds.brandDomain : null;
  const pats = [];
  if (pinned) { pats.push(`*://*.${pinned}/*`, `*://${pinned}/*`); }
  else {
    if (adapter.domain) pats.push(`*://*.${adapter.domain}/*`, `*://${adapter.domain}/*`);
    for (const d of adapter.domains || []) pats.push(`*://*.${d}/*`, `*://${d}/*`); // brand TLDs (amazon.es/.com/.de…)
    for (const m of adapter.match || []) {
      const h = String(m).replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '');
      if (h && !pats.some((p) => p.endsWith('//' + h + '/*') || p.endsWith('.' + h + '/*'))) pats.push(`*://${h}/*`);
    }
  }
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: pats }); } catch (e) {}
  return tabs.filter((t) => t && t.id != null && /^https?:/.test(t.url || ''));
}

// The site's base URL (from the source's match / api host) — where a tab is opened to establish the
// in-session context the page-context fetch needs.
export function siteBaseUrl(adapter, ds) {
  // Brand (multi-TLD) source pinned to a country (ds.brandDomain): open THAT country's site so an unattended
  // scheduled run establishes the right session (otherwise there's no tab to infer the domain from). Honor the
  // source's openUrl PATH (its "my orders" page) on the pinned domain — landing on the root instead of the
  // orders page leaves the SPA/locale context unestablished, which can make the list fetch come back empty
  // (e.g. a Spanish-language amazon.com redirects order pages to /-/es/). Falls back to the root.
  if (Array.isArray(adapter.domains) && adapter.domains.length && ds && ds.brandDomain && adapter.domains.includes(ds.brandDomain)) {
    const base = brandHostFor(adapter, ds.brandDomain);
    if (adapter.openUrl && /^https:\/\//.test(adapter.openUrl)) { try { const u = new URL(adapter.openUrl); return base + u.pathname + u.search; } catch (e) {} }
    return base + '/';
  }
  // A source can name the exact page to open (openUrl) — its "my purchases / account" page — so the tab
  // lands the user on their data AND loads the SPA whose CSP allows the API host. Guarded to the source's
  // own registrable domain by validate.js (collectHosts), like every other host it touches.
  const open = adapter.openUrl;
  if (open && /^https:\/\//.test(open)) return open;
  // Else a source can point the login tab at its actual sign-in page (e.g. WiZink's /login) instead of the
  // site root, so a logged-out user lands where they can authenticate.
  const login = adapter.auth && adapter.auth.loginUrl;
  if (login && /^https:\/\//.test(login)) return login;
  const host = ((adapter.api && adapter.api.host) || '').replace(/^https?:\/\//, '');
  const m = (adapter.match && adapter.match[0]) || ('https://' + host + '/*');
  const base = m.replace(/^([a-z]+:\/\/[^/]+).*/i, '$1');
  return (base || 'https://' + host) + '/';
}

// A page-bound fetch for the source's site. Reuses an open tab; with { open:true }, LAUNCHES one when
// none exists (so the session is available — the user may need to log in there) and waits for it to load.
// This is what makes a source recover from "no tab → CSRF/auth failure" instead of silently failing.
export async function ensureSiteFetch(adapter, { open = false, ds } = {}) {
  const existing = await resolveSiteFetch(adapter, ds);
  if (existing || !open) return existing;
  const url = siteBaseUrl(adapter, ds);
  let tab; try { tab = await chrome.tabs.create({ url, active: true }); } catch (e) { return null; }
  if (!tab || tab.id == null) return null;
  await waitTabComplete(tab.id);
  const pf = makePageFetch(tab.id, adapter);
  try { pf.origin = new URL(tab.url || url).origin; } catch (e) {}
  // Re-read the tab AFTER it finished loading: a freshly opened site usually redirects (a login, or straight
  // to the data view), so the url captured at creation time is not where the user ended up.
  try { const t2 = await chrome.tabs.get(tab.id); pf.url = (t2 && t2.url) || tab.url || url; } catch (e) { pf.url = tab.url || url; }
  return pf;
}

const cookieDomain = (adapter) => (adapter.domain || ((adapter.api && adapter.api.host) || '').replace(/^https?:\/\//, '').replace(/[:/].*$/, ''));

// Called when an operation failed for auth reasons (CSRF / 401 / 403 / 500 login). For a resetCookies
// source (WiZink corrupts its own cookies), wipe them and open a FRESH tab so the user gets a clean
// login — this fires even when a stale tab is already open. Returns how many cookies were cleared.
export async function recoverSession(adapter) {
  let cleared = 0;
  if (adapter.auth && adapter.auth.resetCookies) { try { cleared = await clearSiteCookies(cookieDomain(adapter), siteOrigins(adapter)); } catch (e) {} }
  // Point the site tab at the sign-in page (auth.loginUrl, else the site root) so the user re-logs in —
  // that fresh login is what re-triggers the SPA's auth/context requests (token + e.g. a DNI). Navigating
  // an already-open tab there beats reloading its current URL (which may be a stale/errored data page).
  const url = siteBaseUrl(adapter);
  const tab = await findSiteTab(adapter);
  try {
    if (tab) await chrome.tabs.update(tab.id, { active: true, url });
    else await chrome.tabs.create({ url, active: true });
  } catch (e) {}
  return cleared;
}

// Remove every cookie for a registrable domain (and its subdomains). Needs the `cookies` permission +
// host access for the domain. Used to recover from a site whose corrupted cookies block a fresh login.
// IMPORTANT: also clears PARTITIONED cookies (CHIPS). chrome.cookies.getAll WITHOUT a partitionKey returns
// only unpartitioned cookies, and remove needs the matching partitionKey — so a site that moved its session
// cookie to a `Partitioned`/`__Host-` form (WiZink) would leave the wipe removing nothing. We enumerate the
// site's own partitions (the top-level site is the source's own origin variants) and remove those too.
// The origins a source runs on (from its `match` patterns) — the top-level sites its CHIPS partitions are keyed by.
export function siteOrigins(adapter) {
  const out = [];
  for (const m of (adapter && adapter.match) || []) { const o = String(m).match(/^(https?:\/\/[^/*]+)/i); if (o && !out.includes(o[1])) out.push(o[1]); }
  return out;
}
export async function clearSiteCookies(domain, sites = []) {
  if (!(chrome.cookies && domain)) return 0;
  const bare = domain.replace(/^\./, '');
  const collected = [];
  const gather = async (filter) => {
    try { const cs = await chrome.cookies.getAll(filter); if (Array.isArray(cs)) collected.push(...cs); } catch (e) {}
  };
  await gather({ domain });                                                   // unpartitioned (+ subdomains)
  for (const site of new Set([`https://${bare}`, `https://www.${bare}`, ...sites])) { // this site's own CHIPS partitions: apex, www, and the source's match origins
    await gather({ domain, partitionKey: { topLevelSite: site } });
  }
  const seen = new Set();
  let n = 0;
  for (const c of collected) {
    const pk = c.partitionKey ? JSON.stringify(c.partitionKey) : '';
    const key = c.name + '|' + c.domain + '|' + c.path + '|' + pk;
    if (seen.has(key)) continue; // the same cookie can surface from more than one gather
    seen.add(key);
    const url = (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + c.path;
    const rm = { url, name: c.name, storeId: c.storeId };
    if (c.partitionKey) rm.partitionKey = c.partitionKey; // remove a partitioned cookie only WITH its key
    try { await chrome.cookies.remove(rm); n++; } catch (e) {}
  }
  return n;
}
async function waitTabComplete(tabId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    let tab; try { tab = await chrome.tabs.get(tabId); } catch (e) { return; }
    if (!tab) return;
    if (tab.status === 'complete') return;
    await new Promise((r) => setTimeout(r, 300));
  }
}
