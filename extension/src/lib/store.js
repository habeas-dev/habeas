// Canonical store — public API. Extraction/delivery write records here (write-through); sinks and
// consumers are PROJECTIONS of it (docs/canonical-store.md). Backend-pluggable + MOVABLE: the user chooses
// where the store is hosted (local by default, or a folder / Drive / HTTP backend for multi-device) and can
// move it between backends (a union-merge, never clobbering). Record shaping lives in the pure format module.
import { chrome } from './ext.js';
import { readCache, writeCache, dropCache } from './storecache.js';
import * as local from './store/local.js';
import * as folder from './store/folder.js';
import * as http from './store/http.js';
import * as drive from './store/drive.js';
import * as dropbox from './store/dropbox.js';
import * as webdav from './store/webdav.js';
import * as s3 from './store/s3.js';
import { emptySource, mergeItems, mergeSources, project, views } from './store/format.js';

const CFG_KEY = 'habeas:store';
export async function getStoreConfig() { const o = await chrome.storage.local.get(CFG_KEY); return o[CFG_KEY] || { backend: 'local' }; }
export async function setStoreConfig(cfg) { await chrome.storage.local.set({ [CFG_KEY]: cfg }); }

let override = null;               // tests inject an in-memory backend
export function setBackend(b) { override = b; inflight.clear(); }

// Coalesce CONCURRENT identical reads. On a big store hosted on a cloud backend (Dropbox), one loadSource is
// one download per month shard; several surfaces (the Archive, the popup, a viewer) rendering the same source
// at once each triggered a full re-download — the read amplification behind a "source timed out after 90s".
// This shares the SINGLE in-flight load between overlapping callers, then forgets it the moment it settles, so
// it is never a stale memo (a read that STARTS after the prior one finished still loads fresh). Only the
// default interactive read is shared; a passive probe (interactive:false) never heals/writes and stays separate.
const inflight = new Map(); // sourceId -> Promise<data|null>
function loadShared(sourceId, opts) {
  if (opts && opts.interactive === false) return backendFor().then((b) => b.loadSource(sourceId, opts));
  const hit = inflight.get(sourceId);
  if (hit) return hit;
  const p = backendFor().then((b) => b.loadSource(sourceId, opts)).finally(() => { inflight.delete(sourceId); });
  inflight.set(sourceId, p);
  return p;
}

// A backend implements { loadSource(id)->data|null, saveSource(id,data), appendItems, listSources()->[id], … }.
// `local` is a static module; the others are factories bound to their config (dir handle / Drive folder / URL).
// Modules are imported STATICALLY (not via dynamic import()) because dynamic import() is disallowed in an MV3
// service worker — a background store write to a cloud backend used to fail silently on that alone.
const BACKENDS = { folder, http, drive, dropbox, webdav, s3 };
async function makeBackend(cfg) {
  cfg = cfg || (await getStoreConfig());
  const mod = BACKENDS[cfg && cfg.backend];
  return mod ? mod.make(cfg) : local;
}
async function backendFor() { return override || makeBackend(); }
// The active configured backend (respects a test-injected override). Used by the store migration to walk and
// rewrite the store in place wherever it lives.
export async function activeBackend() { return backendFor(); }
// Open an ARBITRARY backend without repointing the global config — used by the store browser to inspect
// (and repair) any backend directly (the configured one, plain local, or a specific cloud sink's store).
export async function openBackend(cfg) { return makeBackend(cfg); }
const now = () => new Date().toISOString();

// Write-through: merge captured items into a source's store. entries: [{ internalId, record, docAvailable? }]
// (or tombstones { internalId, gone, goneReason }). Each is stamped `at` now unless given.
export async function putItems(sourceId, entries, meta) {
  invalidate(sourceId); // the cache must not outlive a change to what it copies
  if (!entries || !entries.length) return;
  // Stamp each entry with the source version that produced it (from meta.srcVersion) so the store records what
  // normalization each item was last built with — used by migrations to decide what needs reprocessing.
  const sv = meta && meta.srcVersion;
  const stamped = entries.map((e) => ({ ...e, at: e.at || now(), ...(e.gone ? { goneAt: e.goneAt || now() } : {}), ...(e.srcVersion || sv ? { srcVersion: e.srcVersion || sv } : {}) }));
  const backend = await backendFor();
  // A sharded backend exposes appendItems → route entries to their period shards, writing ONLY those (bounded
  // cost; a 1500-doc checkpoint no longer rewrites the whole source). Others: read-merge-write the whole source.
  if (typeof backend.appendItems === 'function') { await backend.appendItems(sourceId, stamped, meta); return; }
  const cur = (await backend.loadSource(sourceId)) || emptySource(meta);
  await backend.saveSource(sourceId, mergeItems(cur, stamped, meta));
}

export async function recordDelivered(sourceId, docs, meta) {
  await putItems(sourceId, (docs || []).filter((d) => d && d.internalId != null).map((d) => ({
    internalId: d.internalId, record: d.record || d, docAvailable: d.docAvailable,
  })), meta);
}

export async function markGone(sourceId, ids, reason) {
  await putItems(sourceId, (ids || []).map((id) => ({ internalId: id, gone: true, goneReason: reason || 'rescan' })));
}

export async function listSources() { try { return await (await backendFor()).listSources(); } catch (e) { return []; } }
// A device-portable CONFIG snapshot stored ALONGSIDE the documents (so a cloud-backed store carries the user's
// setup — datasources' account/output/schedule settings, sinks WITHOUT secrets, routes — to another machine). Not
// every backend implements it (best-effort); secrets never go here (they live in the encrypted, device-local store).
export async function putConfigSnapshot(snapshot) { try { const b = await backendFor(); return typeof b.putConfig === 'function' ? await b.putConfig(snapshot) : false; } catch (e) { return false; } }
// The shared index of one of the user's mailboxes. undefined: this archive is not shared (local, or a backend that cannot
// hold it); null: nothing there yet. Throws when it cannot tell — see sharded.js#getMail.
export async function getMailIndex(name) { const b = await backendFor(); return typeof b.getMail === 'function' ? b.getMail(name) : undefined; }
export async function putMailIndex(name, obj) { const b = await backendFor(); await b.putMail(name, obj); }
export async function getConfigSnapshot() { try { const b = await backendFor(); return typeof b.getConfig === 'function' ? await b.getConfig() : null; } catch (e) { return null; } }
// The portable, passphrase-ENCRYPTED secrets vault (secretsync.js) — a reserved blob beside the config snapshot.
// Only ciphertext is ever stored; safe even on a cloud backend (useless without the user's passphrase).
export async function putSecretsBlob(blob) { try { const b = await backendFor(); return typeof b.putSecrets === 'function' ? await b.putSecrets(blob) : false; } catch (e) { return false; } }
export async function getSecretsBlob() { try { const b = await backendFor(); return typeof b.getSecrets === 'function' ? await b.getSecrets() : null; } catch (e) { return null; } }
// Public read helpers stay tolerant (a flaky/unconnected cloud backend must not crash the popup's normal
// list flow) — they degrade to null/empty. The store BROWSER calls a backend's loadSource DIRECTLY so it
// can surface the real failure reason (see ui/store-browser.js).
export async function getSource(sourceId) {
  try {
    const data = (await loadShared(sourceId)) || null;
    // Remember it for the next open. Best-effort and after the fact, so a cache problem can never turn a
    // successful read into a failed one.
    if (data) { const cfg = await getStoreConfig().catch(() => null); writeCache(cfg && cfg.backend, sourceId, data); }
    return data;
  } catch (e) { return null; }
}
// The same source as of the last successful read, WITHOUT touching the network — so the Archive can paint
// what you saw last time while the real read is still in flight. Display only: see lib/storecache.js for
// why this must never decide what gets written, deleted or marked delivered.
// Forget a source's cached copy. Fire-and-forget: it is a cache.
function invalidate(sourceId) {
  inflight.delete(sourceId); // a read that STARTS after this write must not join a load begun before it
  getStoreConfig().then((cfg) => dropCache(cfg && cfg.backend, sourceId)).catch(() => {});
}
export async function getSourceCached(sourceId) {
  const cfg = await getStoreConfig().catch(() => null);
  return readCache(cfg && cfg.backend, sourceId);
}

// Delete specific items from a source's store (debug/repair). Returns how many were removed.
export async function deleteStoreItems(sourceId, ids) {
  invalidate(sourceId); // the cache must not outlive a change to what it copies
  const backend = await backendFor();
  const src = await backend.loadSource(sourceId);
  if (!src || !src.items) return 0;
  let n = 0;
  for (const id of ids || []) { if (src.items[String(id)]) { delete src.items[String(id)]; n++; } }
  if (n) await backend.saveSource(sourceId, src, { prune: true }); // explicit item delete → may shrink shards
  return n;
}
// Empty a source's store entirely (keeps its meta). A full backend "delete file/entry" isn't part of the
// backend interface, so the source stays listed but empty.
export async function clearStoreSource(sourceId) {
  invalidate(sourceId); // the cache must not outlive a change to what it copies
  const backend = await backendFor();
  const src = await backend.loadSource(sourceId);
  await backend.saveSource(sourceId, { meta: (src && src.meta) || {}, items: {} }, { prune: true }); // explicit clear
}
// Fully remove a source's store entry so it stops being listed (the local backend deletes the key; cloud
// backends that don't implement a delete are emptied as a fallback). Used to auto-clean orphan keys left behind
// by a removed/renamed source (e.g. raisin-es → raisin).
export async function deleteSource(sourceId) {
  const backend = await backendFor();
  if (typeof backend.clearSource === 'function') { try { return await backend.clearSource(sourceId); } catch (e) { /* fall through to empty */ } }
  try { await backend.saveSource(sourceId, { meta: {}, items: {} }, { prune: true }); } catch (e) {} // explicit delete fallback
}
export async function getRecords(sourceId, opts) { try { return project(await loadShared(sourceId), opts); } catch (e) { return project(null, opts); } }
// The entries a date range can hold ({from,to}, either optional), read-only. THROWS when they cannot be read, and marks
// `__partial` what was read in part — a search must be able to say so. A backend with no months reads it all.
export async function readRange(sourceId, range) {
  const b = await backendFor();
  return typeof b.loadRange === 'function' ? b.loadRange(sourceId, range) : b.loadSource(sourceId, { interactive: false });
}
// Every id the archive knows for a source, entries marked gone included — or null when it could not be read, or only
// in part. getRecords answers both of those as "no records", which is no basis for deciding what to write.
export async function archivedIds(sourceId) {
  try {
    const s = await loadShared(sourceId);
    if (s && s.__partial) return null;
    return new Set(Object.keys((s && s.items) || {}));
  } catch (e) { return null; }
}
export async function getViews(sourceId, delivered) { try { return views(await loadShared(sourceId), delivered); } catch (e) { return views(null, delivered); } }
// Passive UI hint (the "Load from store" button badge) → never pop an OAuth window just to count; a Drive
// backend reads this silently (interactive:false) and returns null if no token is available yet.
export async function countLive(sourceId) { try { const b = await backendFor(); if (typeof b.hasItems === 'function') return (await b.hasItems(sourceId)) ? 1 : 0; const s = await b.loadSource(sourceId, { interactive: false }); return s ? Object.values(s.items).filter((e) => !e.gone).length : 0; } catch (e) { return 0; } }

// Union every source from one backend into another (never clobbers; keyed by id). Idempotent → safe to
// re-run an interrupted move. Returns how many sources were copied.
export async function migrate(from, to) {
  const ids = await from.listSources().catch(() => []);
  for (const id of ids) {
    const data = await from.loadSource(id); if (!data) continue;
    const cur = (await to.loadSource(id)) || emptySource(data.meta);
    await to.saveSource(id, mergeSources(cur, data));
  }
  // Carry the portable CONFIG snapshot too (a reserved blob outside listSources), so moving the store to a new
  // backend takes the user's setup with it — the target's newest-wins merge on next startup then adopts it.
  try {
    const snap = typeof from.getConfig === 'function' ? await from.getConfig() : null;
    if (snap && snap.savedAt && typeof to.putConfig === 'function') {
      const dst = await to.getConfig().catch(() => null);
      if (!dst || !(dst.savedAt > snap.savedAt)) await to.putConfig(snap); // don't overwrite a newer snapshot already there
    }
  } catch (e) {}
  // Carry the encrypted secrets vault too (newest-wins by `at`), so moving the store keeps the portable credentials.
  try {
    const vault = typeof from.getSecrets === 'function' ? await from.getSecrets() : null;
    if (vault && typeof to.putSecrets === 'function') {
      const dst = await to.getSecrets().catch(() => null);
      if (!dst || !((dst.at || 0) > (vault.at || 0))) await to.putSecrets(vault);
    }
  } catch (e) {}
  return ids.length;
}

// Move the canonical store to a new backend: migrate current → target, then repoint the config. The old
// backend keeps its copy (a safe fallback / rehydration source) unless the caller clears it.
export async function moveStoreTo(cfg) {
  const from = await backendFor();
  const to = await makeBackend(cfg);
  const n = await migrate(from, to);
  await setStoreConfig(cfg);
  return n;
}
