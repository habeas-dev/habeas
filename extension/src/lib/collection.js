// Mail collections (EMAIL-SOURCE.md): the mailbox is a COLLECTION Habeas indexes without copying anything.
// Each index entry is one (message, invoice): which message (by Message-ID), which attachment, sender,
// subject, date and whatever was extracted. Providers found in the index become DERIVED SOURCES — ordinary
// sources whose list is answered from this index (collectionNet) instead of a website, so the store, the
// account picker, routes and query treat them like any other source.
// The pure parts (entries, merge, rule matching, the index "net") have no I/O; storage is the last section.
import { chrome } from './ext.js';
import { normalizeMessageId, computedMessageId, foldText } from './mailid.js';

const isPdf = (a) => /pdf/i.test(String(a && a.mime || '')) || /\.pdf$/i.test(String(a && a.name || ''));
const dayOf = (d) => { const t = typeof d === 'number' ? d : Date.parse(d); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };

// Messages (already mapped from the webmail's answer by the collection definition) → index entries. One entry
// per PDF attachment, numbered 1..n by their order among the PDFs; a message with no PDF gives one entry,
// position 0 (a receipt in the body). The body is never stored: `opts.extract(message, attachment)` may
// return extracted fields (amount, currency, identifier tokens…) to keep instead.
export function entriesFromMessages(messages, mailbox, opts = {}) {
  const out = [];
  for (const m of messages || []) {
    if (!m) continue;
    const header = normalizeMessageId(m.messageId);
    const messageId = header || computedMessageId(m);
    const pdfs = (m.attachments || []).filter(isPdf);
    const base = {
      messageId, messageIdKind: header ? 'header' : 'computed',
      mailbox: { provider: mailbox.provider, account: mailbox.account },
      from: String(m.from || '').trim().toLowerCase(), fromName: m.fromName || undefined,
      subject: m.subject || '', date: dayOf(m.date),
    };
    const slots = pdfs.length ? pdfs.map((a, i) => [i + 1, a]) : [[0, null]];
    for (const [pos, a] of slots) {
      const e = { id: messageId + '#' + pos, ...base, attachment: a ? { position: pos, name: a.name, size: a.size, mime: a.mime, part: a.part } : null };
      if (opts.extract) Object.assign(e, opts.extract(m, a) || {});
      out.push(prune(e));
    }
  }
  return out;
}
const prune = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };

// Fields that record a USER decision about an entry; a rescan never overwrites them.
const USER_KEYS = ['contract', 'contractBy', 'dismissed'];

// Merge a scan into the index. Adopt, never clobber (the store's rule): entries are added or updated, never
// removed. An entry the scan did not see is marked `gone` ONLY when the scan was complete and its window
// covered the entry's date — an interrupted or partial scan proves nothing. A gone entry seen again returns.
export function mergeIndex(index, fresh, scan = {}) {
  const out = { ...(index || {}) };
  const seen = new Set();
  let added = 0, updated = 0;
  for (const e of fresh || []) {
    seen.add(e.id);
    const old = out[e.id];
    if (!old) { out[e.id] = { ...e }; added++; continue; }
    const m = { ...old, ...e };
    for (const k of USER_KEYS) if (old[k] !== undefined) m[k] = old[k];
    delete m.gone; delete m.goneAt;
    out[e.id] = m; updated++;
  }
  if (scan.complete && scan.from && scan.to) {
    for (const [id, e] of Object.entries(out)) {
      if (seen.has(id) || e.gone || !e.date) continue;
      if (e.date >= scan.from && e.date < scan.to) out[id] = { ...e, gone: true, goneAt: scan.at || new Date().toISOString() };
    }
  }
  return { index: out, added, updated };
}

// Does an entry belong to a rule = sender set + accepted subject templates (- rejected ones)? A sender is an
// address or a domain (matches the domain and its subdomains). Templates are regular expressions matched on
// the FOLDED subject (case and accents ignored), so "Curenergía"/"Curenergia" cannot split a rule.
export function senderMatches(senders, from) {
  const f = String(from || '').toLowerCase();
  const dom = f.split('@')[1] || '';
  return (senders || []).some((s) => { const x = String(s).toLowerCase().replace(/^@/, ''); return x.includes('@') ? f === x : (dom === x || dom.endsWith('.' + x)); });
}
const reCache = new Map();
export function compileTemplate(src) {
  if (reCache.has(src)) return reCache.get(src);
  let re = null; try { re = new RegExp(src, 'i'); } catch (e) { re = null; }
  reCache.set(src, re);
  return re;
}
export function ruleMatches(rule, entry) {
  if (!rule || !entry || !senderMatches(rule.senders, entry.from)) return false;
  const subj = foldText(entry.subject);
  const hit = (list) => (list || []).some((t) => { const re = compileTemplate(t); return !!(re && re.test(subj)); });
  if (hit(rule.rejected)) return false;
  return !rule.subjects || !rule.subjects.length ? true : hit(rule.subjects);
}

// A fetch-shaped function answering a DERIVED source's requests from the index, so the ordinary engine
// (listInventory → listSourceInto) lists it: `/entries[?contract=ID]` → the live entries matching the rule
// (optionally one contract), `/contracts` → the contracts known for it. Nothing leaves the browser.
export function collectionNet(index, rule, contracts) {
  const reply = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  return async (url) => {
    const s = String(url).replace(/^[a-z]+:(\/\/[^/]*)?/i, '');
    const [path, qs] = s.split('?');
    const q = new URLSearchParams(qs || '');
    if (path.endsWith('/contracts')) return reply({ contracts: contracts || [] });
    const want = q.get('contract');
    const entries = Object.values(index || {}).filter((e) => !e.gone && !e.dismissed && ruleMatches(rule, e) && (!want || String(e.contract) === want));
    return reply({ entries });
  };
}

// The webmail link to the message itself (Cuéntamo's fallback "open" and the Archive's "open in mail"),
// built from the Message-ID through the collection definition's template. A computed id has no link.
export function messageLink(def, entry) {
  const t = def && def.open && def.open.message;
  if (!t || !entry || entry.messageIdKind === 'computed' || !normalizeMessageId(entry.messageId)) return null;
  const vals = { account: (entry.mailbox && entry.mailbox.account) || '', messageId: entry.messageId };
  return t.replace(/\{(account|messageId)\}/g, (m, k) => encodeURIComponent(vals[k]));
}

// ── Storage: one index per collection in storage.local (local to this browser; never synced, never sent).
const KEY = (id) => 'habeas:collection:' + id;
export async function getIndex(collectionId) { try { return (await chrome.storage.local.get(KEY(collectionId)))[KEY(collectionId)] || {}; } catch (e) { return {}; } }
export async function saveIndex(collectionId, index) { await chrome.storage.local.set({ [KEY(collectionId)]: index }); }
