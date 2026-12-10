// Identity continuity across a change of identifiers at the source.
//
// A site can start identifying the same data differently — a redesign, a new API, an account re-issued under a
// new id — and every record then arrives under an id the archive has never seen. Taken at face value that
// stores each one twice and delivers it again to every destination. Here, a listed record whose id is unknown
// INHERITS the id of a stored record of the same stream with the same NATURAL KEY, provided the listing did
// not already return that stored record under its own id. Each stored record is inherited at most once, so
// two identical charges on the same day remain two.
//
// The key is a list of record fields (dotted paths). Defaults exist per record SHAPE — never per site — and a
// source can declare its own (`identity: { naturalKey: [...] }`) or opt out (`identity: false`). Pure: no I/O.

const DEFAULT_KEYS = {
  transaction: ['group', 'date', 'amount', 'currency', 'description'],
  invoice: ['group', 'date', 'number', 'total', 'currency', 'description'],
  receipt: ['group', 'date', 'total', 'currency', 'store.name'],
};

export function naturalKeyFields(adapter) {
  if (!adapter) return null;
  const id = adapter.identity;
  if (id === false) return null;
  if (id && Array.isArray(id.naturalKey) && id.naturalKey.length) return id.naturalKey.slice();
  const shape = String(adapter.schema || '').split('@')[0];
  return DEFAULT_KEYS[shape] ? DEFAULT_KEYS[shape].slice() : null;
}

const get = (o, p) => String(p).split('.').reduce((x, k) => (x == null ? x : x[k]), o);
// A segment reflects what a value MEANS, not how it was painted: numbers canonical, text folded.
function seg(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return String(v);
  const s = String(v).trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s));
  return s.toLowerCase().replace(/\s+/g, ' ');
}
// `family` (optional, lib/accountlineage.js#familyFn) reads the account through its lineage, so a movement the
// site moved from a re-issued card to its successor keys the same under both cards.
export function naturalKeyOf(record, fields, family) {
  if (!record || !fields || !fields.length) return null;
  const date = record.date;
  if (!date) return null; // too thin to identify: never match on it
  const parts = fields.map((f) => seg(f === 'group' && typeof family === 'function' ? family(get(record, f) || '') : get(record, f)));
  if (parts.filter(Boolean).length < 2) return null;
  return parts.join('\u0001');
}

// docs: [{ internalId, record }] from a listing (mutated in place). stored: the stream's stored records
// ({ internalId, ...record, gone? }). Returns how many docs inherited a stored id.
export function adoptStoredIdentities(docs, stored, fields, family) {
  if (!fields || !Array.isArray(docs) || !docs.length || !Array.isArray(stored) || !stored.length) return 0;
  const listedIds = new Set(docs.map((d) => d && d.internalId).filter((x) => x != null).map(String));
  const storedIds = new Set(stored.map((r) => r && r.internalId).filter((x) => x != null).map(String));
  // Candidates: stored, alive, and NOT returned by this listing under their own id.
  const pool = new Map(); // key → [stored ids, oldest first as stored]
  for (const r of stored) {
    if (!r || r.gone || r.internalId == null || listedIds.has(String(r.internalId))) continue;
    const k = naturalKeyOf(r, fields, family);
    if (!k) continue;
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(String(r.internalId));
  }
  if (!pool.size) return 0;
  let n = 0;
  for (const d of docs) {
    if (!d || d.internalId == null || storedIds.has(String(d.internalId))) continue; // known id: nothing to do
    const k = naturalKeyOf(d.record || d, fields, family);
    const ids = k && pool.get(k);
    if (!ids || !ids.length) continue;
    const id = ids.shift();
    d.internalId = id;
    if (d.record && typeof d.record === 'object') d.record.internalId = id;
    n++;
  }
  return n;
}

// The delivery path: only when the listing holds ids this destination has never received does it read the
// archive (a cloud-backed archive is not free to read), then inherits stored identities as above. `isKnown`
// says whether an id was already delivered; `loadStored` returns the stream's stored records.
export async function adoptForDelivery(docs, isKnown, loadStored, fields, family) {
  if (!fields || !Array.isArray(docs) || !docs.some((d) => d && d.internalId != null && !isKnown(d.internalId))) return 0;
  let stored = [];
  try { stored = (await loadStored()) || []; } catch (e) { return 0; }
  return adoptStoredIdentities(docs, stored, fields, family);
}
