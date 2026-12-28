// Canonical store — portable, self-contained format (see docs/canonical-store.md). Keyed by source then
// by internalId so merges are a union by id (data is append-mostly). Pure functions only: no I/O, no clock
// — callers stamp `at` — so the format is trivially testable and identical across every backend.
//
//   store[sourceId] = { meta, items: { [internalId]: entry } }
//   entry = { record, docAvailable?, gone?, goneReason?, goneAt?, at }
//
// Tombstones (`gone`) are never hard-deleted, so an enumeration glitch can't resurrect an item as "new".

// Latest-timestamp of an entry (a captured `at` or a tombstone `goneAt`) — the last-write-wins clock.
const ts = (e) => (e && (e.goneAt && e.goneAt > (e.at || '') ? e.goneAt : e.at)) || '';

// Keep only the known entry fields (drop anything a caller passed by accident).
export function cleanEntry(e) {
  const o = { record: e.record, at: e.at || '' };
  if (e.docAvailable != null) o.docAvailable = !!e.docAvailable;
  if (e.gone) { o.gone = true; o.goneReason = e.goneReason || 'unknown'; o.goneAt = e.goneAt || e.at || ''; }
  // srcVersion: the SOURCE (adapter) version that last built/re-processed this record. Store metadata (NOT part
  // of the delivered record), so a future migration knows what normalization each record was last touched with
  // — e.g. whether a field is in an older scale — without re-deriving. Absent = unknown/legacy (treat as oldest).
  if (e.srcVersion != null && e.srcVersion !== '') o.srcVersion = String(e.srcVersion);
  // The version that ORIGINALLY wrote this record, kept once re-normalization has overwritten srcVersion
  // with the current one. Without it, a copy left behind by an identity change is indistinguishable from
  // the copy that replaced it — which is exactly how a doubled archive reported nothing to tidy up.
  if (e.srcVersionOrig != null && e.srcVersionOrig !== '') o.srcVersionOrig = String(e.srcVersionOrig);
  return o;
}

// Merge two entries for the same id: the one with the later timestamp wins wholesale (LWW register). A
// later tombstone wins over an older capture; a genuinely-later re-capture un-tombstones (item reappeared)
// — EXCEPT for a `superseded` tombstone, which is permanent. That one records
// a judgement about identity: the source changed how it names a movement, so this id is one it can never
// produce again. The old copy also survives in the manifest already delivered to the destination, which is
// additive and is read back by "recover data from destination"; read back with a fresh timestamp it would
// beat its own tombstone and the duplicates would return. Ordinary tombstones stay last-write-wins: a
// document that disappeared from a listing and genuinely comes back is an event, not a judgement.
const isSuperseded = (e) => !!(e && e.gone && e.goneReason === 'superseded');
// What a later record must not undo. A shop whose list only gives the year yields a bare record on every listing: over
// one already completed from the order's page it adds nothing, so the known one stays. And the articles learned of an
// order (lib/orderitems.js) stay when a later record does not carry them.
export function keepKnown(next, prev) {
  if (!next || !prev || typeof next !== 'object' || typeof prev !== 'object') return next;
  const nd = String(next.date || ''), pd = String(prev.date || '');
  const bare = nd.length < 10 && pd.length > nd.length && pd.startsWith(nd) && nd !== '';
  const r = bare ? { ...next, ...Object.fromEntries(Object.entries(prev).filter(([, v]) => v != null && v !== '')) } : next;
  const has = (x) => Array.isArray(x.items) && x.items.length > 0;
  return Array.isArray(prev.items) && !has(r) && (has(prev) || r.items === undefined) ? { ...r, items: prev.items } : r;
}
// Does `rec` (read back from a destination) say anything the archived record does not already say? Empty fields and the
// index's own `pdf` mark do not count, nor does a coarser date.
export function addsTo(stored, rec) {
  if (!stored) return true;
  const flat = (v) => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] != null && v[k] !== '').map((k) => [k, flat(v[k])])) : v);
  const same = (a, b) => JSON.stringify(flat(a)) === JSON.stringify(flat(b));
  return Object.entries(rec).some(([k, v]) => k !== 'pdf' && v != null && v !== '' && !same(v, stored[k])
    && !(k === 'date' && String(stored.date || '').startsWith(String(v))));
}
function mergeEntry(a, b) {
  if (isSuperseded(a) && !isSuperseded(b)) return cleanEntry(a); // permanent: never revived by a later write
  const [next, prev] = ts(b) >= ts(a) ? [b, a] : [a, b];
  const e = cleanEntry(next);
  if (e.record && prev.record) e.record = keepKnown(e.record, prev.record);
  return e;
}

export function emptySource(meta) { return { meta: meta || {}, items: {} }; }

// Merge `entries` (each { internalId, record, at, docAvailable?, gone?, goneReason?, goneAt? }) into a
// source's data (creating it if absent). Returns the same object (mutated) for convenience.
export function mergeItems(sourceData, entries, meta) {
  const s = sourceData && sourceData.items ? sourceData : emptySource(meta);
  if (meta) s.meta = { ...s.meta, ...meta };
  for (const e of entries || []) {
    if (!e || e.internalId == null) continue;
    const id = String(e.internalId);
    const next = cleanEntry(e);
    s.items[id] = s.items[id] ? mergeEntry(s.items[id], next) : next;
  }
  return s;
}

// Union two whole sources (for moving/rehydrating a store between backends). Never clobbers; merges by id.
export function mergeSources(into, from) {
  const s = into && into.items ? into : emptySource(from && from.meta);
  if (from && from.meta) s.meta = { ...from.meta, ...s.meta };
  for (const [id, e] of Object.entries((from && from.items) || {})) s.items[id] = s.items[id] ? mergeEntry(s.items[id], e) : cleanEntry(e);
  return s;
}

// Project a source's live records for a sink: not gone, not already delivered (ledger map), and accepted
// (predicate over the record). Newest first by record.date. This is the data a projection/consumer gets.
// The result is an ARRAY, as every caller expects, carrying one extra non-enumerable mark: `partial`, set
// when the assembly it came from could not be read in full. A shard that fails to load is not an empty
// month — but shown without saying so, that is exactly what it looks like, and someone watches a month of
// their archive vanish. Non-enumerable so nothing that iterates, spreads or serializes the array changes.
export function project(sourceData, { delivered, accepts } = {}) {
  const mark = (arr) => Object.defineProperty(arr, 'partial', { value: !!(sourceData && sourceData.__partial), enumerable: false, configurable: true });
  if (!sourceData || !sourceData.items) return mark([]);
  const out = [];
  for (const [id, e] of Object.entries(sourceData.items)) {
    if (e.gone) continue;
    if (delivered && delivered[id]) continue;
    if (accepts && !accepts(e.record)) continue;
    out.push(e.record);
  }
  return mark(out.sort((a, b) => ((a && a.date) || '') < ((b && b.date) || '') ? 1 : -1));
}

// Per-sink derived views over a source (gone × ledger). Computed, never stored.
export function views(sourceData, delivered) {
  const d = delivered || {};
  const v = { pending: [], archived: [], missed: [], live: 0, gone: 0 };
  for (const [id, e] of Object.entries((sourceData && sourceData.items) || {})) {
    if (e.gone) { v.gone++; (d[id] ? v.archived : v.missed).push(id); }
    else { v.live++; if (!d[id]) v.pending.push(id); }
  }
  return v;
}
