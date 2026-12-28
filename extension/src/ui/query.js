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
import { deliveredSet } from '../lib/state.js';
import { sinkAcceptsSource } from '../sinks/format.js';
import { FOREIGN_TOLERANCE, isoCurrency } from '../lib/fxmatch.js';
import { searchUnits, tickedAtStart, unitsToSearch, sinksOfHost, searchArchive, visibleCandidates, candKey, CANDIDATE_CAP } from '../lib/storesearch.js';

const $ = (s) => document.querySelector(s);
const reqId = new URLSearchParams(location.search).get('req');
const selected = new Set(); // candKey of each ticked entry; emptied by every new search
let all = [];               // every match so far
let shown = [];             // the ones listed
let rows = new Map();       // candKey → its row, so a late result never rebuilds the one being clicked
let units = [];             // the sources offered in «Where»
let asked = {}, site = '', running = null, routing = false;
let searchedIn = '';        // the ticked sources of the last search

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
  const tag = (key) => { const s = document.createElement('span'); s.className = 'tag'; s.textContent = t(key); cp.append(' ', s); };
  if (c.noDocument) tag('entry_tag_no_document');
  if (c.match === 'norate') tag('query_tag_norate');
  if (c.match === 'nocurrency') tag('query_tag_nocurrency');
  mid.appendChild(cp);
  if (c.description && c.description !== c.counterparty) { const d = document.createElement('div'); d.className = 'desc'; d.textContent = c.description; mid.appendChild(d); }
  mid.appendChild(meta);
  const amt = document.createElement('div'); amt.className = 'amt'; amt.textContent = c.match === 'nocurrency' ? String(c.amount) : fmtAmount(c.amount, c.currency);
  if (c.match === 'converted') { const v = document.createElement('div'); v.className = 'conv'; v.textContent = t('query_about', [fmtAmount(c.converted, c.convertedCurrency)]); amt.append(v); }
  row.append(cb, mid, amt);
  if (asked.details && c.entry) { // exactly what will be sent, seen as soon as it is ticked
    const e = c.entry, s = document.createElement('div'); s.className = 'sent';
    s.textContent = t('query_sent', [[e.title, e.counterparty, e.amount == null ? '' : e.amount + (e.currency ? ' ' + e.currency : ''), e.date, e.number, e.type].filter(Boolean).join(' · ') || '—']);
    row.append(s);
  }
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

const optBoxes = () => [...document.querySelectorAll('#f-opts input')];
const ticked = () => new Set(optBoxes().filter((x) => x.checked).map((x) => x.value));
const tickedKey = () => JSON.stringify([...ticked()]);
const unitLabel = (u) => (u.part ? t('query_movements_of', [u.name]) : u.name);
const defaultLabel = () => (units.some((u) => u.imported) ? t('query_f_all_but_imported', [site]) : t('query_f_all'));
function sourceLabel() {
  const ids = ticked(), on = unitsToSearch(units, ids);
  if (!ids.size) return defaultLabel();
  return on.slice(0, 3).map(unitLabel).join(', ') + (on.length > 3 ? ' +' + (on.length - 3) : '');
}
function sourcesChanged() { $('#f-source-sum').textContent = sourceLabel(); $('#f-none').hidden = !ticked().size; }

function readFilters() {
  const num = (id) => ($(id).value === '' ? undefined : Number($(id).value)), str = (id) => $(id).value.trim() || undefined;
  return { amount: num('#f-amount'), amountTolerance: num('#f-tol'), foreignTolerance: ($('#f-ftol').value === '' ? 0 : Number($('#f-ftol').value)) / 100, currency: str('#f-cur'), entryCurrency: str('#f-ecur'), rates: asked.rates, details: asked.details, dateFrom: str('#f-from'), dateTo: str('#f-to'), text: str('#f-text') };
}
function describe(q) {
  const out = [];
  if (q.amount != null) out.push(fmtAmount(q.amount, q.currency) + (q.amountTolerance ? ' ± ' + fmtAmount(q.amountTolerance, q.currency) : ''));
  if (q.dateFrom || q.dateTo) out.push((q.dateFrom ? fmtDay(q.dateFrom) : '…') + ' – ' + (q.dateTo ? fmtDay(q.dateTo) : '…'));
  if (q.entryCurrency) out.push(t('query_only_currency', [q.entryCurrency]));
  if (q.text) out.push('«' + q.text + '»');
  return [...out, sourceLabel()].join(' · ');
}

async function search() {
  if (running) running.abort(); // the replaced search neither reports nor adds anything from here on
  const ctl = running = new AbortController();
  const q = readFilters(), where = unitsToSearch(units, ticked()), what = describe(q);
  searchedIn = tickedKey();
  $('#f-source').open = false;
  all = []; selected.clear(); rows.forEach((r) => r.remove()); rows = new Map();
  $('#status').textContent = ''; $('#status').className = 'muted';
  $('#empty').hidden = true; $('#failed').hidden = true; $('#failed').textContent = '';
  $('#spin').hidden = false; $('#progress').textContent = t('query_searching');
  renderList();
  const res = await searchArchive({
    units: where, query: q, readRange, signal: ctl.signal,
    onUpdate: (u) => {
      all = u.candidates; renderList();
      if (u.reading.length) $('#progress').textContent = t('query_progress', [String(u.done), String(u.total), u.reading[0]]);
    },
  });
  if (res.aborted) return;
  $('#spin').hidden = true; $('#progress').textContent = t('query_searched', [what]);
  if (res.failed.length) { $('#failed').hidden = false; $('#failed').textContent = t('query_failed', [res.failed.join(', ')]); }
  // "Nothing found" only when everything was read; otherwise the line above says what is missing.
  if (!all.length && !res.failed.length) { $('#empty').hidden = false; $('#empty').textContent = t('query_empty_for', [what]); }
}

function fillFilters(q) {
  const day = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? d.slice(0, 10) : '');
  if (typeof q.amount === 'number') $('#f-amount').value = String(Math.abs(q.amount)); // matched on its absolute value
  $('#f-tol').value = String(typeof q.amountTolerance === 'number' ? Math.abs(q.amountTolerance) : 0.02);
  $('#f-ftol').value = String(FOREIGN_TOLERANCE * 100);
  $('#f-from').value = day(q.dateFrom); $('#f-to').value = day(q.dateTo); $('#f-text').value = q.text || '';
  const add = (sel, value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; $(sel).append(o); };
  const own = isoCurrency(q.currency), rated = Object.values((q.rates && q.rates.days) || {}).flatMap((row) => Object.keys(row));
  add('#f-cur', '', '—'); add('#f-ecur', '', t('query_f_any'));
  for (const c of [...new Set([own, 'EUR', 'USD', 'GBP', ...rated.sort()])].filter(Boolean)) { add('#f-cur', c, c); add('#f-ecur', c, c); }
  $('#f-cur').value = own;
}

// «Where»: every source, what the site already receives last. Closing the list with other ones ticked searches again.
function fillSources(wanted) {
  const on = tickedAtStart(units, wanted), names = units.map(unitLabel);
  const order = [...units].sort((a, b) => !!a.imported - !!b.imported || unitLabel(a).localeCompare(unitLabel(b)));
  for (const u of order) {
    const row = document.createElement('label'), cb = document.createElement('input'), text = document.createElement('span');
    cb.type = 'checkbox'; cb.value = u.id; cb.checked = on.has(u.id); cb.addEventListener('change', sourcesChanged);
    text.textContent = unitLabel(u) + (names.filter((n) => n === unitLabel(u)).length > 1 ? ` (${u.source})` : '');
    row.append(cb, text);
    const why = u.imported ? t('query_f_imported', [site]) : u.unknown ? t('query_f_unknown') : '';
    if (why) { const s = document.createElement('span'); s.className = 'muted'; s.textContent = '— ' + why; row.append(s); }
    $('#f-opts').append(row);
  }
  const plain = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  $('#f-source-find').addEventListener('input', () => { const f = plain($('#f-source-find').value.trim()); for (const x of optBoxes()) x.parentElement.hidden = !plain(x.parentElement.textContent).includes(f); });
  $('#f-hint').textContent = t('query_f_hint', [defaultLabel()]);
  $('#f-none').onclick = () => { for (const x of optBoxes()) x.checked = false; sourcesChanged(); $('#f-source-find').focus(); };
  $('#f-source').addEventListener('toggle', () => { if (!$('#f-source').open && !routing && tickedKey() !== searchedIn) $('#filters').requestSubmit(); });
  document.addEventListener('click', (e) => { if (!$('#f-source').contains(e.target)) $('#f-source').open = false; });
  $('#f-source').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#f-source').open = false; $('#f-source-sum').focus(); } });
  sourcesChanged(); $('#search').disabled = false;
}

async function route() {
  // Only what is ticked AND listed: never something the user is not looking at.
  const pick = shown.filter((c) => selected.has(candKey(c))).map((c) => ({ source: c.source, stream: c.stream, internalId: c.internalId, date: c.date, entry: c.entry }));
  if (!pick.length) return;
  routing = true;
  if (running) { running.abort(); $('#spin').hidden = true; $('#progress').textContent = ''; }
  const lock = (on) => document.querySelectorAll('#filters input, #filters select, #filters button, #cancel, #list input').forEach((x) => { x.disabled = on; });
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
    routing = false; lock(false); refreshRouteBtn();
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
  asked = res.query || {}; site = res.dest || '';
  $('#intro').textContent = t(asked.details ? 'query_details_intro' : 'query_intro', [site]);
  if (asked.details) $('#note').textContent = t('query_details_note');
  fillFilters(asked);
  const [cfg, adapters] = await Promise.all([getConfig(), getAdapters()]);
  const wanted = asked.sources || (asked.source ? [asked.source] : []), delivered = {};
  for (const s of sinksOfHost(cfg, site)) for (const ds of cfg.datasources || []) if (Object.keys(await deliveredSet(ds.id, s.id).catch(() => ({}))).length) delivered[ds.id] = true;
  units = searchUnits(cfg, adapters, { host: site, delivered, accepts: sinkAcceptsSource, wanted, byEmail: (n) => t('source_by_email', [n]) });
  fillSources(wanted);
  for (const id of ['#f-from', '#f-to']) $(id).addEventListener('input', () => $('#f-to').setCustomValidity($('#f-from').value && $('#f-to').value && $('#f-from').value > $('#f-to').value ? t('query_dates_order') : ''));
  $('#filters').addEventListener('submit', (e) => { e.preventDefault(); search(); });
  $('#route').onclick = route;
  await search();
}

init().catch((e) => { $('#spin').hidden = true; $('#progress').textContent = ''; $('#status').className = 'warn'; $('#status').textContent = t('query_search_error') + ' ' + ((e && e.message) || e); });
