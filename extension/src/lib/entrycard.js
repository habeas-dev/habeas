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

// The picker's list: own charges last, each group in the order it came, cut only after ordering.
export function rankCandidates(cands, cap) {
  return [...cands.filter((c) => !c.ownCharge), ...cands.filter((c) => c.ownCharge)].slice(0, cap);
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

// The stored entry with this id, looked up in every stream of the given store ids. null when it is not there, was
// removed, or could not be read.
export async function findEntry(bases, internalId, { listSources, getSource }) {
  for (const key of (await listSources()) || []) {
    const [base, ...rest] = String(key).split(':');
    if (!bases.includes(base)) continue;
    const src = await getSource(key).catch(() => null);
    const items = (src && src.items) || {};
    const e = Object.hasOwn(items, String(internalId)) ? items[String(internalId)] : null;
    if (e && !e.gone && e.record) return { stream: rest.join(':'), record: e.record };
  }
  return null;
}
