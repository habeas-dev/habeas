// The mail setup's share of the device-portable configuration (lib/configsync.js): which mailboxes the user connected
// (webmail + address), the senders they ignored, and the sources they confirmed from their mail (rules: data, no code).
// The index of messages and the date of the last search travel apart (lib/mailindex.js). What stays on each device:
// the session and the browser's permission — so a mailbox that arrives from another computer waits (`enabled: false`) for the user to activate it.
// Everything here is pure, and only adds: nothing a device has is ever dropped because another one lacks it.
import { isDerived, COLLECTION_HOST } from './derived.js';
import { isRemoved } from './config.js';

const boxKey = (c) => c.def + '|' + String(c.account || '').toLowerCase();
const by = (f) => (a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);
// Never trust the shared copy to be what it says: a mail source reads the local index and reaches no website.
const onlyMail = (a) => isDerived(a) && !!a.id && !!a.api && a.api.host === COLLECTION_HOST && !(a.match || []).length && !(a.crossDomainHosts || []).length;

// What this device shares. `stored` = its installed sources.
export function mailPart(cfg, stored) {
  const used = new Set((cfg.datasources || []).map((d) => d && d.adapter));
  return mergeMail({
    collections: (cfg.collections || []).filter((c) => c && c.def && c.account),
    dismissed: cfg.mailDismissed || [],
    sources: (stored || []).filter((a) => a && used.has(a.id)),
  }, null);
}

// Both sides together, in a fixed order (so equal content always reads equal). The newer version of a source wins.
export function mergeMail(a, b) {
  const boxes = new Map(), dismissed = new Set(), sources = new Map();
  for (const m of [a, b]) {
    for (const c of (m && m.collections) || []) if (c && c.def && c.account) boxes.set(boxKey(c), { def: c.def, account: String(c.account).toLowerCase() });
    for (const s of (m && m.dismissed) || []) dismissed.add(s);
    for (const s of (m && m.sources) || []) { if (!onlyMail(s)) continue; const had = sources.get(s.id); if (!had || String(s.version) > String(had.version)) sources.set(s.id, s); }
  }
  return { collections: [...boxes.values()].sort(by(boxKey)), dismissed: [...dismissed].sort(), sources: [...sources.values()].sort(by((s) => s.id)) };
}
export const sameMail = (a, b) => JSON.stringify(mergeMail(a, null)) === JSON.stringify(mergeMail(b, null));

const newId = (def) => def + '-' + Math.random().toString(36).slice(2, 7);

// This device's mailboxes plus the shared ones it lacks. One connected here but not searched yet has no address: it
// may be that very mailbox, so nothing of its webmail is added until it is known.
export function adoptBoxes(local, shared, removed) {
  const mine = local || [], on = mine.filter((c) => c.enabled !== false);
  const have = new Set(on.map(boxKey)), unnamed = new Set(on.filter((c) => !c.account).map((c) => c.def)), gone = new Set(removed || []);
  const out = mine.filter((c) => c.enabled !== false || !have.has(boxKey(c)));
  for (const c of out) have.add(boxKey(c));
  for (const c of shared || []) {
    const k = boxKey(c);
    if (have.has(k) || gone.has(k) || unnamed.has(c.def)) continue;
    have.add(k); out.push({ id: newId(c.def), def: c.def, account: c.account, enabled: false });
  }
  return out;
}

// Adopt the shared mail setup → { cfg, sources: the ones to install or update here }.
export function adoptMail(cfg, stored, shared) {
  if (!shared) return { cfg, sources: [] };
  const m = mergeMail(shared, null);
  const mine = new Map((stored || []).map((s) => [s.id, s]));
  const out = { ...cfg };
  const boxes = adoptBoxes(cfg.collections, m.collections, cfg.mailRemoved);
  if (boxes.length || cfg.collections) out.collections = boxes;
  const dismissed = [...new Set([...(cfg.mailDismissed || []), ...m.dismissed])];
  if (dismissed.length || cfg.mailDismissed) out.mailDismissed = dismissed;
  const sources = m.sources.filter((s) => { if (isRemoved(cfg, 'datasources', s.id)) return false; const had = mine.get(s.id); return !had || (isDerived(had) && String(s.version) > String(had.version)); });
  return { cfg: out, sources };
}

// Turn on a mailbox: the one waiting with this id, or a new one of webmail `def`. Forgets an earlier removal.
export function activateBox(cfg, { id, def }) {
  const cols = cfg.collections || [], hit = cols.find((c) => c.id === id), which = hit ? hit.def : def;
  return {
    ...cfg,
    collections: hit ? cols.map((c) => (c.id === id ? { ...c, enabled: true } : c)) : [...cols, { id: id || newId(def), def, enabled: true }],
    mailRemoved: (cfg.mailRemoved || []).filter((k) => !k.startsWith(which + '|')),
  };
}
// Remove a mailbox from THIS device, remembering it so the shared copy does not bring it back.
export function removeBox(cfg, id) {
  const col = (cfg.collections || []).find((c) => c.id === id);
  return {
    ...cfg,
    collections: (cfg.collections || []).filter((c) => c.id !== id),
    mailRemoved: [...new Set([...(cfg.mailRemoved || []), ...(col && col.account ? [boxKey(col)] : [])])],
  };
}
