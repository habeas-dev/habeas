// What Habeas can say about an archived entry without its file: the facts of the record itself, whether a document
// was ever to be expected, and how useful the entry is to someone asking "what was this charge?".
// Pure: the store reads are injected, and nothing here builds markup (the pages write everything as text).
import { artifactKinds } from '../runtime/inventory.js';
import { outputsOf, resolveOutput } from './outputs.js';
import { canonicalize } from './normalize.js';
import { isDerived } from './derived.js';
import { isMailRecord } from './mailfetch.js';

// True ONLY when it is certain this entry has no document: its source declares none for that stream, or the mail it
// was read from carried no attachment. A source that does have documents may have none for one entry (a receipt
// past its retention), but that is not recorded anywhere, so it is never claimed.
export function hasNoDocument(adapter, stream, record) {
  if (!adapter) return false;
  if (isDerived(adapter)) return isMailRecord(record) && !record.extra.attachment;
  return !outputsOf(adapter).filter((o) => o.stream === (stream || ''))
    .some((o) => artifactKinds(resolveOutput(adapter, o.id)).some((k) => k.kind === 'document'))
    && outputsOf(adapter).some((o) => o.stream === (stream || ''));
}

// Is an entry of this stream usually the very charge being asked about? A bank or card movement is; a source whose
// movements name who was really paid (PayPal, behind the bank's "PAYPAL *…") declares `explainsCharges: true`.
const MONEY = new Set(['banking', 'card', 'loan', 'investment']);
export function isOwnCharge(adapter, stream) {
  const eff = resolveOutput(adapter, stream || '');
  if (!eff || eff.explainsCharges) return false;
  return /^(transaction|investment)@/.test(eff.schema || '') && (eff.categories || []).some((c) => MONEY.has(c));
}

// The picker's list, ordered and only then cut: the exact amount, then converted ones by closeness, then own charges,
// and at the end what could not be compared for want of an exchange rate. Otherwise, in the order it came.
const MATCH_ORDER = { any: 0, exact: 0, nocurrency: 1, converted: 2, norate: 9 };
const rank = (c) => (MATCH_ORDER[c.match] || 0) + (c.ownCharge && c.match !== 'norate' ? 4 : 0);
export function rankCandidates(cands, cap) {
  return [...cands].sort((a, b) => rank(a) - rank(b) || (a.match === 'converted' && b.match === 'converted' ? a.off - b.off : 0)).slice(0, cap);
}

// The entry's address at the service (a mail invoice: its message in the webmail), as stored.
export const sourceUrlOf = (r) => r.sourceUrl || r.url || (isMailRecord(r) ? r.extra.messageUrl || null : null);

const filled = (v) => v != null && v !== '';
const text = (v) => (v && typeof v === 'object' ? text(v.name ?? v.label) : filled(v) ? String(v) : '');
const http = (u) => { try { const p = new URL(String(u)); return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : null; } catch (e) { return null; } };

// The stored record as an ordered list of [key, value], its line items and a link. Absent facts are left out.
export function cardModel(record) {
  const r = record || {};
  const c = canonicalize(r);
  const amount = [r.amount, r.total, c.amount].find((v) => typeof v === 'number' && Number.isFinite(v));
  const fields = [
    ['merchant', text(c.counterparty) || text(r.issuer)],
    ['date', String(r.date || '').slice(0, 10)],
    ['amount', amount],
    ['description', text(r.description)],
    ['number', text(r.number)],
    ['account', text(r.group) || text(r.account)],
    ['type', text(r.type)],
  ].filter(([, v]) => filled(v));
  const items = (Array.isArray(r.items) ? r.items : []).filter((it) => it && typeof it === 'object').map((it) => {
    const o = {};
    const name = text(it.name ?? it.title ?? it.description); if (name) o.name = name;
    if (filled(it.quantity)) o.quantity = it.quantity;
    const price = it.total ?? it.price; if (filled(price)) o.price = price;
    return o;
  }).filter((o) => o.name || o.price != null);
  return { fields, currency: r.currency || '', items, url: http(sourceUrlOf(r)) };
}

const pickLive = (key, data, id) => {
  const items = (data && data.items) || {}, e = Object.hasOwn(items, String(id)) ? items[String(id)] : null;
  return e && !e.gone && e.record ? { stream: String(key).split(':').slice(1).join(':'), record: e.record } : null;
};

// The entry as last read on this device (display only: it may be out of date), or null.
export async function findCached(keys, internalId, lastSeen) {
  for (const key of keys) {
    const hit = pickLive(key, await lastSeen(key).catch(() => null), internalId);
    if (hit) return { ...hit, key };
  }
  return null;
}

// The stored entry with this id, in any stream of the given store ids. null when it is not there, was removed, or
// could not be read. `keys` are the streams the source declares: asked first, all at once. When this device already
// knows the entry's date, its month alone is read; the whole source only if it is not there.
export async function findEntry(bases, internalId, { listSources, getSource, keys = [], lastSeen, readRange }) {
  if (lastSeen && readRange) {
    const known = await findCached(keys, internalId, lastSeen), day = String((known && known.record.date) || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const hit = pickLive(known.key, await readRange(known.key, { from: day, to: day }).catch(() => null), internalId);
      if (hit) return hit;
    }
  }
  const read = async (key) => pickLive(key, await getSource(key).catch(() => null), internalId);
  const hit = (await Promise.all(keys.map(read))).find(Boolean);
  if (hit) return hit;
  for (const key of (await listSources()) || []) {
    if (keys.includes(key) || !bases.includes(String(key).split(':')[0])) continue;
    const other = await read(key);
    if (other) return other;
  }
  return null;
}
