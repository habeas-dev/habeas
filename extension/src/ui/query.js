// Habeas's OWN picker for the external `query` hook. A consumer site asked Habeas to search the user's
// documents; the candidates are shown HERE, in Habeas's window — they never reach the requesting page.
// The user ticks the ones to hand over, and only those are routed, server-to-server, to the consumer's
// origin-bound sink. This page is the "no channel out" boundary: nothing here is readable by the site.
//
// The search runs in this page (not in the background): it can take a while on a cloud archive, and the window
// shows what is being searched, where, how far it has got and the results as they come. The user may change the
// filters and search again; what they change stays here too.
import { chrome } from '../lib/ext.js';
import { applyI18n, t } from '../lib/i18n.js';
import { getConfig } from '../lib/config.js';
import { getAdapters } from '../adapters/index.js';
import { readRange } from '../lib/store.js';
import { searchUnits, searchArchive, visibleCandidates, candKey, CANDIDATE_CAP } from '../lib/storesearch.js';

const $ = (s) => document.querySelector(s);
const reqId = new URLSearchParams(location.search).get('req');
const selected = new Set(); // candKey of each ticked entry; emptied by every new search
let all = [];               // every match so far
let shown = [];             // the ones listed
let rows = new Map();       // candKey → its row, so a late result never rebuilds the one being clicked
let cfg = null, adapters = null, currency = '', running = null;

$('#cancel').onclick = () => window.close(); // before anything else: it must work while the search runs
applyI18n();

function fmtAmount(amount, cur) {
  if (amount == null || amount === '') return '';
  const n = Number(amount);
  if (!isFinite(n)) return String(amount);
  try { return new Intl.NumberFormat(chrome.i18n.getUILanguage(), { style: 'currency', currency: cur || 'EUR' }).format(n); }
  catch (e) { return n.toFixed(2) + ' ' + (cur || ''); }
}
const fmtDay = (d) => { try { return new Date(d + 'T00:00:00').toLocaleDateString(chrome.i18n.getUILanguage()); } catch (e) { return d; } };

function refreshRouteBtn() {
  const n = selected.size;
  $('#route').disabled = n === 0;
  $('#route').textContent = n === 0 ? t('query_route') : t('query_route_n', [String(n)]);
}

function rowOf(c) {
  const key = candKey(c);
  const row = document.createElement('label');
  row.className = 'cand';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.addEventListener('change', () => { if (cb.checked) selected.add(key); else selected.delete(key); refreshRouteBtn(); });
  const mid = document.createElement('div');
  const cp = document.createElement('div'); cp.className = 'cp'; cp.textContent = c.counterparty || c.sourceName || c.source || '—';
  const meta = document.createElement('div'); meta.className = 'meta muted';
  meta.textContent = [String(c.date || '').slice(0, 10), c.sourceName || c.source, c.number].filter(Boolean).join(' · ');
  if (c.noDocument) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = t('entry_tag_no_document'); cp.append(' ', tag); }
  mid.appendChild(cp);
  if (c.description && c.description !== c.counterparty) { const d = document.createElement('div'); d.className = 'desc'; d.textContent = c.description; mid.appendChild(d); }
  mid.appendChild(meta);
  const amt = document.createElement('div'); amt.className = 'amt'; amt.textContent = fmtAmount(c.amount, c.currency);
  row.append(cb, mid, amt);
  return row;
}

function renderList() {
  const list = $('#list');
  shown = visibleCandidates(all, CANDIDATE_CAP, selected);
  const keep = new Set(shown.map(candKey));
  for (const [k, row] of rows) if (!keep.has(k)) { row.remove(); rows.delete(k); }
  shown.forEach((c, i) => {
    const k = candKey(c);
    if (!rows.has(k)) rows.set(k, rowOf(c));
    if (list.children[i] !== rows.get(k)) list.insertBefore(rows.get(k), list.children[i] || null);
  });
  $('#count').textContent = all.length > shown.length ? t('query_found_cut', [String(shown.length), String(all.length)]) : t('query_found', [String(all.length)]);
  refreshRouteBtn();
}

const sourceLabel = () => $('#f-source').selectedOptions[0].textContent;
function readFilters() {
  const num = (id) => ($(id).value === '' ? undefined : Number($(id).value)), str = (id) => $(id).value.trim() || undefined;
  return { amount: num('#f-amount'), amountTolerance: num('#f-tol'), dateFrom: str('#f-from'), dateTo: str('#f-to'), text: str('#f-text'), source: $('#f-source').value || undefined };
}
function describe(q) {
  const out = [];
  if (q.amount != null) out.push(fmtAmount(q.amount, currency) + (q.amountTolerance ? ' ± ' + fmtAmount(q.amountTolerance, currency) : ''));
  if (q.dateFrom || q.dateTo) out.push((q.dateFrom ? fmtDay(q.dateFrom) : '…') + ' – ' + (q.dateTo ? fmtDay(q.dateTo) : '…'));
  if (q.text) out.push('«' + q.text + '»');
  return [...out, sourceLabel()].join(' · ');
}

async function search() {
  if (running) running.abort(); // the replaced search neither reports nor adds anything from here on
  const ctl = running = new AbortController();
  const q = readFilters();
  all = []; selected.clear(); rows.forEach((r) => r.remove()); rows = new Map();
  $('#status').textContent = ''; $('#status').className = 'muted';
  $('#empty').hidden = true; $('#failed').hidden = true; $('#failed').textContent = '';
  $('#spin').hidden = false; $('#progress').textContent = t('query_searching');
  renderList();
  const res = await searchArchive({
    units: searchUnits(cfg, adapters, q.source), query: q, readRange, signal: ctl.signal,
    onUpdate: (u) => {
      all = u.candidates; renderList();
      if (u.reading.length) $('#progress').textContent = t('query_progress', [String(u.done), String(u.total), u.reading[0]]);
    },
  });
  if (res.aborted) return;
  $('#spin').hidden = true; $('#progress').textContent = t('query_searched', [describe(q)]);
  if (res.failed.length) { $('#failed').hidden = false; $('#failed').textContent = t('query_failed', [res.failed.join(', ')]); }
  // "Nothing found" only when everything was read; otherwise the line above says what is missing.
  if (!all.length && !res.failed.length) { $('#empty').hidden = false; $('#empty').textContent = t('query_empty_for', [describe(q)]); }
}

function fillFilters(q) {
  const day = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? d.slice(0, 10) : '');
  if (typeof q.amount === 'number') $('#f-amount').value = String(Math.abs(q.amount)); // matched on its absolute value
  $('#f-tol').value = String(typeof q.amountTolerance === 'number' ? Math.abs(q.amountTolerance) : 0.02);
  currency = q.currency || ''; $('#f-cur').textContent = currency;
  $('#f-from').value = day(q.dateFrom); $('#f-to').value = day(q.dateTo); $('#f-text').value = q.text || '';
  const sel = $('#f-source'), add = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; sel.append(o); };
  const units = searchUnits(cfg, adapters), same = (n) => units.filter((u) => u.name === n).length > 1;
  for (const u of [...units].sort((a, b) => a.name.localeCompare(b.name))) add(u.id, same(u.name) ? `${u.name} (${u.id})` : u.name);
  if (q.source) { // asked for by datasource id or by adapter id (then it may be several, or none of the enabled ones)
    const hit = searchUnits(cfg, adapters, q.source);
    if (hit.length === 1) sel.value = hit[0].id;
    else { add(q.source, hit.length ? hit[0].adapter.name || q.source : q.source); sel.value = q.source; }
  }
}

async function route() {
  // Only what is ticked AND listed: never something the user is not looking at.
  const pick = shown.filter((c) => selected.has(candKey(c))).map((c) => ({ source: c.source, stream: c.stream, internalId: c.internalId, date: c.date }));
  if (!pick.length) return;
  if (running) { running.abort(); $('#spin').hidden = true; $('#progress').textContent = ''; }
  const lock = (on) => document.querySelectorAll('#filters input, #filters select, #search, #cancel, #list input').forEach((x) => { x.disabled = on; });
  lock(true); $('#route').disabled = true;
  $('#status').className = 'muted'; $('#status').textContent = t('query_routing');
  let r;
  try { r = await chrome.runtime.sendMessage({ type: 'habeas:query-route', req: reqId, pick }); }
  catch (e) { r = { ok: false }; }
  if (r && r.ok) {
    $('#status').textContent = t('query_done', [String(r.routed != null ? r.routed : pick.length)]);
    $('#cancel').disabled = false;
    setTimeout(() => window.close(), 1200);
  } else {
    lock(false); refreshRouteBtn();
    $('#status').className = 'warn'; $('#status').textContent = t(r && r.error === 'expired' ? 'query_expired' : 'query_error');
  }
}

async function init() {
  refreshRouteBtn();
  const expired = () => { $('#spin').hidden = true; $('#progress').textContent = ''; $('#status').textContent = t('query_expired'); };
  $('#progress').textContent = t('query_searching');
  let res = null;
  try { if (reqId) res = await chrome.runtime.sendMessage({ type: 'habeas:query-request', req: reqId }); } catch (e) {}
  if (!res || !res.ok) return expired();
  $('#intro').textContent = t('query_intro', [res.dest || '']);
  [cfg, adapters] = await Promise.all([getConfig(), getAdapters()]);
  fillFilters(res.query || {});
  $('#search').disabled = false;
  for (const id of ['#f-from', '#f-to']) $(id).addEventListener('input', () => $('#f-to').setCustomValidity($('#f-from').value && $('#f-to').value && $('#f-from').value > $('#f-to').value ? t('query_dates_order') : ''));
  $('#filters').addEventListener('submit', (e) => { e.preventDefault(); search(); });
  $('#route').onclick = route;
  await search();
}

init().catch((e) => { $('#spin').hidden = true; $('#progress').textContent = ''; $('#status').className = 'warn'; $('#status').textContent = t('query_search_error') + ' ' + ((e && e.message) || e); });
