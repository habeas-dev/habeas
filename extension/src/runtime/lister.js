// The shared "list a source's outputs into the canonical store" core. BOTH the popup's List (onList) and the
// Archive's Refresh call THIS SAME function, so they behave identically. It runs in the CALLING PAGE's context:
// the caller provides the captured `auth` and a page-context `net` (ensureSiteFetch) and, for grouped sources
// with no saved allow-list, a `pickGroup` callback (the account picker). It never touches the DOM itself.
import { listInventory, fetchArtifact } from './inventory.js';
import { learnItems, lacksItems } from '../lib/orderitems.js';
import { keepKnown } from '../lib/store/format.js';
import { withBrandHost } from '../lib/pagefetch.js';
import { adoptStoredIdentities, naturalKeyFields } from '../lib/identity.js';
import { storeIdOf } from '../lib/instances.js';
import { resolveOutput, storeKeyOf, outputsOf } from '../lib/outputs.js';
import { putItems, getRecords, markGone } from '../lib/store.js';
import { makeGroupSync, persistDsPatch, labelsOfRecords } from '../lib/accountsync.js';
import { familyFn, supersededAcrossLineage } from '../lib/accountlineage.js';

// opts:
//   auth, net           — captured session + a page-context fetch
//   ds                  — the datasource (uses its saved account allow-list ds.groups, if any)
//   mode                — 'full' re-enumerates the whole history; else incremental (delta only)
//   outputs             — the outputs to list (default: every output of the source)
//   pickGroup(eff,auth,net) -> groupId  — transient account picker when there's no saved allow-list (optional)
//   signal              — AbortSignal
//   kept(doc)           — reads an order's saved detail back from a destination (lib/orderitems.js); maxDetails, gapMs: its pace
//   onStream(sid,eff,sk)                         — a stream is about to be listed (for the caller's diagnostics)
//   onProgress(sid,eff,sk,{year,page,docs})      — live per-page progress
//   onFresh(sid,eff,sk,freshDocs)                — the stream's freshly-listed docs (for the caller's display)
//   persistDs(patch)    — saves what account continuity learned onto the datasource (default: the stored config)
// Returns { listed, new, accounts: { successors, newGroups } }.
// What the archive holds of a source, by store id: `opts.stored` of listSourceInto, for a caller that reads it ahead.
export async function storedOf(ds, adapter) {
  const out = {};
  for (const sid of new Set(outputsOf(adapter).map((o) => o.stream))) { const sk = storeKeyOf(storeIdOf(ds, adapter), sid); out[sk] = await getRecords(sk); }
  return out;
}

export async function listSourceInto(adapter, opts = {}) {
  const ds = opts.ds || {};
  // INVARIANT: the datasource's declared adapter MUST match the adapter being listed. A UI race (two sources'
  // operations interleaving on a fast source-switch) could hand this a MISMATCHED pair — writing e.g. Raisin's
  // items (its `movimientos` stream) under PepeEnergy's store id (`pepeenergy-es:movimientos`), cross-contaminating
  // the canonical store. Refuse the write so a concurrent misclick can never bleed one source's data into another.
  if (ds.id && ds.adapter && adapter && adapter.id && ds.adapter !== adapter.id) {
    throw new Error('source/datasource mismatch: datasource ' + ds.id + ' is adapter ' + ds.adapter + ', not ' + adapter.id + ' — refusing to write (would cross-contaminate the store)');
  }
  const auth = opts.auth, net = opts.net;
  adapter = withBrandHost(adapter, net, ds); // brand (multi-TLD) source → api.host = the tab's domain, or the pinned country
  const brandCountry = (Array.isArray(adapter.domains) ? adapter.domains.find((d) => ((adapter.api && adapter.api.host) || '').includes(d)) : null) || null;
  const outs = (opts.outputs && opts.outputs.length) ? opts.outputs : outputsOf(adapter);
  const streamIds = [...new Set(outs.map((o) => o.stream))];
  // A saved account filter (ds.groups) takes over: list ALL selected accounts, no per-list picker. Without
  // one, fall back to the transient "which account this time?" picker (pickGroup) — exactly like the classic.
  const filter = (ds.groups && ds.groups.length) ? ds.groups : null;
  let listed = 0, added = 0;
  const sync = makeGroupSync(ds, { persist: opts.persistDs || ((patch) => persistDsPatch(ds.id, patch)) });
  for (const sid of streamIds) {
    if (opts.signal && opts.signal.aborted) break;
    const eff = resolveOutput(adapter, sid);
    const sk = storeKeyOf(storeIdOf(ds, adapter), sid);
    if (opts.onStream) opts.onStream(sid, eff, sk);
    const prog = opts.onProgress ? (p) => opts.onProgress(sid, eff, sk, p) : undefined;
    if (prog) prog({ phase: 'list' }); // so the UI shows "listing…" immediately, before the (possibly slow) call
    const groupId = filter ? undefined : (opts.pickGroup ? await opts.pickGroup(eff, auth, net) : undefined);
    const stored = (opts.stored && opts.stored[sk]) || await getRecords(sk).catch(() => []);
    const known = stored.map((r) => r.internalId).filter((x) => x != null);
    const knownSet = new Set(known.map(String));
    const grouped = !!(eff.api && eff.api.groups);
    const storedLabels = async () => labelsOfRecords(stored);
    const fresh = await listInventory(eff, auth, net, {
      groupId, groups: filter, groupLabels: filter ? ds.groupLabels : undefined, signal: opts.signal,
      selectGroups: grouped && groupId == null ? (live) => sync.select(live, storedLabels) : undefined,
      knownIds: opts.mode === 'full' ? null : known, // incremental early-stop unless a full re-scan
      onProgress: prog,
    });
    if (brandCountry) for (const d of fresh) if (d.record) d.record.country = brandCountry; // tag which country each record came from
    // The site may have re-identified records the archive already holds: those inherit the stored id (lib/identity.js).
    const family = familyFn(ds.groupLineage);
    adoptStoredIdentities(fresh, stored, naturalKeyFields(eff), family);
    if (opts.onFresh) opts.onFresh(sid, eff, sk, fresh);
    const items = fresh.filter((d) => d.internalId != null);
    // Synthetic docs are OPTIMISTIC (every month in the window) — many don't exist yet (before the account
    // opened). Don't persist them at list time (a successful download proves a month exists and stores it).
    const synthetic = eff.api && eff.api.list && eff.api.list.paging === 'synthetic';
    if (!synthetic && items.length) {
      if (prog) prog({ phase: 'save', count: items.length }); // writing to the store can be slow (cloud backend) — show it
      const was = new Map(stored.map((r) => [String(r.internalId), r]));
      for (const d of items) d.record = keepKnown(d.record, was.get(String(d.internalId))); // a bare listing never undoes what is known
      try { await putItems(sk, items.map((d) => ({ internalId: d.internalId, record: d.record })), { source: adapter.id, schema: eff.schema, srcVersion: adapter.version }); } catch (e) { /* store best-effort */ }
    }
    // The source names an order's articles only on the order's page: open the new ones, a few per run. With `kept`
    // (a reader over the destinations) the ones archived earlier are completed too, from there first.
    if (!synthetic && eff.api && eff.api.detail && eff.api.detail.onList && !(opts.signal && opts.signal.aborted)) {
      const ids = new Set(items.map((d) => String(d.internalId)));
      const docs = [...items, ...(opts.kept ? stored.filter((r) => !ids.has(String(r.internalId))).map((r) => ({ internalId: r.internalId, record: r })) : [])].filter((d) => lacksItems(d.record));
      const src = { source: adapter.id, schema: eff.schema, srcVersion: adapter.version };
      if (docs.length) try {
        await learnItems({ docs, kept: opts.kept, signal: opts.signal, gapMs: opts.gapMs, max: opts.maxDetails,
          ask: (d) => fetchArtifact(eff, auth, d, net, null, 'data'),
          save: async (entries) => { await putItems(sk, entries, src); const by = new Map(items.map((d) => [String(d.internalId), d])); for (const e of entries) { const d = by.get(String(e.internalId)); if (d) { d.record = e.record; d.date = e.record.date; if (e.record.total != null) d.total = e.record.total; } } },
          onProgress: prog && ((p) => prog({ phase: 'items', ...p })) });
      } catch (e) { /* the list is saved; the next run goes on */ }
    }
    // Movements stored twice before a card's lineage was known (once per card) keep the predecessor's copy.
    if (grouped && ds.groupLineage && Object.keys(ds.groupLineage).length) {
      try {
        const dup = supersededAcrossLineage(await getRecords(sk), naturalKeyFields(eff), family);
        if (dup.length) await markGone(sk, dup, 'superseded');
      } catch (e) { /* best effort */ }
    }
    listed += items.length;
    added += items.filter((d) => !knownSet.has(String(d.internalId))).length; // inherited identities are not new
  }
  return { listed, new: added, accounts: sync.notices };
}
