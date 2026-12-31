// Running mail collections (EMAIL-SOURCE.md §3.1): index a signed-in mailbox, then refresh every derived source
// from the index through the ordinary lister — so their records reach the canonical store (and from there the
// Archive, routes and query) exactly like any website source's. Dependencies are injected so the whole run is
// testable without a browser; background.js supplies the real ones.
import gmail from '../adapters/collections/gmail.js';
import outlook from '../adapters/collections/outlook.js';
import yahoo from '../adapters/collections/yahoo.js';
import icloud from '../adapters/collections/icloud.js';
import { checkHosts } from '../adapters/validate.js';
import { indexCollection, resolveAccount, collectionNet, getIndex, saveIndex, hasSession } from './collection.js';
import { isDerived, healDerivedLabels, contractSelection } from './derived.js';
import { ruleMatches } from './collection.js';
import { discoverContracts, applyContracts, assignByAliases } from './contracts.js';
import { isDateLike } from './extract.js';

export const COLLECTION_DEFS = { [gmail.id]: gmail, [outlook.id]: outlook, [yahoo.id]: yahoo, [icloud.id]: icloud };
export const collectionDef = (id) => COLLECTION_DEFS[id] || null;
export const DAY_MS = 86400000;

// Every collection index this browser holds, merged: a derived source does not care which mailbox an invoice
// arrived in, and the same invoice in two mailboxes has the same Message-ID, so it counts once.
export async function unionIndex(collections, get = getIndex) {
  const out = {};
  for (const c of collections || []) Object.assign(out, await get(c.id));
  return out;
}

// How far back this scan goes: the definition's full window the first time; afterwards since the last scan, plus
// a week of overlap (late-arriving mail, a scan interrupted before its end).
export function scanWindow(col, def, now = Date.now()) {
  if (!col.lastScan) return (def.api.list.windows || {}).max || '3y';
  const days = Math.ceil((now - Date.parse(col.lastScan)) / DAY_MS) + 7;
  return Math.max(8, days) + 'd';
}

// How long each phase of a search takes: lap(name) charges to it the time since the previous lap.
export function phaseClock(now = Date.now) {
  const ms = {}; let at = now();
  return { ms, now, lap(name) { const t = now(); ms[name] = (ms[name] || 0) + t - at; at = t; } };
}

// deps: { cfg, adapters, resolveNet(def), getTab(tabId), loadAuth(def), listInto(adapter, opts), saveCollection(col),
//         readPdf?(net) → (url) → pdfInfo, getIdx?, saveIdx?, now? }
export async function runCollection(col, deps) {
  const clock = deps.clock || phaseClock();
  deps = { ...deps, clock };
  const def = collectionDef(col.def);
  if (!def) return { status: 'unknown' };
  const net = await deps.resolveNet(def);
  if (!net) return { status: 'notab' };
  const tab = await deps.getTab(net.tabId);
  const auth = await deps.loadAuth(def);
  const report = (p) => { if (deps.onProgress) { try { deps.onProgress(p); } catch (e) {} } };
  if (!hasSession(def, auth)) {
    // Fresh headers from a background tab of the webmail, then one more try (never a loop).
    if (deps.refreshSession && !deps.sessionRefreshed) report({ phase: 'session' });
    if (deps.refreshSession && !deps.sessionRefreshed && (await deps.refreshSession(def))) return runCollection(col, { ...deps, sessionRefreshed: true });
    return { status: 'nosession' };
  }
  clock.lap('session');
  const acct = await resolveAccount(def, tab || {}, net, auth);
  if (!acct) return { status: 'noaccount' };
  if (col.account && col.account !== acct.account) return { status: 'otheraccount' };
  const derived = derivedSources(deps.cfg, deps.adapters);
  let res;
  try {
    res = await indexCollection({
      def, collectionId: col.id, account: acct.account, u: acct.u, ctx: acct.ctx || null, auth, net,
      max: scanWindow(col, def, deps.now), rules: derived.map((d) => d.adapter.rule),
      readPdf: deps.readPdf, extFetch: deps.extFetch, signal: deps.signal, onProgress: deps.onProgress,
      getIdx: deps.getIdx || getIndex, saveIdx: deps.saveIdx || saveIndex,
    });
  } catch (e) {
    // The webmail refusing a request (400/401/403) means the captured session went stale: refresh once, retry.
    clock.lap('mail');
    if (!/\b(400|401|403)\b/.test(String((e && e.message) || ''))) throw e;
    if (deps.refreshSession && !deps.sessionRefreshed) report({ phase: 'session' });
    if (deps.refreshSession && !deps.sessionRefreshed && (await deps.refreshSession(def))) return runCollection(col, { ...deps, sessionRefreshed: true });
    return { status: 'nosession' };
  }
  clock.lap('mail');
  report({ phase: 'sort' });
  await deps.saveCollection({ ...col, account: acct.account, lastScan: new Date(deps.now || Date.now()).toISOString(), entries: res.total });
  await updateContracts(deps);
  clock.lap('contracts');
  const refreshed = await refreshDerived(deps);
  clock.lap('sources');
  return { status: 'ok', ...res, derived: refreshed, ms: clock.ms };
}

// The enabled datasources whose adapter is a derived source.
export function derivedSources(cfg, adapters) {
  return ((cfg && cfg.datasources) || []).filter((d) => d && d.enabled && isDerived(adapters[d.adapter])).map((ds) => ({ ds, adapter: adapters[ds.adapter] }));
}

// Up to `cap` of `fn(item)` at once, begun now; → one promise per item, in order, that never rejects (null instead).
function readAhead(items, cap, fn) {
  let free = cap; const waiting = [];
  const turn = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((go) => waiting.push(go)));
  const done = () => { const next = waiting.shift(); if (next) next(); else free++; };
  return items.map((x) => turn().then(() => fn(x)).catch(() => null).finally(done));
}

// List every enabled derived source from the union of the indexes into the canonical store. What the archive already
// has of each (deps.readStored) is read ahead, several at once: in a cloud that wait was most of a search. They are
// still listed and written one at a time, since both the archive and the config are read, merged and written.
export async function refreshDerived(deps) {
  healDerivedLabels(deps.cfg); // in memory: a source saved by a broken build still lists (startup persists the repair)
  const derived = derivedSources(deps.cfg, deps.adapters);
  if (!derived.length) return [];
  const idx = await unionIndex(deps.cfg.collections, deps.getIdx || getIndex);
  const out = [], now = (deps.clock || {}).now || Date.now;
  const ahead = deps.readStored ? readAhead(derived, 4, ({ ds, adapter }) => deps.readStored(ds, adapter)) : [];
  for (const [i, { ds, adapter }] of derived.entries()) {
    const t0 = now();
    try {
      const stored = await ahead[i];
      const r = await deps.listInto(adapter, { ds, auth: {}, net: collectionNet(idx, adapter.rule, ds.contracts || []), ...(stored ? { stored } : {}) });
      out.push({ ds: ds.id, listed: r.listed, new: r.new, accounts: r.accounts, ms: now() - t0 });
    } catch (e) { out.push({ ds: ds.id, error: (e && e.message) || String(e) }); }
  }
  return out;
}

// Merge a fresh discovery into the contracts a datasource already knows: the user's names stay; a discovered
// contract that continues a known one (its lineage or aliases contain the known id) keeps the known id; new
// contracts are appended (the lister then announces them like a new bank account).
export function mergeContracts(known, found) {
  const out = (known || []).map((c) => ({ ...c }));
  const idMap = {};
  for (const f of found || []) {
    const hit = out.find((k) => k.id === f.id || (f.lineage || []).includes(k.id) || (f.aliases || []).includes(k.id) || (k.aliases || []).includes(f.id));
    if (hit) {
      idMap[f.id] = hit.id;
      hit.aliases = [...new Set([...(hit.aliases || []), ...(f.aliases || []), ...(f.id !== hit.id ? [f.id] : [])])];
      if (f.lineage) hit.lineage = [...new Set([...(hit.lineage || []), ...f.lineage])];
    } else { out.push({ id: f.id, label: f.label, aliases: f.aliases || [f.id], ...(f.lineage ? { lineage: f.lineage } : {}) }); idMap[f.id] = f.id; }
  }
  return { contracts: out, idMap };
}

// The datasource of a source confirmed from the mail. One that already exists under that id (made on another computer)
// keeps the contracts the user named there. Returns { ds, assign } — the assignments, by the ids that stay.
export function mergeDerivedDs(existing, adapter, found) {
  const { contracts, idMap } = mergeContracts((existing && existing.contracts) || [], found.contracts);
  const assign = {}; for (const [id, c] of Object.entries(found.assign || {})) assign[id] = idMap[c] || c;
  return { ds: { ...(existing || {}), id: adapter.id, adapter: adapter.id, enabled: true, contracts, ...contractSelection(contracts) }, assign };
}

// Contracts that carry the same name are one contract: the user naming several alike is how they say so (an
// earlier build made one contract per invoice of a single account). The first keeps its id — it is the one in the
// account selection — and learns the others' aliases. Returns { contracts, moved: { goneId: keptId } }.
export function collapseSameName(contracts) {
  const byName = new Map(), out = [], moved = {};
  for (const c of contracts || []) {
    const name = String(c.label || c.id).trim().toLowerCase();
    const kept = byName.get(name);
    if (!kept) { const k = { ...c }; byName.set(name, k); out.push(k); continue; }
    moved[c.id] = kept.id;
    kept.aliases = [...new Set([...(kept.aliases || []), c.id, ...(c.aliases || [])])];
    if (c.lineage) kept.lineage = [...new Set([...(kept.lineage || []), ...c.lineage])];
    if (c.kept) kept.kept = true;
  }
  return { contracts: out, moved };
}

// For every enabled derived source: rediscover its contracts over the union of the indexes, keep what the user
// named or assigned, write the assignments back into each collection index (once, and only if one changed: it is
// large), and then persist the contract list on the datasource. deps: cfg, adapters, getIdx, saveIdx, saveDs(dsId, patch).
export async function updateContracts(deps) {
  const derived = derivedSources(deps.cfg, deps.adapters);
  if (!derived.length) return [];
  const get = deps.getIdx || getIndex, save = deps.saveIdx || saveIndex;
  const cols = deps.cfg.collections || [];
  const idxs = {}, was = {}; for (const c of cols) was[c.id] = idxs[c.id] = await get(c.id);
  const out = [], patches = [];
  for (const { ds, adapter } of derived) {
    const mine = []; for (const c of cols) for (const e of Object.values(idxs[c.id])) if (e && !e.gone && ruleMatches(adapter.rule, e)) mine.push(e);
    const found = discoverContracts(mine);
    // A date taken for a contract by an earlier build (a billing period repeated in an invoice and its receipt) goes,
    // and so does filing under it — except where the user put an invoice there themselves.
    // Likewise a contract this discovery no longer supports (one charge's number, a card, a tax id), unless the
    // user named it or filed an invoice under it: those are theirs.
    const supported = (k) => found.contracts.some((f) => f.id === k.id || (f.aliases || []).includes(k.id) || (f.lineage || []).includes(k.id));
    const named = (k) => k.label && k.label !== k.id && !String(k.label).endsWith(' ' + k.id);
    const userFiled = new Set(mine.filter((e) => e.contractBy === 'user' && e.contract).map((e) => e.contract));
    const stale = (k) => isDateLike(k.id) || (!k.kept && !supported(k) && !named(k) && !userFiled.has(k.id));
    // `kept`: the user filed an invoice under it. Written on the contract, which travels to their other computers —
    // the filing itself stays in this one's index, and there the contract would look unsupported and be dropped.
    const known = (ds.contracts || []).filter((k) => !stale(k)).map((k) => (userFiled.has(k.id) && !k.kept ? { ...k, kept: true } : k));
    const dropped = new Set((ds.contracts || []).filter(stale).map((k) => k.id));
    if (dropped.size) for (const c of cols) for (const [id, e] of Object.entries(idxs[c.id])) if (e && dropped.has(e.contract) && e.contractBy !== 'user') { const { contract, ...rest } = e; idxs[c.id] = { ...idxs[c.id], [id]: rest }; }
    const merged = mergeContracts(known, found.contracts);
    const { contracts, moved } = collapseSameName(merged.contracts);
    const keptId = (c) => moved[c] || c;
    const mineIds = new Set(mine.map((e) => e.id));
    if (Object.keys(moved).length) for (const c of cols) for (const [id, e] of Object.entries(idxs[c.id])) if (e && mineIds.has(id) && moved[e.contract]) idxs[c.id] = { ...idxs[c.id], [id]: { ...e, contract: moved[e.contract] } };
    const assign = {}; for (const [id, c] of Object.entries(found.assign)) assign[id] = keptId(merged.idMap[c] || c);
    for (const c of cols) {
      let next = applyContracts(idxs[c.id], { assign });
      next = assignByAliases(next, contracts, (e) => ruleMatches(adapter.rule, e));
      idxs[c.id] = next;
    }
    const added = contracts.filter((k) => !(ds.contracts || []).some((o) => o.id === k.id));
    if (deps.saveDs && (added.length || JSON.stringify(contracts) !== JSON.stringify(ds.contracts || []))) patches.push([ds.id, { contracts }]);
    ds.contracts = contracts;
    out.push({ ds: ds.id, contracts: contracts.length, added: added.map((k) => k.id), ambiguous: found.ambiguous.length });
  }
  for (const c of cols) if (Object.entries(idxs[c.id]).some(([id, e]) => e && e.contract !== (was[c.id][id] || {}).contract)) await save(c.id, idxs[c.id]);
  for (const [id, patch] of patches) await deps.saveDs(id, patch);
  return out;
}

// A collection definition is bundled data, but checked like a source: same-registrable-domain hosts (the session
// it replays never leaves the webmail's own domain), and every piece the common layer reads is declared.
export function validateCollectionDef(def) {
  const errors = [];
  const req = (c, m) => { if (!c) errors.push(m); };
  req(def && def.kind === 'mailbox', 'kind must be "mailbox"');
  req(def && typeof def.id === 'string' && def.id, 'id required');
  req(def && def.api && /^https:\/\//.test(def.api.host || ''), 'api.host must be https');
  const h = checkHosts(def || {});
  req(h.ok, 'hosts outside the webmail domain: ' + (h.offenders || []).join(', '));
  const l = (def && def.api && def.api.list) || {};
  req(l.detail && (l.detail.perItem || (l.detail.idPath && l.detail.matchPath)), 'api.list.detail with idPath and matchPath (or perItem) required');
  const m = (def && def.message) || {};
  for (const k of ['list', 'messageId', 'from', 'subject', 'date', 'html', 'attachments']) req(typeof m[k] === 'string', 'message.' + k + ' required');
  req(m.attachment && m.attachment.part && m.attachment.mime, 'message.attachment.part and .mime required');
  const af = (def && def.accountFrom) || {};
  req(af.title || (af.request && af.request.emailPath) || (af.session && af.session.emailPath), 'accountFrom.title, .request.emailPath or .session.emailPath required');
  const r = (def && def.resolve) || {};
  req(r.q || r.body, 'resolve.q or resolve.body required (find a message again)');
  const o = (def && def.open) || {};
  req(o.attachment || (o.attachmentRequest && o.attachmentRequest.contentPath) || (o.attachmentFromField && m.attachment && m.attachment.url) || (o.attachmentEml && o.attachmentEml.path), 'open.attachment, .attachmentRequest, .attachmentFromField (with message.attachment.url) or .attachmentEml required');
  return { ok: !errors.length, errors };
}

// For the in-page hook (content/hook.js via bridge.js): each connected webmail signed in by COOKIES whose session is
// companion headers its page adds (Gmail). The hook copies those, on the declared paths, and wakes the background
// with them — so a capture never depends on the request observer, which sleeps with the service worker.
export function mailCaptureConfig(cfg) {
  const out = [], seen = new Set();
  for (const c of (cfg && cfg.collections) || []) {
    if (!c || c.enabled === false || seen.has(c.def)) continue;
    const def = collectionDef(c.def);
    const au = def && def.auth;
    if (!au || au.mode !== 'cookie' || !(au.replayHeaders || []).length) continue;
    seen.add(c.def);
    const bare = (m) => String(m).replace(/^[a-z]+:\/\//i, '').replace(/[:/*].*$/, '').replace(/^\*\./, '');
    out.push({ hosts: [...new Set([bare(def.api.host), ...(def.match || []).map(bare)].filter(Boolean))], paths: au.capturePaths || ['/'], replay: au.replayHeaders.map((h) => String(h).toLowerCase()) });
  }
  return out;
}
