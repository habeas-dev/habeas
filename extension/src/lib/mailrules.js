// Which emails are invoices (EMAIL-SOURCE.md §7): automatic detection only PROPOSES; the user confirms once.
// A confirmed rule is a sender set + accepted subject templates (never the sender alone: one sender mails
// invoices AND reminders). Templates are suggested by comparing the subjects — no AI, any language.
// Pure: no I/O.
import { foldText } from './mailid.js';
import { ruleMatches, senderMatches } from './collection.js';
import { checkHosts, registrableDomain } from '../adapters/validate.js';

// Invoice-ish words, folded; a short, extendable list in several languages (subject signal only).
export const INVOICE_WORDS = ['invoice', 'receipt', 'bill', 'factura', 'recibo', 'ticket', 'rechnung', 'quittung', 'beleg', 'facture', 'recu', 'fattura', 'ricevuta', 'fatura', 'recibo', 'faktura', 'kvitto', 'nota fiscal', 'order confirmation', 'confirmacion de pedido', 'pedido', 'payment', 'pago', 'zahlung', 'paiement'];
const BILLING_SENDER = /^(billing|invoices?|receipts?|payments?|facturas?|facturacion|factura-?e|rechnung(en)?|abrechnung|facturation|fatturazione|accounts?|accounting|orders?|pedidos)([._+-]|@)/;

// Strong signals (structured data, an e-invoice XML) propose on their own; weak ones must add up.
export function scoreEntry(e) {
  if (!e) return 0;
  let s = 0;
  if (e.extraction === 'structured' || e.extraction === 'xml') s += 2;
  if (e.attachment) s += 1;
  if (e.amount != null) s += 1;
  if (e.invoiceNumber) s += 1;
  const subj = foldText(e.subject);
  if (INVOICE_WORDS.some((w) => subj.includes(w))) s += 1;
  if (BILLING_SENDER.test(String(e.from || '').toLowerCase())) s += 1;
  return s;
}
export const CANDIDATE_SCORE = 2;
export const isCandidate = (e) => scoreEntry(e) >= CANDIDATE_SCORE;

// Month names (folded, several languages, full and short): a variable part like a number.
const MONTHS = new Set(('january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec '
  + 'enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre ene abr ago dic '
  + 'januar februar marz april mai juni juli august september oktober november dezember '
  + 'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre '
  + 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre '
  + 'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro').split(' '));
const isVariable = (tok) => /\d/.test(tok) || MONTHS.has(tok.replace(/[^\p{L}]/gu, ''));
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// Cluster subjects into templates: variable tokens (numbers, dates, months) are holes; same-length shapes that
// differ in at most a third of their words (one word for short subjects) merge, the differing words becoming
// holes. Returns [{ readable, re, count, subjects }], most frequent first. Every `re` passes saferegex.
export function induceTemplates(subjects) {
  const shapes = new Map();
  for (const raw of subjects || []) {
    const f = foldText(raw);
    if (!f) continue;
    const toks = f.split(' ').map((t) => (isVariable(t) ? '*' : t));
    const key = toks.join(' ');
    const g = shapes.get(key) || { toks, subjects: [] };
    g.subjects.push(raw);
    shapes.set(key, g);
  }
  let groups = [...shapes.values()].sort((a, b) => b.subjects.length - a.subjects.length);
  const merged = [];
  for (const g of groups) {
    const host = merged.find((m) => m.toks.length === g.toks.length && canMerge(m.toks, g.toks));
    if (host) { host.toks = host.toks.map((t, i) => (t === g.toks[i] ? t : '*')); host.subjects.push(...g.subjects); }
    else merged.push({ toks: [...g.toks], subjects: [...g.subjects] });
  }
  const out = merged.map((m) => {
    const toks = m.toks.filter((t, i) => !(t === '*' && m.toks[i - 1] === '*')); // collapse runs of holes
    return { readable: toks.join(' '), re: '^' + toks.map((t) => (t === '*' ? '.+' : reEscape(t))).join(' ') + '$', count: m.subjects.length, subjects: m.subjects };
  });
  return out.sort((a, b) => b.count - a.count);
}
function canMerge(a, b) {
  let diff = 0, literalSame = 0;
  for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) diff++; else if (a[i] !== '*') literalSame++; }
  const allowed = Math.max(1, Math.floor(a.length / 3));
  return diff <= allowed && literalSame >= Math.ceil(a.length / 2);
}

const domainOf = (from) => String(from || '').toLowerCase().split('@')[1] || '';

// Registrable domain, approximately: the last two labels, or three under a second-level like co.uk / com.au.
export function baseDomain(d) {
  const p = String(d || '').toLowerCase().split('.').filter(Boolean);
  if (p.length <= 2) return p.join('.');
  const sl = p[p.length - 2];
  return (p[p.length - 1].length === 2 && /^(co|com|org|net|gov|gob|ac|edu|or|ne)$/.test(sl)) ? p.slice(-3).join('.') : p.slice(-2).join('.');
}
// Display names that say nothing about WHO sends (they would merge unrelated companies).
const GENERIC_NAME_WORDS = new Set(['billing', 'team', 'noreply', 'no', 'reply', 'no-reply', 'support', 'notifications', 'notification', 'info', 'service', 'services', 'customer', 'customers', 'accounts', 'account', 'invoices', 'invoice', 'receipts', 'payments', 'facturacion', 'facturas', 'factura', 'atencion', 'al', 'cliente', 'clientes', 'notificaciones', 'servicio', 'the', 'de', 'do', 'not', 'mailer', 'daemon', 'admin', 'hello', 'hola', 'contact', 'contacto', 'orders', 'pedidos']);
const nameKey = (name) => {
  const words = foldText(name).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean);
  return words.length && words.some((w) => !GENERIC_NAME_WORDS.has(w)) ? words.join(' ') : '';
};

// Legal forms say nothing about who a company is: two merchants both "Limited" are not one provider.
const LEGAL_WORDS = new Set(['limited', 'ltd', 'inc', 'llc', 'gmbh', 'pte', 'plc', 'corp', 'corporation', 'company', 'slu', 'srl', 'sas', 'sarl', 'spa', 'the', 'and', 'dba']);
const nameWords = (key) => key.split(' ').filter((w) => w.length >= 3 && !GENERIC_NAME_WORDS.has(w) && !LEGAL_WORDS.has(w));
// Whether a display name is the sending domain's own company: "Pepe Energy" on pepeenergy.example is; "Alpha Widgets" on
// payhub.example is not (a platform mailing on a merchant's behalf).
const ownName = (key, dom) => {
  const brand = baseDomain(dom).split('.')[0].replace(/[^a-z0-9]/g, '');
  const words = nameWords(key);
  return !words.length || words.join('').includes(brand) || words.some((w) => w.length >= 4 && brand.includes(w));
};

// Domains that send for several unrelated companies (payment platforms, invoicing services): their own name plus a
// foreign one, or two foreign names sharing no word. Returns domain → (name key → tenant cluster id).
function platformTenants(entries) {
  const byDom = new Map();
  for (const e of entries) {
    const dom = baseDomain(domainOf(e.from)); const key = nameKey(e.fromName);
    if (!byDom.has(dom)) byDom.set(dom, { own: false, foreign: new Set() });
    const d = byDom.get(dom);
    if (!key || ownName(key, dom)) d.own = true; else d.foreign.add(key);
  }
  const out = new Map();
  for (const [dom, d] of byDom) {
    if (!d.foreign.size) continue;
    const names = [...d.foreign]; const cl = new Map(names.map((n) => [n, n]));
    const root = (x) => { while (cl.get(x) !== x) x = cl.get(x); return x; };
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const wi = new Set(nameWords(names[i]));
      if (nameWords(names[j]).some((w) => wi.has(w))) cl.set(root(names[i]), root(names[j]));
    }
    const clusters = new Set(names.map(root));
    if (d.own || clusters.size >= 2) out.set(dom, new Map(names.map((n) => [n, root(n)])));
  }
  return out;
}

// Registrable domain → name of each installed NATIVE source (one that reads the provider's own site). A provider
// mailing from one of these already arrives through that source, so its mail is not proposed by default. The
// source's own domain and its same-brand domains count; crossDomainHosts do not (a payment processor is not the
// provider). Mail-derived sources and catalog sources the user has not installed cover nothing.
export function nativeDomains(datasources = [], adapters = {}) {
  const out = new Map();
  for (const ds of datasources) {
    const a = adapters[ds && ds.adapter];
    if (!a || a.via === 'collection') continue;
    const h = checkHosts(a);
    for (const d of [h.base, ...h.brand]) if (d && !out.has(d)) out.set(d, a.name || a.id);
  }
  return out;
}

// Proposals: candidate entries grouped per provider. A provider is a connected set of sender base domains and
// (non-generic) display names: one company mails from several domains under one name (Curenergía), or under
// several names from one domain ("Pepe Energy - no-reply" / "Pepe Energy - billing"). Senders already covered
// by a rule, or dismissed, are left out. Each proposal lists every subject template of that provider's mail,
// pre-ticking those made of candidates.
// A platform mailing for several merchants is split per merchant (see platformTenants), each with its exact addresses.
export function proposals(index, { rules = [], dismissed = [], covered = new Map() } = {}) {
  const ruled = (e) => rules.some((r) => senderMatches(r.senders, e.from)) || dismissed.some((d) => senderMatches([d], e.from));
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const node = (x) => { if (!parent.has(x)) parent.set(x, x); return x; };
  const union = (a, b) => { const ra = find(node(a)), rb = find(node(b)); if (ra !== rb) parent.set(ra, rb); };
  const live = Object.values(index || {}).filter((e) => e && !e.gone && !ruled(e) && domainOf(e.from));
  const platforms = platformTenants(live);
  // A merchant on a platform is its own node, never joined to the platform's domain; its name still joins it to any
  // domain of its own it also mails from.
  const nodeOf = (e) => {
    const dom = baseDomain(domainOf(e.from)); const tenants = platforms.get(dom); const key = nameKey(e.fromName);
    return tenants && tenants.has(key) ? 't:' + dom + ':' + tenants.get(key) : 'd:' + dom;
  };
  for (const e of live) {
    const n = node(nodeOf(e)); const key = nameKey(e.fromName);
    if (key && (n.startsWith('t:') || !platforms.has(baseDomain(domainOf(e.from))))) union(n, 'n:' + key);
  }
  const groups = new Map();
  for (const e of live) {
    const own = nodeOf(e); const key = find(own);
    const g = groups.get(key) || { key, names: new Map(), senders: new Set(), via: new Set(), entries: [] };
    g.entries.push(e);
    if (own.startsWith('t:')) { g.senders.add(String(e.from).toLowerCase()); g.via.add(own.split(':')[1]); } else g.senders.add(domainOf(e.from));
    if (e.fromName) g.names.set(e.fromName, (g.names.get(e.fromName) || 0) + 1);
    groups.set(key, g);
  }
  const out = [];
  for (const g of groups.values()) {
    const cands = g.entries.filter(isCandidate);
    if (!cands.length) continue;
    const candSubjects = new Set(cands.map((e) => e.subject));
    const templates = induceTemplates(g.entries.map((e) => e.subject)).map((t) => {
      const c = t.subjects.filter((x) => candSubjects.has(x)).length;
      return { readable: t.readable, re: t.re, count: t.count, candidates: c, suggested: c * 2 >= t.count };
    });
    const named = [...g.names.entries()].sort((a, b) => (!!nameKey(b[0]) - !!nameKey(a[0])) || b[1] - a[1])[0];
    const senders = [...g.senders].filter(Boolean).sort();
    // Covered only by the sender's OWN domain: an exact platform address is a merchant, not the platform.
    const by = senders.filter((s) => !s.includes('@')).map((d) => covered.get(registrableDomain(d))).find(Boolean);
    const p = { key: g.key, name: named && nameKey(named[0]) ? named[0] : g.key.replace(/^[a-z]:/, ''), senders, candidates: cands.length, total: g.entries.length, templates };
    if (g.via.size) p.via = [...g.via].sort().join(', ');
    if (by) p.coveredBy = by;
    out.push(p);
  }
  return out.sort((a, b) => (!!a.coveredBy - !!b.coveredBy) || b.candidates - a.candidates);
}

// The confirmed rule from the user's choice on a proposal.
export function ruleFromChoice(proposal, { accepted = [], rejected = [] } = {}) {
  const r = { senders: [...new Set(proposal.senders)], subjects: [...new Set(accepted)] };
  if (rejected.length) r.rejected = [...new Set(rejected)];
  return r;
}

// Drift: invoice-like mail from a ruled sender that matches no accepted template (and no rejected one) —
// the provider changed its wording. Offered as new templates, never dropped silently.
export function driftTemplates(index, rule) {
  const loose = Object.values(index || {}).filter((e) => e && !e.gone && senderMatches(rule.senders, e.from) && !ruleMatches(rule, e) && !ruleMatches({ senders: rule.senders, subjects: rule.rejected || [] }, e) && isCandidate(e));
  return induceTemplates(loose.map((e) => e.subject));
}
