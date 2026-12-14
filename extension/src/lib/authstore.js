// Resolving a source's captured session auth. Auth is stored under the host it was SEEN on
// (`auth:<host>` in storage.session). But one account token often rides SEVERAL sibling hosts — e.g.
// IKEA replays the same JWT to `cssom-prod.ingka.com` (its GraphQL api.host) AND `api.wlo.ingka.com`,
// both `ingka.com`. Looking only at api.host would miss a token captured on a sibling. So we merge every
// captured host that shares a registrable domain with one of the source's own hosts (api.host,
// crossDomainHosts, match), with the api.host's own capture taking precedence on conflicts.
import { chrome } from './ext.js';
import { registrableDomain } from '../adapters/validate.js';

const stripHost = (h) => String(h || '').replace(/^https?:\/\//, '').replace(/[:/].*$/, '');

// The registrable domains a source legitimately touches — the trust boundary for merging tokens.
function sourceDomains(adapter) {
  const out = new Set();
  const hosts = [adapter.api && adapter.api.host, ...(adapter.crossDomainHosts || []), ...(adapter.match || [])];
  for (const h of hosts) { const d = registrableDomain(stripHost(h)); if (d) out.add(d); }
  return out;
}

// Returns { byPath, merged, ctx } or null when nothing was captured (a cookie source returns an empty
// store — its cookies carry the session). Accepts a preloaded `all` (storage.session snapshot) to avoid
// a second read when the caller already has one.
export async function loadAuth(adapter, all) {
  const cookie = adapter.auth && adapter.auth.mode === 'cookie';
  const apiHost = stripHost(adapter.api && adapter.api.host);
  // Captures are stored under the host AS SEEN, port included (auth:localhost:4242). A port names a different
  // service on the same machine — the e2e fake bank and fake dashboard both live on localhost — so the api.host's
  // own key keeps its port, and the same hostname on ANOTHER port is never merged in as a sibling.
  const apiHostPort = String((adapter.api && adapter.api.host) || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const hasPort = apiHostPort !== apiHost;
  const domains = sourceDomains(adapter);
  const store = all || (await chrome.storage.session.get(null));
  const otherPort = (k) => hasPort && stripHost(k.slice(5)) === apiHost && k.slice(5) !== apiHostPort;
  const keys = Object.keys(store).filter((k) => k.startsWith('auth:') && domains.has(registrableDomain(k.slice(5))) && !otherPort(k));
  if (!keys.length) return cookie ? { byPath: {}, merged: {}, ctx: {} } : null;
  const primaryKey = store['auth:' + apiHostPort] ? 'auth:' + apiHostPort : 'auth:' + apiHost;
  const primary = store[primaryKey];
  const merged = {}, ctx = {};
  // siblings first, then the api.host's own capture LAST so it wins on conflicts
  for (const k of keys) { if (k === primaryKey) continue; Object.assign(merged, store[k].merged || {}); Object.assign(ctx, store[k].ctx || {}); }
  if (primary) { Object.assign(merged, primary.merged || {}); Object.assign(ctx, primary.ctx || {}); }
  return { byPath: (primary && primary.byPath) || {}, merged, ctx };
}

// May the source's token be captured from a request to this path? A source can DECLARE where its token
// lives, so capture (and the webRequest observer's URL filter) stays off the login flow and any anonymous
// endpoint — keeping the extension's footprint off the sensitive sign-in requests and ensuring the token is
// only ever taken from the authenticated area (e.g. FECI's `/dashboard/*`, which only appears after login):
//   auth.capturePaths — an ALLOWLIST of path prefixes; capture ONLY from these (nothing else).
//   auth.ignorePaths  — a DENYLIST of path prefixes; never capture from these.
// A denylist hit always wins; with a capturePaths allowlist, a path must match it. No lists → capture anywhere
// (unchanged behavior). Prefixes (not regex) so the same list can build a webRequest URL filter.
export function capturePathAllowed(adapter, path) {
  const au = adapter && adapter.auth; if (!au) return true;
  const p = String(path || '');
  const norm = (x) => (String(x).startsWith('/') ? String(x) : '/' + String(x));
  const hit = (list) => Array.isArray(list) && list.some((x) => p.startsWith(norm(x)));
  if (hit(au.ignorePaths)) return false;
  if (Array.isArray(au.capturePaths) && au.capturePaths.length) return hit(au.capturePaths);
  return true;
}

// True if a usable session was captured for this source (any sibling host counts).
export async function hasAuth(adapter, all) {
  const a = await loadAuth(adapter, all);
  if (!a) return false;
  if (adapter.auth && adapter.auth.mode === 'cookie') return true;
  return Object.keys(a.merged).length > 0;
}

// One capture folded into a host's stored auth: the union (`merged`) and the copy for the path it was seen on.
// `sessionWide` names headers that belong to the whole session (a cookie-session webmail's replayed headers): a new
// value refreshes every path already carrying it, since replay prefers a path's own copy and would otherwise keep
// sending the stale one there. Pure.
export function mergeCapture(prev, path, headers, nowIso, sessionWide = []) {
  const cur = prev ? { ...prev, merged: { ...(prev.merged || {}) }, byPath: { ...(prev.byPath || {}) }, at: { ...(prev.at || {}) } } : { merged: {}, byPath: {}, ctx: {}, at: {} };
  cur.merged = { ...cur.merged, ...headers };
  cur.at.__merged = nowIso;
  const wide = new Set((sessionWide || []).map((h) => String(h).toLowerCase()));
  const fresh = Object.entries(headers || {}).filter(([k]) => wide.has(String(k).toLowerCase()));
  if (fresh.length) {
    for (const [p, h] of Object.entries(cur.byPath)) {
      if (p === path || !h) continue;
      const upd = fresh.filter(([k]) => k in h);
      if (upd.length) { cur.byPath[p] = { ...h, ...Object.fromEntries(upd) }; cur.at[p] = nowIso; }
    }
  }
  if (path) { cur.byPath[path] = { ...(cur.byPath[path] || {}), ...headers }; cur.at[path] = nowIso; }
  return cur;
}
