// Canonical store — generic PERIOD-SHARDED layer. One big blob per source becomes month shards so a source
// that grows to thousands of items (Amazon) is no longer one ever-growing JSON that every checkpoint rewrites
// in full (O(n²) bandwidth). A write touches ONLY the month shards its batch spans.
//
//   shard "2025-01" = { items: { [internalId]: entry } }   ← items whose record.date is 2025-01
//   shard "_undated" = items with no parseable YYYY-MM date
//   shard "_meta"    = { meta }                             ← the source's own metadata (NOT derived data)
//
// NO derived/cached data lives in the store — the store holds only canonical records + the source meta. The
// "Load from store" badge asks hasItems() (an existence probe over the shard listing), never a stored count.
//
// Transparent to callers: loadSource() reassembles the shards into the same { meta, items } shape as before, so
// format.js, the Archive and consumers are unchanged. A legacy single blob is REFORMATTED into shards on load
// (one-time) — opening the Archive migrates it — except on a passive read (interactive:false), which never writes.
//
// A backend supplies SEMANTIC ops over (sourceId, shardName); all period logic lives here. Names are opaque
// strings the backend maps to its own layout (a file `<name>.json`, an IDB key `<id>/<name>`, a Drive file…):
//   readShard(id,name)->obj|null  writeShard(id,name,obj)  removeShard(id,name)
//   listShardNames(id, strict)->[name]  (excludes _meta; strict: throw if it cannot be listed, instead of [])   listSourceIds()->[id]
//   readLegacy(id, strict)->obj|null   removeLegacy(id)   removeSource(id)
import { emptySource, mergeItems, mergeSources } from './format.js';

const META = '_meta';
const UNDATED = '_undated';
// Run `fn` over `items` with at most `cap` in flight; returns results aligned with the input order.
async function mapLimit(items, cap, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(cap, items.length) }, worker));
  return out;
}
// Shard bucket for an entry, from record.date: YYYY-MM (a bare date or an ISO datetime); a YEAR-only date (some
// sources — Amazon — expose only the year in their listing) buckets by year; anything else is _undated.
function periodOf(entry) {
  const d = (entry && entry.record && entry.record.date) || '';
  if (/^\d{4}-\d{2}/.test(d)) return String(d).slice(0, 7); // YYYY-MM
  if (/^\d{4}(\D|$)/.test(d)) return String(d).slice(0, 4);  // year-only → a year shard (not "undated")
  return UNDATED;
}

export function makeShardedStore(prim) {
  // Reassemble a source → { meta, items } (or null). Two things heal on load (one saveSource re-splits into the
  // right shards): a legacy single blob is reformatted into shards, AND entries sitting in the WRONG shard —
  // e.g. year-dated records an older periodOf dumped into _undated — are moved to their correct shard. So simply
  // opening the Archive fixes both. Skipped on a passive read (opts.interactive === false, e.g. a badge probe).
  async function loadSource(id, opts) {
    const legacy = await prim.readLegacy(id).catch(() => null);
    const names = await prim.listShardNames(id).catch(() => []);
    const meta = await prim.readShard(id, META).catch(() => null);
    if (!legacy && !names.length && !meta) return null; // nothing stored for this source
    let data = emptySource((meta && meta.meta) || (legacy && legacy.meta) || {});
    let heal = false;
    if (legacy && legacy.items) { data = mergeSources(data, legacy); heal = true; } // legacy blob → reformat into shards
    // Read every month shard CONCURRENTLY (a source with years of history has dozens; sequential round-trips to a
    // cloud backend were the slow part of opening it). Bounded fan-out so a cloud backend isn't hammered.
    // Distinguish a shard READ FAILURE (a cloud blip / 401) from a genuinely-empty shard: a failure returns the
    // sentinel and marks the assembly PARTIAL. A partial assembly must never drive a pruning resave, and callers
    // that do their own resave (migrate) must skip it — else a transient read error would permanently drop months.
    const READ_ERR = Symbol('shard-read-error');
    let partial = false;
    const shards = await mapLimit(names, 8, (n) => prim.readShard(id, n).catch(() => READ_ERR));
    for (let k = 0; k < names.length; k++) {
      const sh = shards[k]; if (sh === READ_ERR) { partial = true; continue; } if (!sh || !sh.items) continue;
      data = mergeSources(data, { meta: {}, items: sh.items });
      if (!heal) for (const e of Object.values(sh.items)) if (periodOf(e) !== names[k]) { heal = true; break; } // an entry in the wrong shard
    }
    if (heal && !partial && (!opts || opts.interactive !== false)) {
      try { await saveSource(id, data); } catch (e) { /* no token/permission for a write → serve the read-only assembly */ }
    }
    if (partial) data.__partial = true; // a caller that resaves (migrate) must bail on this
    return data;
  }

  // Read-only and bounded: the entries a date range can hold, from the month shards it spans plus the year shards,
  // the undated one (which also keeps the marks of removed entries) and a legacy blob. Never writes or heals. Unlike
  // loadSource it does not pass a failure off as an empty source: a listing that fails throws, and a file that is
  // listed but cannot be read marks the result partial (`__why`: the first reason). An entry whose date changed may show its older copy here;
  // whoever acts on one re-reads it.
  async function loadRange(id, { from, to } = {}) {
    const month = (d) => (/^\d{4}-\d{2}/.test(d || '') ? String(d).slice(0, 7) : null);
    const lo = month(from), hi = month(to);
    const within = (n) => {
      const len = /^\d{4}-\d{2}$/.test(n) ? 7 : /^\d{4}$/.test(n) ? 4 : 0;
      return !len || ((!lo || n >= lo.slice(0, len)) && (!hi || n <= hi.slice(0, len)));
    };
    let partial = false, why = '';
    const missed = (e) => { why = why || String((e && e.message) || e); return null; };
    const [legacy, names] = await Promise.all([prim.readLegacy(id, true).catch((e) => { partial = true; return missed(e); }), prim.listShardNames(id, true)]);
    const shards = await mapLimit(names.filter(within), 8, (n) => prim.readShard(id, n).catch(missed));
    if (!legacy && !names.length && !partial) return null;
    let data = emptySource();
    for (const sh of [legacy, ...shards]) if (sh && sh.items) data = mergeSources(data, { meta: {}, items: sh.items });
    if (partial || shards.some((sh) => !sh)) { data.__partial = true; data.__why = why || 'a listed file came back empty'; }
    return data;
  }

  // Split items into month buckets. Returns { byPeriod, meta }.
  function bucket(data) {
    const byPeriod = {};
    for (const [iid, e] of Object.entries((data && data.items) || {})) { const p = periodOf(e); (byPeriod[p] || (byPeriod[p] = {}))[iid] = e; }
    return byPeriod;
  }

  // Full write: re-split into month shards and overwrite them. `opts.prune` (default OFF) is REQUIRED to remove
  // shards/_meta absent from `data` — only an EXPLICIT delete/clear passes it. Without it, saveSource is
  // additive/overwrite-only and can NEVER drop a whole month, so an empty or PARTIAL `data` (a failed load, a
  // stale device view, a config not yet synced) cannot empty a populated source — the shared-store data-loss guard.
  async function saveSource(id, data, opts) {
    const prune = !!(opts && opts.prune);
    const byPeriod = bucket(data);
    const want = new Set(Object.keys(byPeriod));
    if (prune) for (const n of await prim.listShardNames(id).catch(() => [])) if (!want.has(n)) await prim.removeShard(id, n).catch(() => {}); // prune emptied months (explicit only)
    for (const p of want) await prim.writeShard(id, p, { items: byPeriod[p] });
    const meta = (data && data.meta) || {};
    if (Object.keys(meta).length) await prim.writeShard(id, META, { meta }); else if (prune) await prim.removeShard(id, META).catch(() => {});
    await prim.removeLegacy(id).catch(() => {}); // superseded by the shards
  }

  // Incremental write (the hot path): route entries to their month shards; read-merge-write ONLY those shards.
  async function appendItems(id, entries, meta) {
    if (!entries || !entries.length) return;
    const legacy = await prim.readLegacy(id).catch(() => null);
    if (legacy && legacy.items) await saveSource(id, mergeItems(legacy, [], meta)); // one-time split of the legacy blob
    const byPeriod = {};
    for (const e of entries) { if (!e || e.internalId == null) continue; const p = periodOf(e); (byPeriod[p] || (byPeriod[p] = [])).push(e); }
    // Read together (each may be a network round trip), written one at a time: services refuse simultaneous writes.
    const curs = Object.fromEntries(await Promise.all(Object.keys(byPeriod).map(async (p) => [p, await prim.readShard(id, p).catch(() => null)])));
    for (const [p, es] of Object.entries(byPeriod)) {
      const cur = curs[p] || { items: {} };
      const merged = mergeItems({ meta: {}, items: cur.items || {} }, es, null);
      await prim.writeShard(id, p, { items: merged.items });
    }
    // MOVE, don't duplicate: a document whose date became more precise (Amazon's year → the real month once the
    // detail is analyzed) is written to its month shard above; here we drop its old copy from any COARSER shard
    // (the year shard, or _undated) so it lives in exactly one place. Dates only ever get finer, so month
    // siblings are never touched. Coarser shards usually don't exist (well-dated sources) → cheap misses.
    const drop = {};
    for (const [p, es] of Object.entries(byPeriod)) {
      const coarser = /^\d{4}-\d{2}/.test(p) ? [p.slice(0, 4), UNDATED] : /^\d{4}$/.test(p) ? [UNDATED] : [];
      for (const c of coarser) for (const e of es) (drop[c] || (drop[c] = new Set())).add(String(e.internalId));
    }
    for (const [c, idset] of Object.entries(drop)) {
      const sh = await prim.readShard(id, c).catch(() => null); if (!sh || !sh.items) continue;
      let changed = false; for (const iid of idset) if (sh.items[iid]) { delete sh.items[iid]; changed = true; }
      if (changed) { if (Object.keys(sh.items).length) await prim.writeShard(id, c, { items: sh.items }); else await prim.removeShard(id, c).catch(() => {}); }
    }
    if (meta && Object.keys(meta).length) { // keep the source meta current (small; not derived data)
      const cur = (await prim.readShard(id, META).catch(() => null)) || { meta: {} };
      await prim.writeShard(id, META, { meta: { ...(cur.meta || {}), ...meta } });
    }
  }

  async function listSources() { return (await prim.listSourceIds()).filter((id) => !String(id).startsWith('_')); } // hide reserved ids (e.g. _config)

  // A device-portable CONFIG snapshot lives alongside the documents (so a cloud-backed store carries the setup to
  // another machine). It's a single reserved blob (`_config/config`), NOT sharded item data — kept out of the
  // source listing above so the Archive never renders or orphan-prunes it.
  const CONFIG_ID = '_config', CONFIG_SHARD = 'config';
  async function getConfig() { try { return await prim.readShard(CONFIG_ID, CONFIG_SHARD); } catch (e) { return null; } }
  async function putConfig(snapshot) { try { await prim.writeShard(CONFIG_ID, CONFIG_SHARD, snapshot); return true; } catch (e) { return false; } }
  // The portable, passphrase-ENCRYPTED secrets vault (secretsync.js) — another reserved blob. Only ciphertext ever
  // lands here; without the user's passphrase it is useless, so it's safe even in a cloud-backed store.
  const SECRETS_ID = '_secrets', SECRETS_SHARD = 'vault';
  async function getSecrets() { try { return await prim.readShard(SECRETS_ID, SECRETS_SHARD); } catch (e) { return null; } }
  async function putSecrets(blob) { try { await prim.writeShard(SECRETS_ID, SECRETS_SHARD, blob); return true; } catch (e) { return false; } }

  // The index of each of the user's mailboxes (lib/mailindex.js), a reserved blob per account. Unlike the two above, a
  // failure is not passed off as "nothing there": whoever reads it writes it back, and would lose the other devices'
  // share. null = not there; throws = cannot tell.
  const MAIL_ID = '_mail';
  async function getMail(name) {
    if (!(await prim.listShardNames(MAIL_ID, true)).includes(name)) return null;
    const j = await prim.readShard(MAIL_ID, name);
    if (!j) throw new Error('the shared mail index is there but could not be read');
    return j;
  }
  const putMail = (name, obj) => prim.writeShard(MAIL_ID, name, obj);

  async function clearSource(id) { await prim.removeSource(id).catch(() => {}); await prim.removeLegacy(id).catch(() => {}); }

  // Cheap presence hint for the "Load from store" badge — an existence probe, never a stored count: any shard
  // present (or a legacy blob with items) ⇒ the store has records for this source. One listing, no shard reads.
  async function hasItems(id) {
    const names = await prim.listShardNames(id).catch(() => []);
    if (names.length) return true;
    const legacy = await prim.readLegacy(id).catch(() => null);
    return !!(legacy && legacy.items && Object.keys(legacy.items).length);
  }

  return { loadSource, loadRange, saveSource, appendItems, listSources, clearSource, hasItems, getConfig, putConfig, getSecrets, putSecrets, getMail, putMail };
}

// Adapt a PATH-based backend (folder/dropbox/webdav/s3) to the semantic shard ops. The backend supplies plain
// file I/O over store-root-relative paths — shard names become `<id>/<name>.json`, the legacy blob `<id>.json`:
//   readJson(path)->obj|null   writeJson(path,obj)   removePath(path)   listDir(dir, strict)->[{name,isDir}]
//   listTree()->Set of every file path below the root, LOWERCASED  (optional: one listing for a search over many
//                    sources, instead of asking each for its files; used by loadRange only)
//   removeDir(dir)  (optional — else removeSource deletes each child file)
export function pathPrim(io, root = '') {
  const base = String(root).replace(/\/+$/, '');
  const join = (...parts) => [base, ...parts].filter((x) => x !== '' && x != null).join('/');
  const shardFile = (id, name) => join(id, name + '.json');
  const legacyFile = (id) => join(id + '.json');
  const isShard = (name) => /\.json$/.test(name) && name !== META + '.json';
  return {
    readShard: (id, name) => io.readJson(shardFile(id, name)),
    writeShard: (id, name, obj) => io.writeJson(shardFile(id, name), obj),
    removeShard: (id, name) => io.removePath(shardFile(id, name)),
    async listShardNames(id, strict) {
      if (strict && io.listTree) {
        const dir = join(id).toLowerCase() + '/';
        return [...await io.listTree()].filter((p) => p.startsWith(dir) && !p.slice(dir.length).includes('/')).map((p) => p.slice(dir.length)).filter(isShard).map((n) => n.slice(0, -5));
      }
      return (await io.listDir(join(id), strict).catch((e) => { if (strict) throw e; return []; })).filter((k) => !k.isDir && isShard(k.name)).map((k) => k.name.slice(0, -5));
    },
    async listSourceIds() {
      const s = new Set();
      for (const k of await io.listDir(join()).catch(() => [])) { if (k.isDir) s.add(k.name); else if (/\.json$/.test(k.name)) s.add(k.name.slice(0, -5)); }
      return [...s];
    },
    readLegacy: async (id, strict) => (strict && io.listTree && !(await io.listTree()).has(legacyFile(id).toLowerCase()) ? null : io.readJson(legacyFile(id))),
    removeLegacy: (id) => io.removePath(legacyFile(id)),
    async removeSource(id) {
      if (io.removeDir) await io.removeDir(join(id)).catch(() => {});
      else for (const k of await io.listDir(join(id)).catch(() => [])) if (!k.isDir) await io.removePath(join(id, k.name)).catch(() => {});
      await io.removePath(legacyFile(id)).catch(() => {});
    },
  };
}

export const _internals = { periodOf, META, UNDATED };
