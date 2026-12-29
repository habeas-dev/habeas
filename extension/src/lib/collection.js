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
import { parseMime, mimePart } from './mime.js';

export const isPdf = (a) => /pdf/i.test(String(a && a.mime || '')) || /\.pdf$/i.test(String(a && a.name || ''));
// A date as a UTC day. Numbers (or digit strings) are epoch: seconds when small (Yahoo), else milliseconds.
const toMs = (d) => { if (d == null || d === '') return NaN; if (typeof d === 'number' || /^\d+$/.test(String(d))) { const n = Number(d); return n < 1e11 ? n * 1000 : n; } return Date.parse(d); };
const dayOf = (d) => { const t = toMs(d); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };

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
const USER_KEYS = ['contract', 'contractBy', 'contractAt', 'dismissed'];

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
    if (old.gone) m.seenAt = scan.at || new Date().toISOString(); // back after being gone: newer than another device's `gone`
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
// Whether the headers a webmail's own page sends (and Habeas replays) have been captured yet. They live only in
// memory: after the extension reloads they are back only once the webmail tab makes a request of its own. A
// definition that replays none (iCloud: cookies only) always has its session.
export function hasSession(def, auth) {
  const need = (def && def.auth && def.auth.replayHeaders) || [];
  if (!need.length) return true;
  const have = new Set();
  const add = (h) => { for (const k of Object.keys(h || {})) have.add(k.toLowerCase()); };
  if (auth) { add(auth.merged); for (const v of Object.values(auth.byPath || {})) add(v && (v.headers || v)); }
  return need.some((h) => have.has(String(h).toLowerCase()));
}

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

// The captured headers to replay for a path: exact path first, else everything captured for the host.
export function authHeaders(auth, path) {
  if (!auth) return {};
  if (auth.byPath || auth.merged) return (path && auth.byPath && auth.byPath[path]) || auth.merged || {};
  return auth;
}
const fillU = (s, u) => String(s).split('{ctx.u}').join(String(u)).split('{u}').join(String(u));
// Replace whole-leaf placeholders of a JSON template ({part}, {messageId}…) with values, keeping types.
function fillLeaves(node, vals) {
  if (Array.isArray(node)) return node.map((x) => fillLeaves(x, vals));
  if (node && typeof node === 'object') { const o = {}; for (const k of Object.keys(node)) o[k] = fillLeaves(node[k], vals); return o; }
  if (typeof node !== 'string') return node;
  const one = /^\{(\w+)\}$/.exec(node);
  return one && Object.prototype.hasOwnProperty.call(vals, one[1]) ? vals[one[1]] : node;
}
// POST a JSON request described by the definition (path on api.host, extra headers, JSON body) through the tab.
async function defRequest(def, net, auth, req, u, vals = {}) {
  const path = fillU(req.path, u);
  const res = await net((req.host || def.api.host) + path, {
    method: req.method || 'POST', credentials: 'include',
    headers: { accept: 'application/json', 'content-type': req.contentType || 'application/json; charset=utf-8', ...authHeaders(auth, path.split('?')[0]), ...(req.headers || {}) },
    body: req.rawBody != null ? String(req.rawBody) : JSON.stringify(fillLeaves(req.body || {}, vals)),
  });
  if (!res || !res.ok) throw new Error('request ' + (res && res.status));
  return res.json();
}

// Which account the open webmail tab is, and its account index. From the tab title when the webmail shows it
// there (Gmail); otherwise from a request the definition describes (Outlook: the session's own settings).
export async function resolveAccount(def, tab, net, auth) {
  const af = (def && def.accountFrom) || {};
  if (af.title) return accountOfTab(def, tab);
  const um = af.urlIndex ? new RegExp(af.urlIndex).exec(String((tab && tab.url) || '')) : null;
  const u = um ? um[1] : '0';
  // A start-up call that also yields per-account values every other call needs (iCloud: dsid, its mail server).
  if (af.session && net) {
    try {
      const j = await defRequest(def, net, auth, af.session, u);
      const email = [].concat(af.session.emailPath).map((p) => at(j, p)).find(Boolean);
      if (!email) return null;
      const ctx = {};
      for (const [k, p] of Object.entries(af.session.ctx || {})) { const v = at(j, p); if (v != null) ctx[k] = String(v).replace(/:443(?=\/|$)/, '').replace(/\/$/, ''); }
      return { account: String(email).toLowerCase(), u, ctx };
    } catch (e) { return null; }
  }
  if (!af.request || !net) return null;
  try {
    const email = at(await defRequest(def, net, auth, af.request, u), af.request.emailPath);
    return email ? { account: String(email).toLowerCase(), u } : null;
  } catch (e) { return null; }
}

// The bytes of one attachment, fetched in the tab: a plain link (Gmail) or a request whose answer carries the
// file in base64 (Outlook). Read in memory by the caller and dropped — never stored.
export async function downloadAttachment(def, net, auth, { account, thread, part, ref, u = '0', url: fieldUrl }, extFetch, { via } = {}) {
  const o = def.open || {};
  const fromExt = (via || o.attachmentVia) === 'extension'; // the file fetched by the extension, not the page (a host the page may not read)
  // The webmail hands each attachment its own download link, on a host the page itself may not call (Yahoo's
  // apis.mail.yahoo.com refuses the page's origin): fetched from the extension, with the host permission.
  // The attachment only inside the original message (iCloud): fetch the .eml, take the part by its number.
  if (o.attachmentEml) {
    const ctx = (auth && (auth.__ctx || auth.ctx)) || {};
    const path = String(o.attachmentEml.path).replace(/\{ctx\.(\w+)\}/g, (m, k) => encodeURIComponent(ctx[k] == null ? '' : ctx[k])).split('{thread}').join(encodeURIComponent(thread == null ? '' : thread));
    const res = await net(def.api.host + path, { method: 'GET', credentials: 'include' });
    if (!res || !res.ok) throw new Error('download ' + (res && res.status));
    const p = mimePart(parseMime(await res.text()), part);
    if (!p || !p.bytes) throw new Error('no such part');
    return p.bytes;
  }
  if (o.attachmentFromField) {
    if (!fieldUrl) throw new Error('no attachment link');
    const f = fromExt ? (extFetch || globalThis.fetch.bind(globalThis)) : net;
    const res = await f(fieldUrl, { method: 'GET', credentials: 'include' });
    if (!res || !res.ok) throw new Error('download ' + (res && res.status));
    return new Uint8Array(await (await res.blob()).arrayBuffer());
  }
  if (o.attachmentRequest) {
    const r = o.attachmentRequest;
    const b64 = at(await defRequest(def, net, auth, r, u, { part, thread }), r.contentPath);
    if (typeof b64 !== 'string') throw new Error('no attachment content');
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const url = attachmentUrl(def, { account, thread, part, ref });
  if (!url) throw new Error('no attachment link');
  const res = await (fromExt ? (extFetch || globalThis.fetch.bind(globalThis)) : net)(url, { method: 'GET', credentials: 'include' });
  if (!res || !res.ok) { const e = new Error('download ' + (res && res.status)); if (res && res.status === 0 && res.text) e.cause = await res.text().catch(() => ''); throw e; }
  return new Uint8Array(await (await res.blob()).arrayBuffer());
}

// Listed thread docs → plain messages, by the definition's `message` paths. `thread` (the webmail's own id) is
// kept only for this run — to read an attachment now — and never reaches the index.
export function messagesFromDocs(def, docs) {
  const mp = def.message, out = [];
  for (const d of docs || []) {
    const raw = d && (d._raw || d);
    const list = mp.list === '.' ? [raw] : at(raw, mp.list); // '.': the listed item IS the message (Yahoo)
    const threadOf = (m) => (mp.thread ? at(m, mp.thread) : at(raw, def.api.list.detail.idPath));
    // Some fields live only in the search list (Gmail's sender display name): join them in by message id.
    const fl = mp.fromList;
    const listed = new Map();
    if (fl) for (const lm of [].concat(at(raw, fl.list) || [])) if (lm != null) listed.set(String(at(lm, fl.id)), lm);
    for (const m of Array.isArray(list) ? list : []) {
      const atts = at(m, mp.attachments);
      const lm = fl ? listed.get(String(at(m, fl.key))) : null;
      const pick = (k) => { const v = lm && fl.fields[k] ? at(lm, fl.fields[k]) : undefined; return v != null && v !== '' ? v : at(m, mp[k]); };
      // A From given as one header string ("Name <address>", iCloud) is split into address and name.
      let from = pick('from'), fromName = pick('fromName');
      const fm = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(String(from || ''));
      if (fm) { from = fm[2]; if (!fromName && fm[1]) fromName = fm[1].trim(); }
      out.push({
        messageId: at(m, mp.messageId), from, fromName, to: at(m, mp.to),
        subject: at(m, mp.subject), date: at(m, mp.date),
        html: pathAll(m, mp.html).filter((x) => typeof x === 'string').join('\n'),
        attachments: (Array.isArray(atts) ? atts : []).map((a) => ({ part: at(a, mp.attachment.part), name: at(a, mp.attachment.name), mime: at(a, mp.attachment.mime), size: at(a, mp.attachment.size), ...(mp.attachment.url ? { url: at(a, mp.attachment.url) } : {}) })),
        thread: threadOf(m),
        ...(mp.ref ? { ref: at(m, mp.ref) } : {}), // the message's own webmail id (Gmail's attachment link needs it)
      });
    }
  }
  return out;
}

// `{name}` fills a value; `{name:hex}` writes the number a value ENDS in as hex (Gmail's "msg-f:<decimal>" message
// id is what its attachment link takes, in hex).
const hexTail = (v) => { const d = /(\d+)$/.exec(String(v)); return d ? BigInt(d[1]).toString(16) : null; };
const fillLink = (tpl, vals) => String(tpl).replace(/\{(\w+)(?::(hex))?\}/g, (m, k, f) => {
  const v = vals[k] == null ? null : (f === 'hex' ? hexTail(vals[k]) : vals[k]);
  return v == null ? m : encodeURIComponent(v);
});
export function attachmentUrl(def, { account, thread, part, ref }) { return def.open && def.open.attachment ? fillLink(def.open.attachment, { account, thread, part, ref }) : null; }

// The search text: the definition's prefilter, plus every sender of a confirmed rule (a rule's invoices may
// carry none of the prefilter's words).
// The list's vars with {filter} expanded — only for a definition whose search is a query TEXT (Gmail). A webmail
// whose search is a structured restriction (Outlook) carries its prefilter in the body instead.
function withFilter(def, rules) {
  const v = { ...(def.api.list.vars || {}) };
  if (typeof v.q === 'string' && v.q.includes('{filter}')) v.q = v.q.split('{filter}').join(searchFilter(def, rules));
  return v;
}
export function searchFilter(def, rules) {
  const senders = [...new Set((rules || []).flatMap((r) => r.senders || []))];
  return senders.length ? `${def.prefilter} OR from:(${senders.join(' OR ')})` : def.prefilter;
}

// Index a mailbox: list it through the ordinary engine (date windows + batched detail), map the messages,
// extract figures, merge into the index (never deleting) and save. A PDF is read — in memory, then dropped —
// only for a message of a confirmed rule whose body gave no amount. Returns { added, updated, total }.
//   deps: getIdx/saveIdx (storage), readPdf(bytes) → pdfInfo result, list (listInventory, for tests)
export async function indexCollection({ def: baseDef, collectionId, account, u = '0', ctx = null, auth, net, max, rules = [], signal, onProgress, readPdf, extFetch, getIdx = getIndex, saveIdx = saveIndex, list = listInventory }) {
  const def = withSessionHost(baseDef, ctx);
  const span = def.api.list.windows || {};
  const eff = {
    ...def,
    api: { ...def.api, list: { ...def.api.list, windows: { ...span, max: max || span.max }, vars: withFilter(def, rules) } },
  };
  const ctxAuth = { ...(auth || {}), __ctx: { ...((auth && (auth.__ctx || auth.ctx)) || {}), ...(ctx || {}), u } };
  const startedAt = new Date().toISOString();
  const report = (p) => { if (onProgress) { try { onProgress(p); } catch (e) {} } };
  const docs = await list(eff, ctxAuth, net, { signal, onProgress: (info) => report({ phase: 'search', found: ((info && info.docs) || []).length, since: info && info.since }) });
  const messages = messagesFromDocs(def, docs);
  const mailbox = { provider: def.id, account };
  const fresh = [];
  const self = String(account || '').toLowerCase();
  let done = 0;
  for (const m of messages) {
    report({ phase: 'read', done: ++done, total: messages.length });
    if (self && String(m.from || '').toLowerCase() === self) continue; // the account's own mail is never an invoice it received
    const inRule = rules.some((r) => (r.senders || []).length && ruleMatches({ senders: r.senders }, { from: String(m.from || '').toLowerCase(), subject: m.subject }));
    const pdfFor = new Map();
    if (readPdf && inRule) {
      const first = extractFromMessage(m, null);
      if (first.amount == null) {
        for (const a of (m.attachments || []).filter(isPdf)) {
          try { pdfFor.set(a, await readPdf(await downloadAttachment(def, net, ctxAuth, { account, thread: m.thread, part: a.part, ref: m.ref, u, url: a.url }, extFetch))); } catch (e) { /* unreadable: index without figures */ }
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
// A webmail whose API server differs per account (iCloud's pNN-mccgateway) names it in its start-up call.
export function withSessionHost(def, ctx) {
  const k = def && def.api && def.api.hostFromCtx;
  if (!k || !ctx || !ctx[k]) return def;
  return { ...def, api: { ...def.api, host: ctx[k] } };
}
function windowDays(w) { const m = /^(\d+)\s*([dmy])$/.exec(String(w).trim()); if (!m) return 1095; return +m[1] * (m[2] === 'd' ? 1 : m[2] === 'm' ? 30 : 365); }

// ── Storage: one index per collection in storage.local. Its copy in the user's shared archive: lib/mailindex.js.
const KEY = (id) => 'habeas:collection:' + id;
// The stored indexes of mailboxes no longer in the config (removed, or lost): dead weight against the quota.
export function orphanIndexKeys(keys, collections) {
  const live = new Set((collections || []).map((c) => KEY(c.id)));
  return (keys || []).filter((k) => k.startsWith('habeas:collection:') && !live.has(k));
}
export async function getIndex(collectionId) { try { return (await chrome.storage.local.get(KEY(collectionId)))[KEY(collectionId)] || {}; } catch (e) { return {}; } }
export async function saveIndex(collectionId, index) { await chrome.storage.local.set({ [KEY(collectionId)]: index }); }
