// Searching the archive for the external `query` hook. The archive may be fifty sources with years of month files on
// a cloud backend, so this reads only the months a search spans, a few sources at a time, hands results over as they
// come, and names whatever it could not read — "nothing found" is a claim about the archive, not about a bad link.
// Pure: the reads are injected (lib/store.js#readRange).
import { outputsForSink, outputsOf, storeKeyOf } from './outputs.js';
import { storeIdOf } from './instances.js';
import { canonicalize } from './normalize.js';
import { queryAccepts } from './exthooks.js';
import { hostOf } from '../adapters/validate.js';
import { matchAmount } from './fxmatch.js';
import { hasNoDocument, isOwnCharge, rankCandidates } from './entrycard.js';
import { tellApart } from './derived.js';
import { withDeadline } from './timeout.js';
import { itemNames } from './orderitems.js';
import { entryDetails } from './pointerdetails.js';

export const CANDIDATE_CAP = 60;
const SOURCE_TIMEOUT_MS = 30000;

// The sources the window offers. Each is a unit: { id, source, name, adapter, streams, imported?, unknown? }.
// Bank and card movements the asking site already receives (`imported`) are the very charge it is asking about, so
// they are a unit apart, left out unless asked for; the rest of that bank — its statements — still counts.
//   host       the site asking; its destinations are the sinks on that host
//   delivered  { datasourceId: true } where something was ever delivered to one of them, route or not
//   accepts    (sink, effective adapter) → bool: which streams that destination takes
//   byEmail    how to name an email source called like another one
//   wanted     ids the site asked for; one that matches nothing becomes an empty, `unknown` unit
const sameId = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
export const sinksOfHost = (cfg, host) => ((cfg && cfg.sinks) || []).filter((s) => host && s.type === 'http' && hostOf(s.url || '') === host);
export function searchUnits(cfg, adapters, { host = '', delivered = {}, accepts, wanted = [], byEmail } = {}) {
  const sinks = sinksOfHost(cfg, host), sinkIds = new Set(sinks.map((s) => s.id)), units = [];
  const list = ((cfg && cfg.datasources) || []).map((ds) => ({ ds, adapter: ds && ds.enabled && adapters[ds.adapter] })).filter((x) => x.adapter);
  const names = tellApart(list.map(({ ds, adapter }) => ({ name: ds.name || adapter.name || ds.id, adapter })), byEmail);
  for (const [i, { ds, adapter }] of list.entries()) {
    const goes = delivered[ds.id] || ((cfg && cfg.routes) || []).some((r) => r && r.datasource === ds.id && sinkIds.has(r.sink));
    const taken = new Set(goes ? sinks.flatMap((s) => outputsForSink(adapter, s, accepts).map((o) => o.stream)) : []);
    const streams = [...new Set(outputsOf(adapter).map((o) => o.stream))].map((stream) => ({ stream, key: storeKeyOf(storeIdOf(ds, adapter), stream) }));
    const isIn = (s) => taken.has(s.stream) && isOwnCharge(adapter, s.stream);
    const kept = streams.filter((s) => !isIn(s)), imported = streams.filter(isIn);
    const unit = { id: ds.id, source: ds.id, name: names[i], adapter };
    if (kept.length) units.push({ ...unit, streams: kept });
    if (imported.length) units.push({ ...unit, id: kept.length ? ds.id + '#' + imported.map((s) => s.stream).join('+') : ds.id, streams: imported, imported: true, part: kept.length > 0 });
  }
  for (const w of wanted) if (!units.some((u) => isWanted(u, w))) units.push({ id: '?' + w, source: w, name: w, streams: [], unknown: true });
  return units;
}
const isWanted = (u, w) => sameId(u.source, w) || sameId(u.adapter && u.adapter.id, w);
// Ticking a source means «only there», so with nothing ticked everything is searched but the already imported.
// When the window opens only what the site asked for is ticked.
export const tickedAtStart = (units, wanted = []) => new Set(units.filter((u) => wanted.some((w) => isWanted(u, w))).map((u) => u.id));
export const unitsToSearch = (units, ticked) => units.filter((u) => (ticked.size ? ticked.has(u.id) : !u.imported && !u.unknown));

const liveRecords = (data) => Object.values((data && data.items) || {}).filter((e) => e && !e.gone && e.record && e.record.internalId != null).map((e) => e.record);

function candidatesOf(unit, stream, data, query) {
  const ownCharge = isOwnCharge(unit.adapter, stream), out = [];
  for (const r of liveRecords(data)) {
    const c = canonicalize(r);
    if (!queryAccepts(r, { ...query, amount: undefined }, c.counterparty)) continue; // dates and text; the amount, across currencies, below
    const m = matchAmount(r, query);
    if (!m) continue;
    out.push({ match: m.kind, off: m.off, ...(m.kind === 'converted' ? { converted: Math.round(m.value * 100) / 100, convertedCurrency: m.currency } : {}), source: unit.source, sourceName: unit.name, stream, internalId: r.internalId, date: c.date, amount: c.amount, currency: c.currency, counterparty: c.counterparty, category: c.category, number: c.number, type: c.type, description: c.description || itemNames(r), noDocument: hasNoDocument(unit.adapter, stream, r), ownCharge, ...(query.details ? { entry: entryDetails(r) } : {}) });
  }
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

// → { candidates, failed: [source names], done, total, aborted }. `onUpdate` gets the same plus `reading` (the names
// being read now) every time something moves. Once `signal` aborts, nothing more is started or reported.
export async function searchArchive({ units, query, readRange, concurrency, timeoutMs = SOURCE_TIMEOUT_MS, signal, onUpdate }) {
  const q = query || {}, range = { ...(q.dateFrom ? { from: q.dateFrom } : {}), ...(q.dateTo ? { to: q.dateTo } : {}) };
  const candidates = [], failed = [], why = [], reading = new Set();
  let done = 0, next = 0;
  const stopped = () => !!(signal && signal.aborted);
  const tell = () => { if (!stopped() && onUpdate) onUpdate({ candidates: [...candidates], failed: [...failed], reading: [...reading].map((u) => u.name), done, total: units.length }); };
  const worker = async () => {
    while (next < units.length && !stopped()) {
      const unit = units[next++];
      reading.add(unit); tell();
      const results = await Promise.allSettled(unit.streams.map((s) => withDeadline(Promise.resolve().then(() => readRange(s.key, range)), timeoutMs, unit.name)));
      if (stopped()) return;
      let whole = true;
      results.forEach((r, i) => {
        if (r.status === 'rejected' || (r.value && r.value.__partial)) { whole = false; why.push(r.status === 'rejected' ? String((r.reason && r.reason.message) || r.reason) : r.value.__why || ''); }
        if (r.status === 'fulfilled') candidates.push(...candidatesOf(unit, unit.streams[i].stream, r.value, q));
      });
      if (!whole) failed.push(unit.name);
      reading.delete(unit); done++; tell();
    }
  };
  // Without both dates every month of a source is read (eight at a time each), so fewer sources share the line.
  const width = concurrency || (range.from && range.to ? 8 : 3);
  await Promise.all(Array.from({ length: Math.min(width, units.length) }, worker));
  return { candidates, failed, why, done, total: units.length, aborted: stopped() };
}

export const candKey = (c) => JSON.stringify([c.source, c.stream || '', String(c.internalId)]);

// What the window lists: ranked and cut, plus anything ticked that the cut would hide — never link the unseen.
export function visibleCandidates(all, cap, selected) {
  const top = rankCandidates(all, cap), keys = new Set(top.map(candKey));
  return [...top, ...all.filter((c) => selected.has(candKey(c)) && !keys.has(candKey(c)))];
}

// The live records behind ticked entries of one stream, re-read from the archive: first the months they are dated
// in, then — only for one not found there — the whole stream. Throws when the archive cannot be read.
export async function readPicked(key, picks, readRange) {
  const missing = new Set(picks.map((p) => String(p.internalId))), out = [];
  const take = (data) => { for (const r of liveRecords(data)) if (missing.delete(String(r.internalId))) out.push(r); };
  const gone = (data) => { for (const [id, e] of Object.entries((data && data.items) || {})) if (e && e.gone) missing.delete(id); };
  const days = new Map(picks.map((p) => [String(p.date || '').slice(0, 7), String(p.date || '').slice(0, 10)]).filter(([, d]) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  for (const data of await Promise.all([...days.values()].map((d) => readRange(key, { from: d, to: d })))) { take(data); gone(data); }
  if (missing.size) {
    const data = await readRange(key, {});
    take(data);
    if (missing.size && data && data.__partial) throw new Error('the archive could not be read in full');
  }
  return out;
}
