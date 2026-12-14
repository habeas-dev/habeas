// Registering the in-session capture bridge for a source. The static content_scripts in the manifest
// only cover a built-in site; every OTHER enabled source needs bridge.js injected (document_start) on
// its login site so the page hook can capture the bearer token + context values (e.g. a DNI) as the
// user logs in. Cookie sources don't need a token, but running the bridge there is harmless.
import { chrome } from './ext.js';

// Host permission pattern for an API host. https, except loopback http — the one exception the validator
// allows (local dev / testing sources) — whose pattern must keep its scheme, or the permission asked for
// (https://localhost/*) never covers the API the source actually calls and every run stops at `noperm`.
const LOOPBACK_HTTP = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/;
const asOrigin = (h) => {
  const s = String(h);
  const scheme = LOOPBACK_HTTP.test(s) ? 'http://' : 'https://';
  return scheme + s.replace(/^https?:\/\//, '').replace(/^(\[[^\]]+\]|[^/:*]+).*$/, '$1') + '/*';
};

// Host permissions a source needs: its login site(s) (match), its API host, and any cross-domain hosts —
// so the capture script runs on the login site AND the page-context fetch can reach the API.
export function originsFor(adapter) {
  const out = new Set();
  if (adapter && adapter.via === 'collection') return []; // a derived source reads the local index: no site at all
  for (const m of adapter.match || []) out.add(m);
  if (adapter.api && adapter.api.host) out.add(asOrigin(adapter.api.host));
  for (const h of adapter.crossDomainHosts || []) out.add(asOrigin(h));
  for (const h of adapter.hosts || []) out.add(asOrigin(h)); // same-domain sibling hosts the extension itself fetches (a webmail's attachment host)
  return [...out];
}

// Request the host permissions (must run in a user gesture — e.g. the Enable click). Returns granted?.
export async function requestCapturePermissions(adapter) {
  try { return await chrome.permissions.request({ origins: originsFor(adapter) }); } catch (e) { return false; }
}

// Are the source's host permissions currently granted? These are OPTIONAL permissions the user granted on
// enable — and a browser/add-on update (notably a Firefox temporary add-on reload) can silently REVOKE them.
// The background can't re-request (no user gesture), so an unattended run must DETECT the loss and surface it
// instead of failing the page-context fetch with a cryptic "Missing host permission for the tab". Defaults to
// true if the check itself can't run, so this only ever ADDS a clear signal, never blocks an otherwise-fine run.
export async function hasCapturePermissions(adapter) {
  try { return await chrome.permissions.contains({ origins: originsFor(adapter) }); } catch (e) { return true; }
}

// Register (or update) the capture scripts on the source's login site(s): the hook runs in the page's
// MAIN world (so a strict page CSP can't block it — banks often refuse a chrome-extension: <script>),
// and bridge runs in the ISOLATED world (for chrome.runtime/storage). They talk via window.postMessage.
// Idempotent; needs the host permission already granted for the match patterns.
export async function registerCapture(adapter) {
  if (adapter && adapter.via === 'collection') return;
  const matches = (adapter.match || []).filter(Boolean);
  if (!matches.length || !(chrome.scripting && chrome.scripting.registerContentScripts)) return;
  const specs = [
    { id: 'caph-' + adapter.id, matches, js: ['src/content/hook.js'], runAt: 'document_start', world: 'MAIN' },
    { id: 'cap-' + adapter.id, matches, js: ['src/content/bridge.js'], runAt: 'document_start' },
  ];
  for (const spec of specs) {
    try { await chrome.scripting.registerContentScripts([spec]); }
    catch (e) { try { await chrome.scripting.updateContentScripts([spec]); } catch (e2) {} }
  }
}

export async function unregisterCapture(id) {
  try { await chrome.scripting.unregisterContentScripts({ ids: ['cap-' + id, 'caph-' + id] }); } catch (e) {}
}
