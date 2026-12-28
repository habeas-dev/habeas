// The articles of an order, kept in its record as `items: [{ name, price?, returned? }]` so the archive can show them
// and find an order by them. A shop's list may only yield the order number (Amazon encrypts the rest), and then they
// come from the order's own detail: read back from a destination that holds it, else asked of the shop.
// `items: []` means "looked, and it names none"; absent means "not looked yet".
import { decodeEntities } from './extract.js';
import { makeDocGuard } from './docguard.js';
import { adoptDetailMeta, bakeLearned } from '../sinks/format.js';

const MAX_ITEMS = 100, MAX_NAME = 300, TITLE = 120;

export function itemsFromDetail(json) {
  return (Array.isArray(json && json.items) ? json.items : []).slice(0, MAX_ITEMS).map((it) => {
    const raw = it && (it.title || it.name);
    const name = typeof raw === 'string' ? decodeEntities(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
    return name ? { name, ...(it.price != null && it.price !== '' ? { price: it.price } : {}), ...(it.returned ? { returned: String(it.returned) } : {}) } : null;
  }).filter(Boolean);
}

const namesOf = (r) => (Array.isArray(r && r.items) ? r.items : []).map((it) => it && it.name).filter(Boolean);
export const itemNames = (r) => namesOf(r).join(' · ');
/** «Cable USB», or with several `more('Cable USB', 2)`. */
export function itemsTitle(r, more) {
  const names = namesOf(r);
  if (!names.length) return '';
  const first = names[0].length > TITLE ? names[0].slice(0, TITLE).trimEnd() + '…' : names[0];
  return names.length > 1 ? more(first, names.length - 1) : first;
}

export const lacksItems = (record) => !!record && !Array.isArray(record.items);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Learn the articles of `docs` ({ internalId, date?, record }, lacking them), newest first.
//   kept(doc) → { ext:'json', blob } | null   the detail, from a destination
//   ask(doc)  → the same, from the shop: one at a time, `gapMs` apart, at most `max` per run
//   save(entries)                             called every few dozen, so an interruption loses little
// Two failures in a row (no answer, an error, a login page) end the asking: the next run goes on from there.
export async function learnItems({ docs, kept, ask, save, signal, onProgress, max = 40, gapMs = 500 }) {
  const stopped = () => !!(signal && signal.aborted);
  const queue = docs.map((d) => ({ ...d, date: d.date ?? d.record.date, record: { ...d.record } })).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  let learned = 0, pending = [], saving = Promise.resolve();
  const flush = () => { const batch = pending; pending = []; if (batch.length) saving = saving.then(() => save(batch)); return saving; };
  const take = async (d, art) => {
    if (!art || !art.blob) return false;
    await adoptDetailMeta(d, [{ ext: 'json', blob: art.blob }]);
    if (lacksItems(d.record)) {
      // Without articles it still counts if it is an order at all; a login page has neither date nor total.
      let j = null; try { j = JSON.parse(await art.blob.text()); } catch (e) { /* not a detail */ }
      if (!j || !(/^\d{4}-\d{2}-\d{2}/.test(j.date || '') || typeof j.total === 'number')) return false;
      d.record.items = [];
    }
    pending.push({ internalId: d.internalId, record: bakeLearned(d) }); learned++;
    if (pending.length >= 100) await flush();
    return true;
  };

  let left = queue;
  if (kept) {
    left = []; let next = 0, done = 0;
    await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => {
      while (next < queue.length && !stopped()) {
        const d = queue[next++];
        const ok = await take(d, await Promise.resolve(kept(d)).catch(() => null)).catch(() => false);
        if (!ok) left.push(d);
        if (onProgress) onProgress({ from: 'kept', done: ++done, total: queue.length });
      }
    }));
    left.sort((a, b) => queue.indexOf(a) - queue.indexOf(b));
  }
  if (ask) {
    const guard = makeDocGuard(), batch = left.slice(0, max);
    let failures = 0;
    for (const [i, d] of batch.entries()) {
      if (stopped() || failures >= 2 || guard.stalled) break;
      if (i && gapMs) await sleep(gapMs);
      if (onProgress) onProgress({ from: 'site', done: i + 1, total: batch.length });
      let ok = false;
      try { ok = await take(d, await ask(d)); } catch (e) { guard.failed(e); }
      failures = ok ? 0 : failures + 1;
    }
  }
  await flush();
  return learned;
}
