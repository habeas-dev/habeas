// Account continuity for grouped sources (a bank or card issuer with several accounts/cards).
//
// A card gets re-issued: new number, new id at the site. Everything Habeas keys on changes with it — the saved
// account selection (ids), the label stored records are filed under (product name + last four digits), and the
// natural key duplicates are recognised by. Taken at face value the new card is silently skipped (it is not in
// the selection), and once picked, the old card's history disappears from view and the movements the site moved
// over to the new card are stored a second time.
//
// This module decides, from what the site lists today and what Habeas already knows, which accounts to list,
// which new ones to announce, and which retired card each live card SUCCEEDS (its lineage). A succession is
// inferred only when it is unambiguous: a known card is no longer listed, and exactly one live card carries the
// same product name. Anything else is announced to the user rather than guessed. Pure: no I/O.
import { naturalKeyOf } from './identity.js';

// "Acme Classic 1234" → "Acme Classic". Only a trailing group of four digits is a card/account suffix.
export const productOf = (label) => String(label || '').replace(/\s*\d{4}$/, '').trim();

// lineage: { retiredLabel: successorLabel }. Returns label → the live end of its chain (itself if none).
export function familyFn(lineage) {
  const map = lineage && typeof lineage === 'object' ? lineage : {};
  return (label) => {
    let cur = String(label || ''); const seen = new Set();
    while (Object.prototype.hasOwnProperty.call(map, cur) && !seen.has(cur)) { seen.add(cur); cur = String(map[cur]); }
    return cur;
  };
}

const norm = (list) => (Array.isArray(list) ? list : []).filter((g) => g && (g.id != null || g.label)).map((g) => ({ id: g.id != null ? String(g.id) : '', label: String(g.label || '') }));
const sameSet = (a, b) => { const x = [...new Set((a || []).map(String))].sort(), y = [...new Set((b || []).map(String))].sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };
const sameGroups = (a, b) => sameSet((a || []).map((g) => g.id + '\u0001' + g.label), (b || []).map((g) => g.id + '\u0001' + g.label));
const sameMap = (a, b) => { const ka = Object.keys(a || {}), kb = Object.keys(b || {}); return ka.length === kb.length && ka.every((k) => (b || {})[k] === a[k]); };

// live:         [{ id, label }]   accounts the site lists now
// allowIds:     saved selection (ids), or null/empty = no filter
// allowLabels:  the labels saved with that selection
// seen:         [{ id, label }] every account Habeas has already seen listed (undefined = never recorded)
// storedLabels: labels present in the archive (only needed to recognise a card nothing else remembers)
// lineage:      { retiredLabel: successorLabel } learned so far
// hidden:       labels the user deliberately unchecked
// pending:      [{ id, label }] new accounts already announced and awaiting an answer
// → { include: [{id,label}] | null, successors, newGroups, patch, changed }
export function reconcileGroups({ live, allowIds, allowLabels, seen, storedLabels, lineage, hidden, pending } = {}) {
  const L = norm(live);
  const liveLabels = new Set(L.map((g) => g.label));
  const firstRun = !Array.isArray(seen);
  const S = norm(seen);
  const hid = new Set((hidden || []).map(String));
  const lin = { ...(lineage || {}) };
  const ids = Array.isArray(allowIds) && allowIds.length ? new Set(allowIds.map(String)) : null;
  const labels = new Set((allowLabels || []).map(String));

  // 1. Succession: a known card that is no longer listed, and exactly one live card of the same product.
  const known = new Set([...S.map((g) => g.label), ...labels, ...(storedLabels || []).map(String)].filter(Boolean));
  const successors = [];
  const targets = new Set(Object.values(lin));
  for (const r of known) {
    if (liveLabels.has(r) || Object.prototype.hasOwnProperty.call(lin, r)) continue;
    const prod = productOf(r);
    if (!prod || prod === r) continue; // no number suffix: nothing tells a re-issue from a different account
    const cands = L.filter((g) => productOf(g.label) === prod && g.label !== r && !hid.has(g.label));
    if (cands.length !== 1) continue;
    lin[r] = cands[0].label;
    if (!targets.has(cands[0].label)) successors.push({ from: r, to: cands[0].label, toId: cands[0].id });
    targets.add(cands[0].label);
  }
  const fam = familyFn(lin);

  // 2. What to list. Selected by id, by label (an id re-issued under the same label), or as the successor of a
  //    selected card. No saved selection → everything (null).
  //    As before: saved ids decide while any of them still exists; only when none does do the saved labels.
  //    A selected card that has vanished from the site brings its successor along.
  let include = null;
  if (ids) {
    const byId = L.filter((g) => ids.has(g.id));
    const base = byId.length ? byId : L.filter((g) => labels.has(g.label));
    const retiredSelected = [...labels].filter((l) => !liveLabels.has(l));
    const fams = new Set([...base.map((g) => g.label), ...retiredSelected].map(fam));
    include = L.filter((g) => base.includes(g) || fams.has(fam(g.label)));
  }
  const inc = new Set((include || []).map((g) => g.id + '\u0001' + g.label));

  // 3. New accounts the selection leaves out: announced once, never included silently. On the first run there
  //    is no record of what was seen before, so nothing is announced (it would flag every account the user
  //    already chose to leave out); the list of seen accounts starts from here.
  const prevPending = norm(pending);
  const seenLabels = new Set(S.map((g) => g.label));
  const pendingLabels = new Set(prevPending.map((g) => g.label));
  const newGroups = !ids || firstRun ? [] : L.filter((g) => !inc.has(g.id + '\u0001' + g.label) && !hid.has(g.label) && !seenLabels.has(g.label) && !pendingLabels.has(g.label) && !targets.has(g.label));
  const stillPending = prevPending.filter((g) => liveLabels.has(g.label) && !hid.has(g.label) && !(include || []).some((x) => x.label === g.label));

  // 4. The datasource fields to persist.
  const seenOut = [...S];
  for (const g of L) if (!seenOut.some((x) => x.id === g.id && x.label === g.label)) seenOut.push(g);
  const patch = {
    groupsSeen: seenOut,
    groupLineage: lin,
    groupsPending: [...stillPending, ...newGroups],
  };
  if (ids) {
    patch.groups = [...new Set((include || []).map((g) => g.id))];
    patch.groupLabels = [...new Set([...labels, ...(include || []).map((g) => g.label)])];
  }
  const changed = !sameGroups(S, seenOut) || firstRun && seenOut.length > 0 || !sameMap(lineage || {}, lin)
    || !sameGroups(prevPending, patch.groupsPending)
    || (ids && (!sameSet([...ids], patch.groups) || !sameSet([...labels], patch.groupLabels)));
  return { include, successors, newGroups, patch, changed: !!changed };
}

// Is a stored record of account `label` shown? Never hides an ungrouped record, nor a card that merely vanished
// from the site. Once the picker has recorded what the user unchecked (groupsHidden), that alone decides;
// before that (a selection saved by an older version) the saved labels decide, extended to every predecessor
// of a selected card.
export function isGroupVisible(ds, label) {
  if (!label) return true;
  const g = String(label);
  // A mail source's contract goes by several texts: its id, its name, and the name with the id's last digits (how
  // the account selection labels it). An invoice may carry any of them, so the contract itself is what is judged.
  const c = contractOf(ds, g);
  if (c) {
    const id = String(c.id), name = String(c.label || id), tail = /\d{4}$/.exec(id);
    const forms = new Set([g, id, name, ...(tail ? [`${name} ${tail[0]}`] : [])]);
    if ((ds.groupsHidden || []).some((h) => forms.has(String(h)))) return false;
    if ((ds.groups || []).map(String).includes(id) || (ds.groupLabels || []).some((l) => forms.has(String(l)))) return true;
  }
  if (ds && Array.isArray(ds.groupsHidden)) return !ds.groupsHidden.map(String).includes(g);
  const labels = ds && Array.isArray(ds.groupLabels) ? ds.groupLabels.map(String) : [];
  if (!labels.length) return true;
  if (labels.includes(g)) return true;
  const fam = familyFn(ds.groupLineage);
  return labels.some((l) => fam(l) === fam(g));
}

// The picker offered `offered` and the user kept `selected`: the unchecked ones are hidden from now on. Earlier
// decisions about accounts not offered this time are kept as they were.
export function hiddenAfterPick(offered, selected, prevHidden) {
  const off = new Set(norm(offered).map((g) => g.label));
  const sel = new Set(norm(selected).map((g) => g.label));
  const out = new Set([...off].filter((l) => !sel.has(l)));
  for (const l of prevHidden || []) if (!off.has(String(l))) out.add(String(l));
  return [...out];
}

// Movements the site moved from a retired card to its successor were stored twice, under two ids. Per natural
// key (with the card read through its lineage), keep as many as the busiest single card holds, preferring the
// predecessor's (the ids already delivered everywhere), and return the ids of the surplus. Two identical
// charges on the same card remain two.
export function supersededAcrossLineage(stored, fields, fam) {
  if (!fields || !fields.length || !Array.isArray(stored) || typeof fam !== 'function') return [];
  const byKey = new Map();
  for (const r of stored) {
    if (!r || r.gone || r.internalId == null) continue;
    const label = String(r.group || '');
    const root = fam(label);
    const k = naturalKeyOf({ ...r, group: root }, fields);
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ id: String(r.internalId), label, pred: label !== root });
  }
  const out = [];
  for (const recs of byKey.values()) {
    const per = new Map();
    for (const x of recs) per.set(x.label, (per.get(x.label) || 0) + 1);
    if (per.size < 2) continue;
    const keep = Math.max(...per.values());
    const ordered = [...recs.filter((x) => x.pred), ...recs.filter((x) => !x.pred)];
    for (const x of ordered.slice(keep)) out.push(x.id);
  }
  return out;
}

// Save what the account picker returned onto datasource `d` (mutated): the selection (ids for listing, labels for
// the archive), what the user unchecked (hidden from now on), and no account left awaiting an answer it just got.
export function applyPick(d, offered, selected) {
  const sel = norm(selected);
  d.groups = sel.map((g) => g.id);
  d.groupLabels = sel.map((g) => g.label).filter(Boolean);
  d.groupsHidden = hiddenAfterPick(offered, selected, d.groupsHidden);
  const decided = new Set(norm(offered).map((g) => g.label));
  d.groupsPending = norm(d.groupsPending).filter((g) => !decided.has(g.label));
  return d;
}

// The Archive's answer to an announced account: include it in the selection, or leave it out for good.
export function decidePending(d, label, include) {
  const g = norm(d.groupsPending).find((x) => x.label === String(label));
  d.groupsPending = norm(d.groupsPending).filter((x) => x.label !== String(label));
  if (!g) return d;
  if (include) {
    if (!(d.groups || []).map(String).includes(g.id)) d.groups = [...(d.groups || []), g.id];
    if (!(d.groupLabels || []).includes(g.label)) d.groupLabels = [...(d.groupLabels || []), g.label];
  } else if (!(d.groupsHidden || []).includes(g.label)) d.groupsHidden = [...(d.groupsHidden || []), g.label];
  return d;
}

// The account a stored document is filed under in the Archive: its `group`, or — for an invoice@2, which keeps it
// as account {id,label} instead (mail-derived contracts, Stripe's accounts) — that account's label.
export function accountOfRecord(rec) {
  if (!rec) return '';
  if (rec.group) return String(rec.group);
  if (rec._schema === 'invoice@2' && rec.account) return String(rec.account.label || rec.account.id || '');
  return '';
}

// The name to SHOW for an account key stored on a record. A record keeps the account text it was listed with
// (often a bare contract number), so a contract the user renamed afterwards would still show its number.
// Matches the key against each contract's id, current label, aliases and the auto "<noun> <id>" label; falls
// back to the parallel groups → groupLabels lists, then to the key itself. Display only: filters keep the key.
export function accountName(ds, key) {
  if (!key) return key == null ? '' : String(key);
  const k = String(key);
  const c = contractOf(ds, k);
  if (c) return String(c.label || c.id);
  const gs = ds && Array.isArray(ds.groups) ? ds.groups.map(String) : [];
  const i = gs.indexOf(k);
  if (i >= 0 && ds.groupLabels && ds.groupLabels[i]) return String(ds.groupLabels[i]);
  return k;
}

// The contract (of a source found in the email) that an account text refers to, or null.
function contractOf(ds, key) {
  const k = String(key);
  return (ds && Array.isArray(ds.contracts) ? ds.contracts : []).find((c) => c && c.id
    && (k === String(c.id) || k === c.label || k.endsWith(' ' + c.id) || (c.aliases || []).map(String).includes(k))) || null;
}
