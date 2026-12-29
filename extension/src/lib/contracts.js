// Contracts of a provider, found by comparing repetitions across its invoices (EMAIL-SOURCE.md §8.2). No
// per-country rules, no AI: an identifier present in EVERY invoice is the customer, one present in only ONE is an
// invoice number, and one constant within a group of invoices and different between groups is a contract key.
// Two refinements keep the real cases straight:
//  - a token shared by several groups that run AT THE SAME TIME (a home's address, for its power and its gas)
//    is an aggregate, not a contract: the groups stay apart;
//  - a token shared by groups that run ONE AFTER THE OTHER (a supply point whose contract number changed) is the
//    contract: the history continues instead of splitting, and the numbers it went through are its lineage.
// Pure: no I/O.

import { isDateLike } from './extract.js';

const MIN_KEY_LENGTH = 6;
// Identifiers that recur but never name a contract: a copyright year range ("1999-2026"), the card a bill was
// paid with ("Visa-4242"), and a Spanish tax id (DNI, NIE, CIF) — the issuer's or the customer's, a party.
const YEAR_RANGE = /^(19|20)\d{2}\s*[-–/]\s*(19|20)\d{2}$/;
const CARD = /^(visa|mastercard|master card|maestro|amex|american express|discover)[\s-]*(\*+|x+|ending in )?\s*\d{4}$/i;
const TAX_ID = /^(\d{8}-?[A-Z]|[XYZ]-?\d{7}-?[A-Z]|[ABCDEFGHJNPQRSUVW]-?\d{7}-?[0-9A-J])$/i;
const notAKey = (t) => YEAR_RANGE.test(t) || CARD.test(t) || TAX_ID.test(t);
// An invoice number "<customer prefix>-<sequence>" (QWERTY77-0004, as billing platforms number per customer):
// the prefix is the account and is offered as a token of its own.
const INVOICE_PREFIX = /^([A-Z0-9]*[A-Z][A-Z0-9]*)-\d{3,6}$/;
const prefixOf = (t) => { const m = INVOICE_PREFIX.exec(t); return m && m[1].length >= MIN_KEY_LENGTH ? m[1] : null; };
const tokensOf = (e) => {
  const raw = [...(e.tokens || []), ...((e.pairs || []).map((p) => p.value))].map(String);
  const all = [...raw, ...raw.map(prefixOf).filter(Boolean)];
  return new Set(all.filter((t) => t.length >= MIN_KEY_LENGTH && !isDateLike(t) && !notAKey(t))); // a period is never a key, even in an index built before it was excluded
};
// A token whose invoices all fall within a couple of weeks names ONE charge (an invoice and its receipt, a
// payment and its notice), not a contract that bills period after period.
const ONE_CHARGE_DAYS = 15;
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

// entries: the invoices of ONE provider (entries matching its rule). Returns
//   { contracts: [{ id, label, aliases, lineage?, count }], assign: { entryId: contractId }, ambiguous: [entryId], customer: [token] }
export function discoverContracts(entries) {
  const es = (entries || []).filter(Boolean);
  const N = es.length;
  const out = { contracts: [], assign: {}, ambiguous: [], customer: [] };
  if (N < 2) { out.ambiguous = es.map((e) => e.id); return out; }
  const labelOf = new Map(); // token → the label it was seen after
  const sets = new Map();     // token → Set(entry index)
  es.forEach((e, i) => {
    for (const p of e.pairs || []) if (!labelOf.has(p.value)) labelOf.set(p.value, p.label);
    for (const t of tokensOf(e)) { if (!sets.has(t)) sets.set(t, new Set()); sets.get(t).add(i); }
  });
  for (const [t, s] of sets) if (s.size === N) out.customer.push(t);
  // Candidate keys grouped by the exact set of invoices they appear in (aliases of one another).
  const bySig = new Map();
  for (const [t, s] of sets) {
    if (s.size < 2 || s.size === N) continue;
    const sig = [...s].sort((a, b) => a - b).join(',');
    const g = bySig.get(sig) || { set: s, tokens: [] };
    g.tokens.push(t);
    bySig.set(sig, g);
  }
  const span = (set) => { const ds = [...set].map((i) => es[i].date || '').filter(Boolean).sort(); return [ds[0] || '', ds[ds.length - 1] || '']; };
  const groups = [...bySig.values()].map((g) => ({ ...g, span: span(g.set) }))
    .filter((g) => !(g.span[0] && g.span[1] && days(g.span[0], g.span[1]) <= ONE_CHARGE_DAYS))
    .sort((a, b) => b.set.size - a.set.size);
  const subsetOf = (a, b) => [...a].every((x) => b.has(x));
  const picked = [];
  for (const g of groups) {
    // Its maximal proper sub-groups, pairwise disjoint: what this token would merge.
    const subs = groups.filter((h) => h !== g && h.set.size < g.set.size && subsetOf(h.set, g.set));
    const maximal = subs.filter((h) => !subs.some((k) => k !== h && k.set.size > h.set.size && subsetOf(h.set, k.set)));
    const disjoint = maximal.filter((h, i) => maximal.every((k, j) => j === i || ![...h.set].some((x) => k.set.has(x))));
    let lineage = null;
    if (disjoint.length >= 2) {
      const ordered = [...disjoint].sort((a, b) => (a.span[0] < b.span[0] ? -1 : 1));
      const sequential = ordered.every((h, i) => i === 0 || ordered[i - 1].span[1] < h.span[0]);
      if (!sequential) continue; // concurrent groups under one token: an aggregate (an address), not a contract
      lineage = ordered.map((h) => repOf(h, labelOf));
    }
    const overlap = picked.reduce((n, p) => n + [...g.set].filter((x) => p.set.has(x)).length, 0);
    if (overlap) continue; // a sub-group of a contract already taken
    picked.push({ ...g, lineage });
  }
  for (const p of picked) {
    const id = lineageKey(p, labelOf);
    const lbl = labelOf.get(id);
    out.contracts.push({ id, label: lbl ? `${lbl} ${id}` : id, aliases: [...p.tokens].sort(), ...(p.lineage ? { lineage: p.lineage } : {}), count: p.set.size });
    for (const i of p.set) out.assign[es[i].id] = id;
  }
  // No group at all, but a labelled identifier in every invoice: one contract only.
  if (!out.contracts.length) {
    // …or the customer prefix every invoice number carries.
    const prefixes = new Set(es.flatMap((e) => [...(e.tokens || []), ...((e.pairs || []).map((p) => p.value))].map((t) => prefixOf(String(t))).filter(Boolean)));
    const lab = out.customer.find((t) => labelOf.has(t)) || out.customer.find((t) => prefixes.has(t));
    if (lab) {
      out.contracts.push({ id: lab, label: labelOf.has(lab) ? `${labelOf.get(lab)} ${lab}` : lab, aliases: [lab], count: N });
      out.customer = out.customer.filter((t) => t !== lab);
      for (const e of es) out.assign[e.id] = lab;
    }
  }
  out.ambiguous = es.filter((e) => !out.assign[e.id]).map((e) => e.id);
  return out;
}
// The representative token of a group: one the invoices labelled, else the longest.
function repOf(g, labelOf) { return [...g.tokens].sort((a, b) => (labelOf.has(b) - labelOf.has(a)) || (b.length - a.length) || (a < b ? -1 : 1))[0]; }
// A group with a lineage is keyed by its own shared token (the supply point), not by any one contract number.
function lineageKey(g, labelOf) {
  if (!g.lineage) return repOf(g, labelOf);
  const own = g.tokens.filter((t) => !g.lineage.includes(t));
  return own.length ? [...own].sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0] : repOf(g, labelOf);
}

// Apply a discovery to an index: set `contract` on the entries it assigned, never overriding a user's choice.
export function applyContracts(index, discovery) {
  const out = { ...(index || {}) };
  for (const [id, c] of Object.entries(discovery.assign || {})) {
    const e = out[id];
    if (!e || e.contractBy === 'user') continue;
    out[id] = { ...e, contract: c };
  }
  return out;
}

// A manual assignment from the "to assign" tray: it sticks (contractBy: 'user'), and the contract learns the
// tokens of that invoice no other contract has, so the next similar invoice is assigned by itself.
export function assignEntry(index, contracts, entryId, contractId, at = new Date().toISOString()) {
  const e = index[entryId];
  if (!e) return { index, contracts };
  const others = new Set();
  for (const x of Object.values(index)) if (x && x.id !== entryId && x.contract && x.contract !== contractId) for (const t of tokensOf(x)) others.add(t);
  for (const c of contracts) if (c.id !== contractId) for (const a of c.aliases || []) others.add(a);
  const learned = [...tokensOf(e)].filter((t) => !others.has(t));
  const cs = contracts.map((c) => (c.id === contractId ? { ...c, aliases: [...new Set([...(c.aliases || []), ...learned])] } : c));
  return { index: { ...index, [entryId]: { ...e, contract: contractId, contractBy: 'user', contractAt: at } }, contracts: cs };
}

// Assign by learned aliases: an unassigned entry carrying exactly one contract's alias goes to that contract.
export function assignByAliases(index, contracts, belongs = () => true) {
  const out = { ...(index || {}) };
  for (const [id, e] of Object.entries(out)) {
    if (!e || e.contract || !belongs(e)) continue;
    const toks = tokensOf(e);
    const hits = contracts.filter((c) => (c.aliases || []).some((a) => toks.has(a)));
    if (hits.length === 1) out[id] = { ...e, contract: hits[0].id };
  }
  return out;
}
