// Searching the archive for the external `query` hook. The archive may be fifty sources with years of month files on
// a cloud backend, so this reads only the months a search spans, a few sources at a time, hands results over as they
// come, and names whatever it could not read — "nothing found" is a claim about the archive, not about a bad link.
// Pure: the reads are injected (lib/store.js#readRange).
import { outputsOf, storeKeyOf } from './outputs.js';
import { storeIdOf } from './instances.js';
import { canonicalize } from './normalize.js';
import { queryAccepts } from './exthooks.js';
import { hasNoDocument, isOwnCharge, rankCandidates } from './entrycard.js';
import { withDeadline } from './timeout.js';

export const CANDIDATE_CAP = 60;
const SOURCE_TIMEOUT_MS = 30000;

// The enabled sources to search, each with its streams. `source` narrows to a datasource id or an adapter id.
export function searchUnits(cfg, adapters, source) {
  const want = String(source || '').toLowerCase();
  return ((cfg && cfg.datasources) || []).filter((ds) => ds && ds.enabled && adapters[ds.adapter])
    .filter((ds) => !want || [ds.id, adapters[ds.adapter].id].some((x) => String(x || '').toLowerCase() === want))
    .map((ds) => {
      const adapter = adapters[ds.adapter];
      const streams = [...new Set(outputsOf(adapter).map((o) => o.stream))];
      return { id: ds.id, name: ds.name || adapter.name || ds.id, adapter, streams: streams.map((stream) => ({ stream, key: storeKeyOf(storeIdOf(ds, adapter), stream) })) };
    });
}

const liveRecords = (data) => Object.values((data && data.items) || {}).filter((e) => e && !e.gone && e.record && e.record.internalId != null).map((e) => e.record);

function candidatesOf(unit, stream, data, query) {
  const ownCharge = isOwnCharge(unit.adapter, stream), out = [];
  for (const r of liveRecords(data)) {
    const c = canonicalize(r);
    if (!queryAccepts(r, query, c.counterparty)) continue;
    out.push({ source: unit.id, sourceName: unit.name, stream, internalId: r.internalId, date: c.date, amount: c.amount, currency: c.currency, counterparty: c.counterparty, category: c.category, number: c.number, type: c.type, description: c.description, noDocument: hasNoDocument(unit.adapter, stream, r), ownCharge });
  }
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

// → { candidates, failed: [source names], done, total, aborted }. `onUpdate` gets the same plus `reading` (the names
// being read now) every time something moves. Once `signal` aborts, nothing more is started or reported.
export async function searchArchive({ units, query, readRange, concurrency, timeoutMs = SOURCE_TIMEOUT_MS, signal, onUpdate }) {
  const q = query || {}, range = { ...(q.dateFrom ? { from: q.dateFrom } : {}), ...(q.dateTo ? { to: q.dateTo } : {}) };
  const candidates = [], failed = [], reading = new Set();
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
        if (r.status === 'rejected' || (r.value && r.value.__partial)) whole = false;
        if (r.status === 'fulfilled') candidates.push(...candidatesOf(unit, unit.streams[i].stream, r.value, q));
      });
      if (!whole) failed.push(unit.name);
      reading.delete(unit); done++; tell();
    }
  };
  // Without both dates every month of a source is read (eight at a time each), so fewer sources share the line.
  const width = concurrency || (range.from && range.to ? 8 : 3);
  await Promise.all(Array.from({ length: Math.min(width, units.length) }, worker));
  return { candidates, failed, done, total: units.length, aborted: stopped() };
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
