// A mailbox's index shared between the user's computers: one file per account in the canonical store (`_mail/…`),
// next to the documents, with the date of the last search. They travel TOGETHER on purpose: the date says how far back
// the next search may skip, which is only true for whoever also has what the earlier searches found.
// Only part of it is shared: an index holds every message a search looked at, most of them not invoices, and the archive
// is a plain file in the user's cloud. What goes there is what has a file, belongs to one of their sources or was filed
// by hand. The price, accepted: another computer may not propose a provider whose invoices are the message itself.
// The store's rule holds here too: read, merge, write — and a shared index that cannot be read is never written over.
import { chrome } from './ext.js';
import { getConfig, saveConfig } from './config.js';
import { getIndex, saveIndex, ruleMatches } from './collection.js';
import { derivedSources } from './mailbox.js';
import { getAdapters } from '../adapters/index.js';
import { getMailIndex, putMailIndex, getStoreConfig } from './store.js';

const FORMAT = 2; // 1 (0.11.5.1–.2, never released) shared the whole index
const STATE_KEY = 'habeas:mail-index-synced'; // { [collection id]: what this device and the store last agreed on }

// Content as text regardless of key order, and a short fingerprint of it.
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
function hash(s) { // cyrb53
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const same = (x, y) => canon(x) === canon(y);
const nameOf = (col) => col.def + '-' + hash(String(col.account).toLowerCase());

// The entries worth sharing, given the rules of the user's sources.
export function shareable(index, rules) {
  return Object.fromEntries(Object.entries(index || {}).filter(([, e]) => e && (e.attachment || e.contractBy === 'user' || rules.some((r) => ruleMatches(r, e)))));
}

// Two copies → one. Each entry as the copy with the later search has it (`first` on a tie), except for what the
// later search cannot know: a choice the user made by hand (the latest one), and a message found deleted since it was
// last seen, and the contract worked out for it: a computer without the source searches without filing anything.
// `drops(entry, contract)`: whether this device knows the entry's source and no longer has that contract in it.
export function mergeIndexes(first, second, drops = () => false) {
  const [a, b] = String(second.lastScan || '') > String(first.lastScan || '') ? [second, first] : [first, second];
  const index = { ...(b.index || {}) };
  for (const [id, x] of Object.entries(a.index || {})) {
    const y = index[id];
    if (!y) { index[id] = x; continue; }
    const m = { ...x };
    if (y.contractBy === 'user' && (x.contractBy !== 'user' || String(y.contractAt || '') > String(x.contractAt || ''))) {
      m.contract = y.contract; m.contractBy = 'user'; if (y.contractAt) m.contractAt = y.contractAt; else delete m.contractAt;
    }
    else if (y.contract && !x.contract && !drops(y, y.contract)) m.contract = y.contract;
    if (y.dismissed !== undefined && x.dismissed === undefined) m.dismissed = y.dismissed;
    if (x.gone && !y.gone && String(y.seenAt || '') > String(x.goneAt || '')) { delete m.gone; delete m.goneAt; m.seenAt = y.seenAt; }
    if (y.gone && !x.gone && String(y.goneAt || '') >= String(x.seenAt || '')) { m.gone = true; m.goneAt = y.goneAt; }
    index[id] = m;
  }
  return { index, lastScan: a.lastScan || b.lastScan || null };
}

// Bring one mailbox's index and the shared one together. Without `pull` it does nothing while this device's copy is
// the one last agreed on, so a local change costs one round trip and its echo none.
// → { status: 'ok' | 'same' | 'none' | 'unreadable', changed: whether this device received something }
export async function syncMailIndex(id, { pull = false } = {}) {
  const find = async () => ((await getConfig()).collections || []).find((c) => c.id === id);
  const col = await find();
  if (!col || !col.account) return { status: 'none', changed: false };
  const where = JSON.stringify(await getStoreConfig()) + nameOf(col);
  const agreed = async () => ((await chrome.storage.local.get(STATE_KEY))[STATE_KEY] || {});
  const sources = derivedSources(await getConfig(), await getAdapters());
  const rules = sources.map((d) => d.adapter.rule);
  const drops = (e, contract) => sources.some((d) => ruleMatches(d.adapter.rule, e) && !(d.ds.contracts || []).some((c) => c.id === contract));
  const sig = (c) => hash(where + FORMAT + canon([shareable(c.index, rules), c.lastScan || null])); // of what this device shares
  const last = (await agreed())[id];
  if (!pull && last && last === sig({ index: await getIndex(id), lastScan: col.lastScan })) return { status: 'same', changed: false };

  let shared;
  try { shared = await getMailIndex(nameOf(col)); } catch (e) { return { status: 'unreadable', changed: false }; }
  if (shared === undefined) return { status: 'none', changed: false }; // the archive lives only on this device
  if (shared && (shared.def !== col.def || shared.account !== col.account || !shared.index)) return { status: 'unreadable', changed: false };

  // This device's copy is read AFTER the wait: a search may have finished meanwhile. The date first, the index
  // second, so the date is never ahead of what it vouches for.
  const now = await find();
  if (!now) return { status: 'none', changed: false };
  const local = { lastScan: now.lastScan || null, index: await getIndex(id) };
  const theirs = shared ? { index: shared.index, lastScan: shared.lastScan || null } : null;
  const untouched = last && last === sig(local);
  const merged = !theirs ? local : untouched ? mergeIndexes(theirs, local, drops) : mergeIndexes(local, theirs, drops);
  const changed = !same(merged, local);
  if (changed) {
    if (!same(merged.index, local.index)) await saveIndex(id, merged.index);
    const cfg = await getConfig();
    cfg.collections = (cfg.collections || []).map((c) => (c.id === id && String(c.lastScan || '') <= String(merged.lastScan || '') ? { ...c, ...(merged.lastScan ? { lastScan: merged.lastScan } : {}), entries: Object.keys(merged.index).length } : c));
    await saveConfig(cfg);
  }
  if (!Object.keys(merged.index).length && !merged.lastScan) return { status: 'none', changed };
  // Added to what is shared already, which stays: the other computer may know a source this one has not received yet.
  const kept = theirs && shared.v >= FORMAT ? Object.keys(theirs.index) : [];
  const share = { ...shareable(merged.index, rules), ...Object.fromEntries(kept.map((k) => [k, merged.index[k]])) };
  const out = { index: share, lastScan: merged.lastScan };
  if (!theirs || !same(out, theirs)) await putMailIndex(nameOf(col), { v: FORMAT, def: col.def, account: col.account, ...out });
  await chrome.storage.local.set({ [STATE_KEY]: { ...(await agreed()), [id]: sig(merged) } });
  return { status: 'ok', changed };
}
