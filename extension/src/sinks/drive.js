// Native Google Drive sink. OAuth via chrome.identity.launchWebAuthFlow (cross-browser,
// public client, implicit token flow — no client secret) with scope drive.file, which
// grants access ONLY to files this app creates and needs no Google CASA assessment.
import { chrome } from '../lib/ext.js';
import { encryptString, decryptString } from '../lib/secrets.js';
import { pathFor, toRecords, mergeRecords } from './format.js';
import { makeShardedStore } from '../lib/store/sharded.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
// Habeas ships with its own OAuth client (drive.file, non-sensitive → no CASA). A sink
// may override with its own Client ID. Client IDs are public, not secrets.
const DEFAULT_CLIENT_ID = '246972215385-rd4fbb1s7dmogjuqmmfhajcfe17hbubj.apps.googleusercontent.com';
const cid = (clientId) => clientId || DEFAULT_CLIENT_ID;
// Per-source manifest filename; strip characters Drive/paths reject (a multi-output store key carries a ":").
const mfName = (opts) => (opts && opts.source ? `${String(opts.source).replace(/[\\/:*?"<>|]+/g, '-')}.json` : 'manifest.json');

export function redirectUri() { return chrome.identity.getRedirectURL(); }

export async function connectDrive(clientId, interactive = true) {
  clientId = cid(clientId);
  const url = 'https://accounts.google.com/o/oauth2/v2/auth'
    + '?client_id=' + encodeURIComponent(clientId)
    + '&response_type=token'
    + '&redirect_uri=' + encodeURIComponent(chrome.identity.getRedirectURL())
    + '&scope=' + encodeURIComponent(SCOPE)
    // Silent refresh must NOT force a prompt (prompt=none → Google redirects with a token if the
    // user is signed in and already consented); the interactive first-connect asks for consent.
    + '&prompt=' + (interactive ? 'consent' : 'none');
  const details = { url, interactive };
  // Non-interactive flow: don't abort the moment the auth page loads — wait for its silent redirect
  // back with the token (the case the "User interaction required" error asks us to handle).
  if (!interactive) { details.abortOnLoadForNonInteractive = false; details.timeoutMsForNonInteractive = 8000; }
  const redir = await chrome.identity.launchWebAuthFlow(details);
  const p = new URLSearchParams(new URL(redir).hash.slice(1));
  const token = p.get('access_token');
  if (!token) throw new Error('sin token (' + (p.get('error') || 'desconocido') + ')');
  const expiresAt = Date.now() + (Number(p.get('expires_in') || 3600) - 60) * 1000;
  // Persist in storage.local (survives browser restart) so the user isn't re-prompted on every Chrome open.
  // This is the delivery-sink OAuth token (scope drive.file), NOT a scraped site session — those still live
  // only in storage.session (rule #3). It's short-lived (~1h); a silent prompt=none refresh renews it.
  // The token is encrypted at rest (only expiresAt stays plaintext, so freshness checks need no decrypt).
  await chrome.storage.local.set({ ['gdrive:' + clientId]: { tokenEnc: await encryptString(token), expiresAt } });
  return { token, expiresAt };
}

// Read a token out of a cached gdrive entry: decrypt the envelope, or accept a legacy plaintext `token`
// (installs from before at-rest encryption — self-heals within ~1h when the next refresh rewrites it).
async function readCachedToken(cached) {
  if (!cached) return null;
  if (cached.tokenEnc) return await decryptString(cached.tokenEnc);
  return cached.token || null;
}

// ---------------------------------------------------------------------------------------------
// PATH C (Firefox — device flow, no redirect, no server). Firefox's identity redirect is a per-install
// random UUID that can't be pre-registered, so Path B needs each user to register their own redirect on
// their own OAuth client. The OAuth 2.0 device flow (RFC 8628, "TVs & limited-input devices") avoids a
// redirect entirely and returns a REFRESH token → silent renewal forever, all client-side. drive.file is
// on Google's device-flow allowed-scopes list. The device client's secret is DISTRIBUTED WITH THE APP by
// design for this client type (public/installed), so shipping it here is per Google's model — it grants
// nothing without a user consenting in their own browser.
// Injected at BUILD time (CI substitutes the __…__ placeholders from repo secrets — see
// .github/workflows/build.yml), so the client secret never lives in git (GitHub push protection). The
// device client's secret is non-confidential for this client type (RFC 8628, distributed with the app),
// so it ships in the built zip by design. Unsubstituted (local/dev build) → hasDeviceClient() is false
// and Firefox stays on Path B. To test the device flow locally, replace the placeholders in your working
// copy (do NOT commit real values).
const DEVICE_CLIENT_ID = '__DEVICE_CLIENT_ID__'; // a "TVs and limited-input devices" OAuth client
const DEVICE_CLIENT_SECRET = '__DEVICE_CLIENT_SECRET__';
export function hasDeviceClient() { return !!(DEVICE_CLIENT_ID && DEVICE_CLIENT_SECRET) && !DEVICE_CLIENT_ID.startsWith('__'); }
// Prefer the device flow for interactive connect when there's no getAuthToken (Firefox) and a device
// client is configured — otherwise the Settings button stays on Path B (implicit flow).
export function preferDeviceFlow() { return !(chrome.identity && chrome.identity.getAuthToken) && hasDeviceClient(); }

let _sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function _setSleep(fn) { _sleep = fn; } // test seam — make polling instant

const DEVICE_CODE_URL = 'https://oauth2.googleapis.com/device/code';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const form = (obj) => new URLSearchParams(obj);

// Persist a device-flow token response: the access token + (first time) the long-lived refresh token,
// both encrypted, under the same gdrive:<clientId> cache Path B uses (only expiresAt stays plaintext).
async function storeDeviceToken(clientId, d) {
  const key = 'gdrive:' + cid(clientId);
  const cur = (await chrome.storage.local.get(key))[key] || {};
  const patch = { tokenEnc: await encryptString(d.access_token), expiresAt: Date.now() + (Number(d.expires_in || 3600) - 60) * 1000 };
  if (d.refresh_token) patch.refreshEnc = await encryptString(d.refresh_token);
  await chrome.storage.local.set({ [key]: { ...cur, ...patch } });
}

// Silent renewal via the stored refresh token (no user interaction). Used by getToken between connects.
async function deviceRefresh(clientId, cached) {
  const rt = cached.refreshEnc ? await decryptString(cached.refreshEnc) : null;
  if (!rt) throw new Error('no refresh token');
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: DEVICE_CLIENT_ID, client_secret: DEVICE_CLIENT_SECRET, refresh_token: rt, grant_type: 'refresh_token' }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error('drive refresh ' + r.status + ' ' + (d.error || ''));
  await storeDeviceToken(clientId, d); // refresh responses omit refresh_token → the stored one is kept
  return d.access_token;
}

// Interactive connect via the device flow. Calls onUserCode({ user_code, verification_url,
// verification_url_complete }) so the UI can show the code / open the verification page, then polls the
// token endpoint until the user authorizes (or it's denied/expires). Stores the tokens and returns access.
export async function driveDeviceConnect(clientId, onUserCode) {
  const sr = await fetch(DEVICE_CODE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: DEVICE_CLIENT_ID, scope: SCOPE }) });
  if (!sr.ok) throw new Error('device/code ' + sr.status);
  const dc = await sr.json();
  if (onUserCode) { try { onUserCode(dc); } catch (e) { /* UI best-effort */ } }
  const deadline = Date.now() + (Number(dc.expires_in) || 1800) * 1000;
  let interval = (Number(dc.interval) || 5) * 1000;
  while (Date.now() < deadline) {
    await _sleep(interval);
    const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form({ client_id: DEVICE_CLIENT_ID, client_secret: DEVICE_CLIENT_SECRET, device_code: dc.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.access_token) { await storeDeviceToken(clientId, d); return d.access_token; }
    if (d.error === 'authorization_pending') continue;
    if (d.error === 'slow_down') { interval += 5000; continue; }
    if (d.error === 'access_denied') throw new Error('device flow denied');
    if (d.error === 'expired_token') throw new Error('device code expired — try again');
    throw new Error('device token ' + r.status + ' ' + (d.error || ''));
  }
  throw new Error('device flow timed out');
}

// PATH A (Chrome, preferred): chrome.identity.getAuthToken. Chrome holds a long-lived grant tied to the
// signed-in Google account and silently mints/refreshes access tokens FOREVER after one consent — no 1h
// re-prompt, no refresh-token handling by us. Requires manifest.oauth2 (a "Chrome Extension"-type OAuth
// client). When it isn't configured (or on Firefox, which has no getAuthToken), we fall back to PATH B.
function hasChromeAuth() {
  try { const m = chrome.runtime.getManifest(); return !!(chrome.identity && chrome.identity.getAuthToken && m.oauth2 && m.oauth2.client_id); } catch (e) { return false; }
}
function chromeGetToken(interactive) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: !!interactive }, (r) => {
      const err = chrome.runtime.lastError;
      const token = r && (typeof r === 'string' ? r : r.token);
      if (err || !token) reject(new Error(err ? err.message : 'no token')); else resolve(token);
    });
  });
}
export function removeCachedToken(token) { // call on a 401 so getAuthToken re-mints instead of returning a stale token
  try { if (hasChromeAuth() && token) chrome.identity.removeCachedAuthToken({ token }, () => {}); } catch (e) {}
}

// PATH B (fallback, cross-browser): the implicit flow, token cached in storage.local (survives restart) with
// a silent prompt=none refresh.
async function getToken(clientId, interactive) {
  // Path A first (silent-forever after one consent). If it fails for ANY reason — OAuth client misconfig,
  // the extension ID not matching the client, consent not yet granted on this build — fall through to Path B
  // so Drive still works via the implicit flow instead of breaking outright.
  if (hasChromeAuth()) { try { return await chromeGetToken(interactive); } catch (e) { /* → Path B */ } }
  clientId = cid(clientId);
  const key = 'gdrive:' + clientId;
  const o = await chrome.storage.local.get(key);
  if (o[key] && o[key].expiresAt > Date.now()) { // valid cached token → no network, no prompt
    const tok = await readCachedToken(o[key]);
    if (tok) return tok;
  }
  // Path C: a device-flow refresh token renews silently (Firefox's forever-token, no prompt, no redirect).
  if (o[key] && o[key].refreshEnc) { try { return await deviceRefresh(clientId, o[key]); } catch (e) { /* → Path B */ } }
  try { return (await connectDrive(clientId, false)).token; }        // silent refresh (prompt=none)
  catch (e) { if (!interactive) throw e; return (await connectDrive(clientId, true)).token; } // only NOW a UI prompt
}

// Run a Drive operation with a token, re-minting ONCE on a 401 (Path A: getAuthToken can hand back a token
// Chrome believes valid but the server rejected — removeCachedToken forces a fresh mint). fn receives the token.
async function withToken(clientId, interactive, fn) {
  const token = await getToken(clientId, interactive);
  try { return await fn(token); }
  catch (e) {
    if (hasChromeAuth() && /(^|\D)401(\D|$)/.test(String((e && e.message) || ''))) {
      removeCachedToken(token);
      return await fn(await getToken(clientId, interactive));
    }
    throw e;
  }
}

// User-initiated "Connect Drive": obtain a token INTERACTIVELY. On Chrome this is Path A (getAuthToken) —
// Chrome-native consent, NO chromiumapp.org redirect URI (so no redirect_uri_mismatch); on Firefox it's the
// Path B implicit flow. Use this for the Settings Connect buttons instead of connectDrive directly.
export async function driveSignIn(clientId) { return getToken(clientId, true); }

// "Connected" = a token can be obtained SILENTLY (Path A: Chrome has a grant; Path B: a valid cached token).
export async function driveConnected(clientId) {
  // Non-Chrome Chromium browsers (Edge, Brave, Opera, Vivaldi) HAVE getAuthToken but it never yields a
  // token — it is tied to being signed into Chrome. Failing here must fall through to the Path B check,
  // exactly as getToken does, or Drive sends fine while Settings reports it permanently disconnected.
  if (hasChromeAuth()) { try { await chromeGetToken(false); return true; } catch (e) { /* → Path B below */ } }
  const key = 'gdrive:' + cid(clientId);
  const o = await chrome.storage.local.get(key);
  const c = o[key];
  // Fresh cached access token, OR a device-flow refresh token (can renew silently) → connected.
  return !!(c && ((c.tokenEnc || c.token) && c.expiresAt > Date.now() || c.refreshEnc)); // presence + freshness; no decrypt needed
}
// Disconnect: Path A → drop Chrome's cached token; Path B/C → drop the stored token (+ refresh). (We don't revoke the grant
// server-side; the user can do that from their Google account.)
export async function disconnectDrive(clientId) {
  // Same reasoning: on a browser where Path A never worked, the token to drop is the Path B one — so
  // clear both rather than returning early on a Path A that had nothing cached in the first place.
  if (hasChromeAuth()) { try { removeCachedToken(await chromeGetToken(false)); return; } catch (e) { /* → Path B below */ } }
  try { await chrome.storage.local.remove('gdrive:' + cid(clientId)); } catch (e) {}
}

// Read back a source's per-source manifest (records) already in Drive — to rehydrate the canonical store
// without re-extracting. Returns [] if the folder/file isn't there yet.
export async function driveRead(sink, opts = {}) {
  return withToken(sink.clientId, opts.interactive !== false, async (token) => {
    const root = sink.rootFolderName || 'Habeas';
    const service = opts.service || 'documents';
    const rootId = await findFile(token, root, 'root', true); if (!rootId) return [];
    const svcId = await findFile(token, service, rootId, true); if (!svcId) return [];
    const recs = await readJson(token, mfName(opts), svcId);
    return Array.isArray(recs) ? recs : [];
  });
}

// ---- reading individual delivered FILES back ---------------------------------------------------
// Needed so an archive can be copied to another destination without going back to the source — and
// some documents cannot be fetched again at all (Carrefour answers 406 for old tickets), so the copy
// is the only way they survive a change of destination.
//
// Mirrors driveWrite's path exactly: Habeas/<pathFor(...)>. Drive is addressed by id rather than by
// path, which is why this needs a lookup the other sinks do not.

// A per-operation cache. Drive costs a lookup per name, so a few thousand documents without this is
// straight into rate limiting; with it, a whole folder resolves in one listing.
export function driveCache() { return { folders: {}, names: {} }; }

// Resolve a folder path WITHOUT creating anything. ensureFolderPath makes what it cannot find, which is
// right when writing and wrong here: a retrieval that silently created folders would turn "copy from
// this destination" into "write to it".
async function resolveFolderPath(token, parts, cache) {
  let parentId = 'root', path = '';
  for (const name of parts) {
    path += '/' + name;
    if (cache[path] === undefined) cache[path] = await findFile(token, name, parentId, true);
    if (!cache[path]) return null;   // a missing folder means the file cannot be below it
    parentId = cache[path];
  }
  return parentId;
}

// name → id for an entire folder in one paged listing, so N files cost N downloads plus one list
// instead of 2N requests.
async function folderIndex(token, parentId, cache) {
  if (cache[parentId]) return cache[parentId];
  const q = `'${parentId}' in parents and trashed=false`;
  const map = new Map();
  let page = '';
  do {
    const url = 'https://www.googleapis.com/drive/v3/files?pageSize=1000&fields=nextPageToken,files(id,name)&q='
      + encodeURIComponent(q) + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401) throw new Error('drive 401'); // let withToken re-mint
    if (!r.ok) break;
    const d = await r.json().catch(() => ({}));
    for (const f of d.files || []) map.set(f.name, f.id);
    page = d.nextPageToken || '';
  } while (page);
  cache[parentId] = map;
  return map;
}

async function locate(token, sink, relPath, cache) {
  const root = sink.rootFolderName || 'Habeas';
  const parts = (root + '/' + relPath).split('/').filter(Boolean);
  const folderId = await resolveFolderPath(token, parts.slice(0, -1), cache.folders);
  if (!folderId) return null;
  return (await folderIndex(token, folderId, cache.names)).get(parts.at(-1)) || null;
}

// Default interactive:false — a long copy must never pop an OAuth window part-way through. withToken
// still refreshes a merely-expired token; a genuinely disconnected Drive fails cleanly and the caller
// reports the file as unavailable rather than as an error.
export async function driveRetrieve(sink, relPath, opts = {}) {
  const cache = opts.cache || driveCache();
  return withToken(sink.clientId, opts.interactive === true, async (token) => {
    const id = await locate(token, sink, relPath, cache);
    if (!id) return null;
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401) throw new Error('drive 401');
    if (!r.ok) return null;
    return await r.blob();
  });
}

export async function driveExists(sink, relPath, opts = {}) {
  const cache = opts.cache || driveCache();
  return withToken(sink.clientId, opts.interactive === true, async (token) => !!(await locate(token, sink, relPath, cache)));
}

export async function driveWrite(sink, docs, files, opts) {
  return withToken(sink.clientId, opts.interactive !== false, async (token) => {
    const root = sink.rootFolderName || 'Habeas';
    const service = opts.service || 'documents';
    const cache = {};
    let n = 0;
    for (const d of docs) {
      for (const art of files.get(d.internalId) || []) {
        const rel = (root + '/' + pathFor(sink, d, opts, art.ext)).split('/').filter(Boolean);
        const folderId = await ensureFolderPath(token, rel.slice(0, -1), cache);
        await uploadFile(token, rel.at(-1), folderId, art.blob);
        n++;
      }
    }
    // Cumulative per-SOURCE manifest: Habeas/<service>/<source>.json (read → merge → write) so sources
    // sharing a service (e.g. WiZink movements vs statements) don't merge into one mixed file.
    const svcId = await ensureFolderPath(token, [root, service], cache);
    const mf = mfName(opts);
    const existing = await readJson(token, mf, svcId);
    const merged = mergeRecords(existing, toRecords(docs, files, opts));
    await putJson(token, mf, svcId, JSON.stringify(merged, null, 2));
    return { written: n, total: docs.length };
  });
}

// Canonical-store backend on Drive: each source's store JSON at Habeas/<storeFolder>/<sourceId>.json,
// kept apart from the delivered-record manifests (Habeas/<service>/…) so the store never mixes with files.
// Drive filenames allow ":" (unlike the File System Access API), so the sourceId — which may be a stream
// key like "wizink-es:movimientos" — is used verbatim, keeping listSources() a faithful round-trip.
export function driveStore(cfg = {}) {
  const clientId = cfg.clientId;
  const root = cfg.rootFolderName || 'Habeas';
  const sub = cfg.storeFolder || '_store';
  // The store NEVER pops the OAuth window on its own — its reads/writes run in the background (auto-sync
  // write-through, the popup's count hint) where a surprise prompt is jarring, and an expired-token refresh
  // that can't complete silently would otherwise pop "every now and then". So all store ops are SILENT
  // (prompt=none): a valid/renewable token → they work; otherwise they no-op (best-effort). The user grants
  // ONCE via Settings → "Connect Drive" (the only interactive path). Token persists in storage.local.
  const interactive = cfg.interactive === true; // default false — opt in explicitly (Connect Drive button)
  // Month-SHARDED (see lib/store/sharded.js): root/sub/<sourceId>/<name>.json; the pre-shard <sourceId>.json in
  // root/sub is auto-reformatted on load. Store ops are SILENT (reads never pop OAuth; writes use the connect
  // flag) and best-effort — a token/Drive hiccup must never break a List or a delivery.
  const storeFolderId = async (token, create) => {
    if (create) return ensureFolderPath(token, [root, sub], {});
    const rootId = await findFile(token, root, 'root', true); if (!rootId) return null;
    return findFile(token, sub, rootId, true);
  };
  const srcFolderId = async (token, id, create) => { const sId = await storeFolderId(token, create); if (!sId) return null; return create ? findOrCreateFolder(token, id, sId) : findFile(token, id, sId, true); };
  const fn = (name) => name + '.json';
  const asObj = (j) => (j && typeof j === 'object' && !Array.isArray(j) ? j : null); // readJson returns [] on miss
  const prim = {
    async readShard(id, name) { try { return await withToken(clientId, false, async (t) => { const f = await srcFolderId(t, id, false); return f ? asObj(await readJson(t, fn(name), f)) : null; }); } catch (e) { return null; } },
    async writeShard(id, name, obj) { await withToken(clientId, interactive, async (t) => putJson(t, fn(name), await srcFolderId(t, id, true), JSON.stringify(obj))); },
    async removeShard(id, name) { try { await withToken(clientId, interactive, async (t) => { const f = await srcFolderId(t, id, false); if (!f) return; const g = await findFile(t, fn(name), f); if (g) await driveDelete(t, g); }); } catch (e) { /* best-effort */ } },
    async listShardNames(id, strict) { try { return await withToken(clientId, false, async (t) => { const f = await srcFolderId(t, id, false); return f ? (await listFolderJson(t, f)).filter((n) => n !== '_meta') : []; }); } catch (e) { if (strict) throw e; return []; } },
    async listSourceIds() { try { return await withToken(clientId, false, async (t) => { const s = await storeFolderId(t, false); return s ? listSourceEntries(t, s) : []; }); } catch (e) { return []; } },
    async readLegacy(id) { try { return await withToken(clientId, false, async (t) => { const s = await storeFolderId(t, false); return s ? asObj(await readJson(t, fn(id), s)) : null; }); } catch (e) { return null; } },
    async removeLegacy(id) { try { await withToken(clientId, interactive, async (t) => { const s = await storeFolderId(t, false); if (!s) return; const g = await findFile(t, fn(id), s); if (g) await driveDelete(t, g); }); } catch (e) { /* best-effort */ } },
    async removeSource(id) { try { await withToken(clientId, interactive, async (t) => { const s = await storeFolderId(t, false); if (!s) return; const f = await findFile(t, id, s, true); if (f) await driveDelete(t, f); const g = await findFile(t, fn(id), s); if (g) await driveDelete(t, g); }); } catch (e) { /* best-effort */ } },
  };
  return makeShardedStore(prim);
}
// Every source id under the _store folder: a source subfolder (sharded) OR a legacy <id>.json file.
async function listSourceEntries(token, parentId) {
  const q = `'${parentId}' in parents and trashed=false`;
  const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=files(name,mimeType)&q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) throw new Error('drive 401');
  if (!r.ok) return [];
  const d = await r.json().catch(() => ({}));
  const s = new Set();
  for (const f of d.files || []) { if (f.mimeType === 'application/vnd.google-apps.folder') s.add(f.name); else if ((f.name || '').endsWith('.json')) s.add(f.name.slice(0, -5)); }
  return [...s];
}
async function driveDelete(token, id) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok && r.status !== 404) throw new Error('drive delete ' + r.status);
}
async function listFolderJson(token, parentId) {
  const q = `'${parentId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
  const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=files(name)&q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) throw new Error('drive 401'); // let withToken re-mint
  if (!r.ok) return [];
  const d = await r.json().catch(() => ({}));
  return (d.files || []).map((f) => f.name).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5));
}

async function ensureFolderPath(token, parts, cache) {
  let parentId = 'root', path = '';
  for (const name of parts) {
    path += '/' + name;
    if (!cache[path]) cache[path] = await findOrCreateFolder(token, name, parentId);
    parentId = cache[path];
  }
  return parentId;
}
async function findFile(token, name, parentId, folder = false) {
  const type = folder ? " and mimeType='application/vnd.google-apps.folder'" : '';
  const q = `name='${name.replace(/'/g, "\\'")}'${type} and '${parentId}' in parents and trashed=false`;
  const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=files(id)&q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('drive list ' + r.status);
  const d = await r.json();
  return d.files && d.files[0] ? d.files[0].id : null;
}
async function findOrCreateFolder(token, name, parentId) {
  const id = await findFile(token, name, parentId, true);
  if (id) return id;
  const cr = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  });
  if (!cr.ok) throw new Error('drive mkdir ' + cr.status);
  return (await cr.json()).id;
}
async function readJson(token, name, parentId) {
  const id = await findFile(token, name, parentId);
  if (!id) return [];
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) throw new Error('drive 401'); // let withToken re-mint
  if (!r.ok) return [];
  return r.json().catch(() => []);
}
async function putJson(token, name, parentId, text) {
  const id = await findFile(token, name, parentId);
  const blob = new Blob([text], { type: 'application/json' });
  if (id) {
    const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, {
      method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: blob,
    });
    if (!r.ok) throw new Error('drive manifest update ' + r.status);
  } else {
    await uploadFile(token, name, parentId, blob);
  }
}
async function uploadFile(token, name, parentId, blob) {
  const boundary = 'habeas' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify({ name, parents: [parentId] }),
    `\r\n--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary },
    body,
  });
  if (!r.ok) throw new Error('drive upload ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 120));
  return r.json();
}
