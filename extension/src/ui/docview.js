// Full-tab viewer for a delivered document. Opened by the popup's Documents tab with ?sink=&src=&id=.
// It re-fetches the file itself (rather than receiving a blob: URL from the popup, which the popup would
// revoke on close) so PDFs/HTML/images render full-size and reliably. src = the source's base id
// (adapter.id); id = the item's internalId; sink = the delivery sink id it was retrieved from.
import { chrome } from '../lib/ext.js';
import { getConfig } from '../lib/config.js';
import { getAdapters } from '../adapters/index.js';
import { listSources, getSource, getSourceCached, readRange } from '../lib/store.js';
import { getDocMeta } from '../lib/state.js';
import { retrieveDelivered } from '../lib/retrieve.js';
import { isMailRecord, fetchFromMailbox } from '../lib/mailfetch.js';
import { mailDeps } from '../lib/mailfetchdeps.js';
import { t } from '../lib/i18n.js';
import { storeIdOf } from '../lib/instances.js';
import { outputsOf, storeKeyOf } from '../lib/outputs.js';
import { cardModel, findCached, findEntry, hasNoDocument } from '../lib/entrycard.js';

const qs = new URLSearchParams(location.search);
const sinkId = qs.get('sink'), base = qs.get('src'), id = qs.get('id'), preferExt = qs.get('ext') || undefined;
const bar = document.getElementById('bar');
const mount = document.getElementById('mount');
document.getElementById('loading').textContent = t('entry_loading_long'); // until an entry, a file or an error replaces it
const fail = (m) => { mount.innerHTML = ''; const p = document.createElement('p'); p.className = 'msg'; p.textContent = m; mount.appendChild(p); };

const el = (tag, txt, cls) => { const n = document.createElement(tag); if (txt != null) n.textContent = txt; if (cls) n.className = cls; return n; };
function money(v, currency) {
  const n = Number(v);
  if (typeof v !== 'number' && !(String(v).trim() && isFinite(n))) return String(v); // "4,50 €": as the source wrote it
  try { return new Intl.NumberFormat(chrome.i18n.getUILanguage(), currency ? { style: 'currency', currency } : {}).format(n); }
  catch (e) { return n + ' ' + currency; }
}
const FIELD_LABEL = { merchant: 'entry_f_merchant', date: 'entry_f_date', amount: 'entry_f_amount', description: 'entry_f_description', number: 'entry_f_number', account: 'entry_f_account', type: 'entry_f_type' };
const link = (url) => { const a = el('a', t('entry_open_source')); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
// The entry itself, when there is no file to show. Every value is written as TEXT: a record is third-party content.
function showEntry(record, title, note, detail) {
  const m = cardModel(record), box = el('div', null, 'entry');
  box.append(el('h1', title), el('p', note, 'note'));
  const dl = el('dl');
  for (const [k, v] of m.fields) dl.append(el('dt', t(FIELD_LABEL[k])), el('dd', k === 'amount' ? money(v, m.currency) : v));
  box.append(dl);
  if (m.items.length) {
    const tb = el('table');
    for (const it of m.items) { const tr = el('tr'); tr.append(el('td', (it.quantity != null ? it.quantity + ' × ' : '') + (it.name || '—')), el('td', it.price != null ? money(it.price, m.currency) : '')); tb.append(tr); }
    box.append(el('h2', t('entry_items')), tb);
  }
  if (m.url) { const p = el('p'); p.append(link(m.url)); box.append(p); }
  if (detail) { const d = el('details'); d.append(el('summary', t('entry_why')), el('pre', detail)); box.append(d); }
  mount.replaceChildren(box);
}

(async () => {
  try {
    const cfg = await getConfig();
    const sink = (cfg.sinks || []).find((s) => s.id === sinkId);
    const ADAPTERS = await getAdapters();
    const ds = cfg.datasources.find((d) => d.id === base) || cfg.datasources.find((d) => d.adapter === base);
    const adapter = (ds && ADAPTERS[ds.adapter]) || ADAPTERS[base] || null;
    const fromMail = sinkId === 'mailbox'; // a document that lives in the user's mailbox (EMAIL-SOURCE.md §6)

    const storeId = storeIdOf(ds, adapter) || base;
    const keys = adapter ? [...new Set(outputsOf(adapter).map((o) => storeKeyOf(storeId, o.stream)))] : [base];
    const entry = await findEntry([...new Set([base, storeId])], id, { listSources, getSource, keys, lastSeen: getSourceCached, readRange });
    if (!entry) {
      bar.textContent = (adapter && adapter.name) || base;
      fail(t('entry_not_found'));
      const old = await findCached(keys, id, getSourceCached);
      const url = old && cardModel(old.record).url;
      if (url) { const p = el('p', null, 'entry'); p.append(link(url)); mount.append(p); }
      return;
    }
    let record = entry.record;

    // Overlay the real date/amount learned at download time (docMeta), same as the popup.
    const known = (await getDocMeta(base).catch(() => ({})))[id];
    if (known) {
      if (known.date && !/^\d{4}-\d{2}-\d{2}/.test(record.date || '')) record = { ...record, date: known.date };
      if (typeof known.total === 'number' && record.total == null) record = { ...record, total: known.total };
    }

    const name = (adapter && adapter.name) || base;
    const label = [name, (record.date || '').slice(0, 10), fromMail ? 'mail' : sink && sink.id].filter(Boolean).join(' · ');
    bar.textContent = label + ' — ' + t('entry_loading');
    document.title = `${name} ${(record.date || '').slice(0, 10)}`;
    // No file to show → the entry's own data. "It has none" is said only when that is known (lib/entrycard.js).
    const none = hasNoDocument(adapter, entry.stream, record);
    const card = (detail) => { bar.textContent = label; showEntry(record, name, t(none ? 'entry_no_document' : 'entry_unreadable'), none ? '' : detail); };
    if (none && !preferExt) return card();
    if (!adapter || (!sink && !fromMail)) return card(t('entry_no_destination'));

    let res;
    if (fromMail) {
      if (!isMailRecord(record)) return card(t('entry_not_in_mailbox'));
      try { res = await fetchFromMailbox(record, mailDeps()); }
      catch (e) { return card(chrome.i18n.getMessage('mail_open_' + ((e && e.code) || 'download')) || String(e && e.message || e)); }
    } else {
      try { res = await retrieveDelivered(sink, adapter, record, preferExt); }
      catch (e) { return card(String((e && e.message) || e)); }
    }
    // Only the JSON detail was found, and nobody asked for it: the card reads better than raw data.
    if (res && res.blob && res.ext === 'json' && !preferExt) return card(t('entry_only_data'));
    if (!res || !res.blob) {
      return card([res && res.reason, ...((res && res.tried) || [])].filter(Boolean).join('\n'));
    }
    // Re-wrap with the MIME the extension implies (a sink hands blobs back as octet-stream) so the browser
    // renders instead of downloading. A blob PDF inside an <iframe> on an MV3 extension page is DOWNLOADED, not
    // rendered (and MV3 forbids a plugin <embed> — no `blob:` in object-src); a TOP-LEVEL navigation of this tab
    // to the blob, however, is rendered by Chrome's built-in viewer. So PDFs take over the tab; HTML/images
    // stay in the framed viewer (with the info bar).
    const kind = (res.ext || preferExt || '').toLowerCase();
    const MIME = { pdf: 'application/pdf', html: 'text/html', htm: 'text/html', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
    const blob = (MIME[kind] && res.blob.type !== MIME[kind]) ? new Blob([res.blob], { type: MIME[kind] }) : res.blob;
    const url = URL.createObjectURL(blob); // created in THIS tab → lives as long as the tab
    if (kind === 'pdf') { window.location.href = url; return; } // top-level nav → the built-in PDF viewer renders it
    const f = document.createElement('iframe'); f.className = 'frame'; f.src = url;
    mount.innerHTML = ''; mount.appendChild(f);
    bar.textContent = label;
  } catch (e) { fail((e && e.message) || String(e)); }
})();
