// Mail collections (EMAIL-SOURCE.md): the mailbox is a COLLECTION Habeas indexes without copying anything.
// Each index entry is one (message, invoice): which message (by Message-ID), which attachment, sender,
// subject, date and whatever was extracted. Providers found in the index become DERIVED SOURCES — ordinary
// sources whose list is answered from this index (collectionNet) instead of a website, so the store, the
// account picker, routes and query treat them like any other source.
// The pure parts (entries, merge, rule matching, the index "net") have no I/O; storage is the last section.
import { chrome } from './ext.js';
import { normalizeMessageId, computedMessageId, foldText } from './mailid.js';
import { extractFromMessage } from './extract.js';
import { listInventory } from '../runtime/inventory.js';

export const isPdf = (a) => /pdf/i.test(String(a && a.mime || '')) || /\.pdf$/i.test(String(a && a.name || ''));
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

// ── Reading a mailbox through its collection definition ─────────────────────────────────────────────────────
// A dotted path where a `key[]` segment fans out over an array: every value reached, flattened.
export function pathAll(obj, path) {
  let cur = [obj];
  for (const seg of String(path).split('.')) {
    const fan = seg.endsWith('[]'), key = fan ? seg.slice(0, -2) : seg;
    const next = [];
    for (const o of cur) { const v = o == null ? undefined : o[key]; if (fan) { if (Array.isArray(v)) next.push(...v); } else if (v !== undefined) next.push(v); }
    cur = next;
  }
  return cur;
}
const at = (o, p) => pathAll(o, p)[0];

// Which account a webmail tab is signed in as, and its account index, per the definition's `accountFrom`.
export function accountOfTab(def, tab) {
  const af = (def && def.accountFrom) || {};
  const m = af.title ? new RegExp(af.title).exec(String((tab && tab.title) || '')) : null;
  if (!m) return null;
  const u = af.urlIndex ? new RegExp(af.urlIndex).exec(String((tab && tab.url) || '')) : null;
  return { account: m[1].toLowerCase(), u: u ? u[1] : '0' };
}

// Listed thread docs → plain messages, by the definition's `message` paths. `thread` (the webmail's own id) is
// kept only for this run — to read an attachment now — and never reaches the index.
export function messagesFromDocs(def, docs) {
  const mp = def.message, out = [];
  for (const d of docs || []) {
    const raw = d && (d._raw || d);
    const list = at(raw, mp.list);
    const thread = at(raw, def.api.list.detail.idPath);
    // Some fields live only in the search list (Gmail's sender display name): join them in by message id.
    const fl = mp.fromList;
    const listed = new Map();
    if (fl) for (const lm of [].concat(at(raw, fl.list) || [])) if (lm != null) listed.set(String(at(lm, fl.id)), lm);
    for (const m of Array.isArray(list) ? list : []) {
      const atts = at(m, mp.attachments);
      const lm = fl ? listed.get(String(at(m, fl.key))) : null;
      const pick = (k) => { const v = lm && fl.fields[k] ? at(lm, fl.fields[k]) : undefined; return v != null && v !== '' ? v : at(m, mp[k]); };
      out.push({
        messageId: at(m, mp.messageId), from: pick('from'), fromName: pick('fromName'), to: at(m, mp.to),
        subject: at(m, mp.subject), date: at(m, mp.date),
        html: pathAll(m, mp.html).filter((x) => typeof x === 'string').join('\n'),
        attachments: (Array.isArray(atts) ? atts : []).map((a) => ({ part: at(a, mp.attachment.part), name: at(a, mp.attachment.name), mime: at(a, mp.attachment.mime), size: at(a, mp.attachment.size) })),
        thread,
      });
    }
  }
  return out;
}

const fillLink = (tpl, vals) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vals[k] == null ? m : encodeURIComponent(vals[k])));
export function attachmentUrl(def, { account, thread, part }) { return def.open && def.open.attachment ? fillLink(def.open.attachment, { account, thread, part }) : null; }

// The search text: the definition's prefilter, plus every sender of a confirmed rule (a rule's invoices may
// carry none of the prefilter's words).
export function searchFilter(def, rules) {
  const senders = [...new Set((rules || []).flatMap((r) => r.senders || []))];
  return senders.length ? `${def.prefilter} OR from:(${senders.join(' OR ')})` : def.prefilter;
}

// Index a mailbox: list it through the ordinary engine (date windows + batched detail), map the messages,
// extract figures, merge into the index (never deleting) and save. A PDF is read — in memory, then dropped —
// only for a message of a confirmed rule whose body gave no amount. Returns { added, updated, total }.
//   deps: getIdx/saveIdx (storage), readPdf(url) → pdfInfo result, list (listInventory, for tests)
export async function indexCollection({ def, collectionId, account, u = '0', auth, net, max, rules = [], signal, onProgress, readPdf, getIdx = getIndex, saveIdx = saveIndex, list = listInventory }) {
  const span = def.api.list.windows || {};
  const eff = {
    ...def,
    api: { ...def.api, list: { ...def.api.list, windows: { ...span, max: max || span.max }, vars: { ...(def.api.list.vars || {}), q: String((def.api.list.vars || {}).q || '{filter}').split('{filter}').join(searchFilter(def, rules)) } } },
  };
  const ctxAuth = { ...(auth || {}), __ctx: { ...((auth && (auth.__ctx || auth.ctx)) || {}), u } };
  const startedAt = new Date().toISOString();
  const docs = await list(eff, ctxAuth, net, { signal, onProgress });
  const messages = messagesFromDocs(def, docs);
  const mailbox = { provider: def.id, account };
  const fresh = [];
  const self = String(account || '').toLowerCase();
  for (const m of messages) {
    if (self && String(m.from || '').toLowerCase() === self) continue; // the account's own mail is never an invoice it received
    const inRule = rules.some((r) => (r.senders || []).length && ruleMatches({ senders: r.senders }, { from: String(m.from || '').toLowerCase(), subject: m.subject }));
    const pdfFor = new Map();
    if (readPdf && inRule) {
      const first = extractFromMessage(m, null);
      if (first.amount == null) {
        for (const a of (m.attachments || []).filter(isPdf)) {
          try { pdfFor.set(a, await readPdf(attachmentUrl(def, { account, thread: m.thread, part: a.part }))); } catch (e) { /* unreadable: index without figures */ }
        }
      }
    }
    for (const e of entriesFromMessages([m], mailbox, { extract: (msg, a) => extractFromMessage(msg, a ? pdfFor.get(a) || null : null) })) {
      const url = messageLink(def, e); if (url) e.messageUrl = url;
      fresh.push(e);
    }
  }
  const days = Math.max(1, windowDays(max || span.max || '3y'));
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const from = new Date(today.getTime() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const to = new Date(today.getTime() + 86400000).toISOString().slice(0, 10);
  const r = mergeIndex(await getIdx(collectionId), fresh, { from, to, complete: !(signal && signal.aborted), at: startedAt });
  await saveIdx(collectionId, r.index);
  return { added: r.added, updated: r.updated, total: Object.keys(r.index).length, scanned: messages.length };
}
function windowDays(w) { const m = /^(\d+)\s*([dmy])$/.exec(String(w).trim()); if (!m) return 1095; return +m[1] * (m[2] === 'd' ? 1 : m[2] === 'm' ? 30 : 365); }

// ── Storage: one index per collection in storage.local (local to this browser; never synced, never sent).
const KEY = (id) => 'habeas:collection:' + id;
export async function getIndex(collectionId) { try { return (await chrome.storage.local.get(KEY(collectionId)))[KEY(collectionId)] || {}; } catch (e) { return {}; } }
export async function saveIndex(collectionId, index) { await chrome.storage.local.set({ [KEY(collectionId)]: index }); }
