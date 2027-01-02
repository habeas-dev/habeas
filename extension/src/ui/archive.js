// Habeas — the ARCHIVE: a visual, friendly view of everything you've recovered. Additive to the popup
// (which stays the quick "sync + see new" surface). Reads the canonical store, groups documents into cards
// under a source→account tree, and opens any delivered file. Design decisions baked in:
//   A  a full-tab surface (this page), opened from the popup
//   B  grouping defaults to the source type — banks by month, the rest by category (switchable)
//   C  the root "Everything" is an INDEX of sources, not a merged timeline
//   D  a selection mode for batch actions
import { accNoticeHtml, accountNoticeText } from './accnotice.js';
import { isGroupVisible, applyPick, decidePending, accountOfRecord, accountName } from '../lib/accountlineage.js';
import { chrome } from '../lib/ext.js';
import { sinkLabel } from '../lib/sinklabel.js';
import { getConfig, saveConfig, noteRemoved } from '../lib/config.js';
import { getAdapters } from '../adapters/index.js';
import { listSources, getSource, getSourceCached, getStoreConfig } from '../lib/store.js';
import { instrumentLabel, displayName, displayAmount, SIDE_DIR, sideKey, isInvestmentRec } from '../lib/recdisplay.js';
import { useDriveStore, useFolderStore, useSinkStore, useHttpStore, folderStoreAvailable } from '../lib/storesetup.js';
import { mountSinkForm, connectSink, needsConnect, storeCapable } from './sinkform.js';
import { deliveredSet, getDocMeta, rememberDocMeta } from '../lib/state.js';
import { isRetrievable, retrieveDelivered } from '../lib/retrieve.js';
import { missingDocs, missingByYear, owedTo, yearOf } from '../lib/missingdocs.js';
import { isMailRecord, fetchFromMailbox, messageUrlAtClick } from '../lib/mailfetch.js';
import { isDerived } from '../lib/derived.js';
import { collectionNet } from '../lib/collection.js';
import { unionIndex } from '../lib/mailbox.js';
import { mailDeps } from '../lib/mailfetchdeps.js';
import { driveCache } from '../sinks/drive.js';
import { dropboxCache } from '../sinks/dropbox.js';
import { detailView, hasDetail } from '../lib/detailview.js';
import { itemNames, itemsTitle } from '../lib/orderitems.js';
import { sinkAcceptsSource, groupLabelOf } from '../sinks/format.js';
import { resolveOutput } from '../lib/outputs.js';
import { reconcileInstances, instancesOf } from '../lib/instances.js';
import { artifactKinds } from '../runtime/inventory.js';
import { listSourceInto } from '../runtime/lister.js';
import { manageAccounts } from './accountpicker.js';
import { pickGroup } from './grouppicker.js';
import { hasConsent } from '../lib/consent.js';
import { loadAuth } from '../lib/authstore.js';
import { ensureSiteFetch, siteBaseUrl, recoverSession } from '../lib/pagefetch.js';
import { challengeUrlOf } from '../lib/render.js';
import { pushDiag } from '../lib/diag.js';
import { openReportDialog } from './reportproblem.js';
import { recordsToCsv, csvFileName } from '../lib/csv.js';
import { recordsToQif, qifFileName } from '../lib/qif.js';
import { applyI18n, t } from '../lib/i18n.js';
import { esc } from '../lib/esc.js';
import { cardClickAction } from './cardclick.js';
import { docSinkStatus } from './docsinks.js';

const $ = (s) => document.querySelector(s);
let ADAPTERS = {}, CFG = {}, RETRIEVABLE = [];
let LANG = 'en', ESLANG = false;
let INDEX = [];       // [{ base, ds, adapter, name, count, lastDate, primaryCat }]
let CUR = null;       // current source base, or null = the index
const BACKEND_LABEL = { local: 'store_local', folder: 'store_folder', dropbox: 'store_dropbox',
  drive: 'store_drive', webdav: 'store_webdav', s3: 'store_s3', http: 'store_http' };
let STORE_LABEL = '';    // the archive's destination, by name — shown while it is being re-read
let REFRESHING = false;  // showing last-known documents while the store is re-read
let CURDOCS = [];     // [{ base, dsId, adapter, internalId, record, delivered[], formats[] }]
let PENDING_FMT = 0;  // delivered docs in the current view whose file formats haven't been scanned yet
let ACCOUNT = '';     // account (record.group) filter
let GROUPMODE = 'month';
let SELECTING = false;
let LP_SWALLOW = false;          // a long-press just fired → swallow the click it produces
let LAZY_OBS = null;             // IntersectionObserver rendering more document groups as they scroll into view
const PICKED = new Set();
let STORE_LOCAL = false;        // the canonical store is still the default per-browser backend (→ first-run wizard)
let ONBOARD_DISMISSED = false;  // the user chose to keep the local store
let GS_DISMISSED = false;       // the getting-started walkthrough was dismissed (or all steps completed)
let GS_FORCE = false;           // ?gs=1 (reopened from Settings) → show the checklist even when fully complete
let CURRENT_STOP = null;        // how to stop the in-progress action (local abort, or a background message)

// A long action (Refresh / Save / Send / Sync) started/ended — show the Stop button + the busy cursor.
function beginOp(stopFn) { CURRENT_STOP = stopFn; document.body.classList.add('saving'); const b = $('#astop'); if (b) { b.hidden = false; b.disabled = false; } }
function endOp() { CURRENT_STOP = null; document.body.classList.remove('saving'); const b = $('#astop'); if (b) b.hidden = true; }
// MV3 recycles the background service worker mid-operation, closing the message channel before the response
// arrives ("message channel closed before a response was received"). Our long ops are RESUMABLE — a fresh
// attempt aborts any lingering prior one (background startOp) and continues from the per-chunk ledger — so on
// that transient error we RE-SEND the message a few times before surfacing it. A real error propagates at once.
async function sendOp(msg, { retries = 4, delay = 900, onRetry } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try { return await chrome.runtime.sendMessage(msg); }
    catch (e) {
      lastErr = e; const m = (e && e.message) || String(e);
      if (!/message channel closed|message port closed|Receiving end does not exist/i.test(m)) throw e; // not a SW recycle → real failure
      if (attempt >= retries) break;
      if (onRetry) onRetry(attempt + 1, retries);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}
// Live per-document progress from the background (Save/Send): patch each card in place as it downloads — the real
// date/amount, then the "Saved" pill — instead of only at the end.
function applyDocProgress(p) {
  if (!p || !Array.isArray(p.docs)) return;
  const entry = INDEX.find((x) => x.base === CUR);
  if (!entry || !entry.ds || entry.ds.id !== p.ds) return; // only the source being viewed
  for (const d of p.docs) {
    const i = CURDOCS.findIndex((r) => String(r.internalId) === String(d.internalId) && (d.stream == null || r._stream === d.stream));
    if (i < 0) continue;
    const r = CURDOCS[i];
    if (d.record) r.record = { ...r.record, ...d.record };
    if (d.delivered) { const sink = (CFG.sinks || []).find((s) => s.id === d.delivered); if (sink && !r.delivered.some((s) => s.id === sink.id)) r.delivered.push(sink); }
    const card = document.querySelector('.dcard[data-i="' + i + '"]');
    if (card) card.outerHTML = cardHtml(r); // cardHtml re-derives data-i (= i) + the picked state
  }
}

// ---- category → colour family + icon + label (self-contained; keeps 30 category strings out of the locales) ----
const F_RETAIL = 'retail', F_SERVICE = 'service', F_FINANCE = 'finance', F_OTHER = 'other';
const CAT = {
  grocery:{f:F_RETAIL,i:'🛒',es:'Supermercado',en:'Groceries'}, fuel:{f:F_RETAIL,i:'⛽',es:'Combustible',en:'Fuel'},
  sports:{f:F_RETAIL,i:'🏅',es:'Deporte',en:'Sports'}, fashion:{f:F_RETAIL,i:'👕',es:'Moda',en:'Fashion'},
  electronics:{f:F_RETAIL,i:'💻',es:'Electrónica',en:'Electronics'}, home:{f:F_RETAIL,i:'🏠',es:'Hogar',en:'Home'},
  diy:{f:F_RETAIL,i:'🔧',es:'Bricolaje',en:'DIY'}, pharmacy:{f:F_RETAIL,i:'💊',es:'Farmacia',en:'Pharmacy'},
  restaurant:{f:F_RETAIL,i:'🍽️',es:'Restaurante',en:'Restaurant'}, marketplace:{f:F_RETAIL,i:'📦',es:'Marketplace',en:'Marketplace'},
  travel:{f:F_RETAIL,i:'✈️',es:'Viajes',en:'Travel'}, entertainment:{f:F_RETAIL,i:'🎬',es:'Ocio',en:'Entertainment'},
  retail:{f:F_RETAIL,i:'🛍️',es:'Compras',en:'Retail'},
  energy:{f:F_SERVICE,i:'⚡',es:'Luz',en:'Energy'}, water:{f:F_SERVICE,i:'💧',es:'Agua',en:'Water'},
  telecom:{f:F_SERVICE,i:'📱',es:'Telefonía',en:'Telecom'}, utility:{f:F_SERVICE,i:'🔌',es:'Suministros',en:'Utilities'},
  tolls:{f:F_SERVICE,i:'🛣️',es:'Peajes',en:'Tolls'}, transport:{f:F_SERVICE,i:'🚆',es:'Transporte',en:'Transport'},
  insurance:{f:F_SERVICE,i:'🛡️',es:'Seguros',en:'Insurance'}, subscription:{f:F_SERVICE,i:'🔁',es:'Suscripción',en:'Subscription'},
  domains:{f:F_SERVICE,i:'🌐',es:'Dominios',en:'Domains'}, education:{f:F_SERVICE,i:'🎓',es:'Educación',en:'Education'},
  healthcare:{f:F_SERVICE,i:'🩺',es:'Salud',en:'Healthcare'}, government:{f:F_SERVICE,i:'🏛️',es:'Administración',en:'Government'},
  card:{f:F_FINANCE,i:'💳',es:'Tarjeta',en:'Card'}, cash:{f:F_FINANCE,i:'💵',es:'Efectivo',en:'Cash'},
  banking:{f:F_FINANCE,i:'🏦',es:'Banco',en:'Banking'}, investment:{f:F_FINANCE,i:'📈',es:'Inversión',en:'Investment'},
  pension:{f:F_FINANCE,i:'👴',es:'Pensión',en:'Pension'}, crypto:{f:F_FINANCE,i:'🪙',es:'Cripto',en:'Crypto'},
  loan:{f:F_FINANCE,i:'🏷️',es:'Préstamo',en:'Loan'},
  other:{f:F_OTHER,i:'📄',es:'Otros',en:'Other'},
};
const catOf = (c) => CAT[c] || CAT.other;
const catLabel = (c) => { const x = catOf(c); return ESLANG ? x.es : x.en; };

// ---- small helpers ----
const nameOf = (v) => (v && typeof v === 'object') ? (v.name || v.nombre || v.descripcion || '') : (v == null ? '' : String(v));
// Record name/instrument/direction helpers live in lib/recdisplay.js (shared with the popup, unit-tested).
const storeOf = displayName; // instrument (investments) → store/issuer/counterparty/description chain
const moreItems = (name, n) => t('archive_items_more', [name, String(n)]);
function titleOf(r) { return storeOf(r) || itemsTitle(r, moreItems) || catLabel(r.category) || (r.type ? String(r.type) : '—'); }
// A localized word for an investment side/kind (buy/sell/dividend…); falls back to the raw side when unmapped
// (t() returns the key on a miss). Direction + amount come from recdisplay (SIDE_DIR / displayAmount).
function sideLabel(r) { const s = sideKey(r); if (!s) return ''; const k = 'trade_side_' + s; const lbl = t(k); return lbl === k ? s.replace(/_/g, ' ') : lbl; }
// Units affected (shares/participations) — for a trade's subtitle. Locale number, e.g. "12 acc." / "12 sh.".
function unitsLabel(r) { const u = r.units; if (u == null || u === '' || isNaN(Number(u))) return ''; return t('trade_units', [new Intl.NumberFormat(ESLANG ? 'es-ES' : 'en-US', { maximumFractionDigits: 6 }).format(Number(u))]); }
function fmtMoney(n, cur) { try { return new Intl.NumberFormat(ESLANG ? 'es-ES' : 'en-US', { style: 'currency', currency: cur || 'EUR' }).format(n); } catch (e) { return (typeof n === 'number' ? n.toFixed(2) : n) + ' ' + (cur || 'EUR'); } }
function money(r) {
  // displayAmount() also picks up an investment@2 settlement (netAmount/grossAmount) — the sum invested/divested.
  let n = displayAmount(r);
  if (n == null) return { txt: '', cls: '' };
  const dir = r.direction || SIDE_DIR[sideKey(r)] || ''; // a trade has no `direction` → derive it from its side
  let cls = '';
  if (dir === 'out') { cls = 'neg'; n = -Math.abs(n); }
  else if (dir === 'in') { cls = 'pos'; n = Math.abs(n); }
  else if (n < 0) { cls = 'neg'; }
  const txt = (cls === 'pos' ? '+' : '') + fmtMoney(n, r.currency);
  return { txt, cls };
}
function dateShort(iso) { const d = new Date(iso); if (isNaN(d.getTime())) return String(iso || '').slice(0, 10); return d.toLocaleDateString(ESLANG ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short' }); }
// Day + month + YEAR (short) — used on cards when the grouping doesn't already show the year (Category / Store).
function dateShortY(iso) { const d = new Date(iso); if (isNaN(d.getTime())) return String(iso || '').slice(0, 10); return d.toLocaleDateString(ESLANG ? 'es-ES' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' }); }
function dateLong(iso) { const d = new Date(iso); if (isNaN(d.getTime())) return String(iso || '').slice(0, 10); return d.toLocaleDateString(ESLANG ? 'es-ES' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' }); }
function monthLabel(key) { const d = new Date(key + '-01T00:00:00'); if (isNaN(d.getTime())) return key; return d.toLocaleDateString(ESLANG ? 'es-ES' : 'en-US', { month: 'long', year: 'numeric' }); }

// A source with per-account groups (a bank) — or transaction/investment schema — defaults to month grouping.
function isBankish(adapter) {
  if (!adapter) return false;
  const schema = String(adapter.schema || '');
  if (/^(transaction|investment)/.test(schema)) return true;
  if (adapter.api && adapter.api.groups) return true;
  for (const s of adapter.streams || []) { const eff = resolveOutput(adapter, s.id); if (eff.api && eff.api.groups) return true; }
  return false;
}
function primaryCatOf(adapter) { return (adapter && adapter.categories && adapter.categories[0]) || (adapter && adapter.category) || 'other'; }
// Display name for a source node. A brand source installed as SEVERAL country instances suffixes each with its
// TLD ("Amazon · ES" / "Amazon · COM"); a lone install stays just "Amazon".
function instanceName(adapter, ds) {
  if (!adapter) return null;
  const dom = ds && ds.brandDomain;
  const siblings = ds ? (CFG.datasources || []).filter((d) => d.adapter === ds.adapter).length : 0;
  const tld = dom ? String(dom).replace(/^[^.]*\./, '').toUpperCase() : '';
  return (adapter.name || adapter.id) + (dom && siblings > 1 ? ' · ' + tld : '');
}
// The datasource that owns a store base. The base IS the datasource id (instances keep their own store); fall
// back to matching by adapter id for a pre-instance store key.
const dsForBase = (base) => (CFG.datasources || []).find((d) => d.id === base) || (CFG.datasources || []).find((d) => d.adapter === base) || null;
// A card that merely vanished from the site (re-issued under a new number) is never hidden: lib/accountlineage.js.
const groupAllowed = (ds, group) => isGroupVisible(ds, group);
const accOf = accountOfRecord;
// The account as the user names it now (a contract renamed after its documents were stored shows its new name).
const dsOfBase = (base) => { const s = INDEX.find((x) => x.base === base); return s ? s.ds : null; };
const accShown = (r) => accountName(dsOfBase(r.base), accOf(r.record));
// The captured session for a source (merged across sibling hosts sharing its registrable domain).
const getAuth = (adapter) => loadAuth(adapter);
// The effective GROUPED adapter (a bank with accounts): the base if it declares api.groups, else the first
// grouped stream. null = not grouped. And EVERY grouped stream (Raisin keeps products across several streams).
function groupedAdapterOf(adapter) {
  if (!adapter) return null;
  if (adapter.api && adapter.api.groups) return adapter;
  for (const s of adapter.streams || []) { const eff = resolveOutput(adapter, s.id); if (eff.api && eff.api.groups) return eff; }
  return null;
}
function groupedAdaptersOf(adapter) {
  if (!adapter) return [];
  const out = [];
  if (adapter.api && adapter.api.groups) out.push(adapter);
  for (const s of adapter.streams || []) { const eff = resolveOutput(adapter, s.id); if (eff.api && eff.api.groups) out.push(eff); }
  return out;
}

// Deliverable file formats for a store-key's stream: [{ id, ext, name }] — empty = record-only (no per-item file).
function fileFormatsFor(adapter, streamId) {
  if (!adapter) return [];
  if (!adapter.streams || !adapter.streams.length) {
    return artifactKinds(adapter).filter((k) => k.kind === 'document').map((k) => ({ id: '', ext: k.ext, name: (k.ext || 'file').toUpperCase() }));
  }
  const s = adapter.streams.find((x) => x.id === streamId); if (!s) return [];
  const formats = (s.formats && s.formats.length) ? s.formats : [{ id: '', name: '' }];
  const out = [];
  for (const f of formats) {
    const eff = resolveOutput(adapter, s.id + (f.id ? '/' + f.id : ''));
    const doc = artifactKinds(eff).find((k) => k.kind === 'document');
    if (doc) out.push({ id: f.id, ext: doc.ext, name: f.name || (doc.ext || 'file').toUpperCase() });
  }
  return out;
}

// ---- data load ----
// Lightweight local cache of the index metadata (sources, counts, last date, accounts) so the Archive paints
// REAL data instantly on open instead of empty rows/throbbers while the (possibly cloud) store is read. Refreshed
// in the background on every hydrate; the store stays the source of truth.
const CACHE_KEY = 'habeas:archive-cache';
async function loadCache() { try { return (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY] || null; } catch (e) { return null; } }
async function saveCache() {
  const sources = {};
  for (const s of INDEX) sources[s.base] = { name: s.name, primaryCat: s.primaryCat, count: s.count, lastDate: s.lastDate, accounts: s.accounts || [] };
  try { await chrome.storage.local.set({ [CACHE_KEY]: { at: Date.now(), sources } }); } catch (e) {}
}
// Paint an index straight from the cache — before any store call — so opening the Archive is never blank.
function seedIndexFromCache(cache) {
  const cs = (cache && cache.sources) || {};
  INDEX = Object.keys(cs).map((base) => {
    const c = cs[base];
    const ds = dsForBase(base);
    const adapter = (ds && ADAPTERS[ds.adapter]) || ADAPTERS[base] || null;
    return { base, ds, adapter, name: instanceName(adapter, ds) || c.name || base, count: c.count, lastDate: c.lastDate, primaryCat: c.primaryCat || primaryCatOf(adapter), accounts: c.accounts || [], keys: [] };
  }).filter((s) => isRenderable(s.base) && (s.count > 0 || s.ds)).sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
}
// Build the index SHELL — source keys + adapter metadata, seeding count/lastDate/accounts from the cache so known
// sources show REAL numbers immediately (no throbber); genuinely-new sources start null and hydrate in. NO
// per-source item load here, so the page stays snappy even against a slow backend.
const hasDsFor = (base) => (CFG.datasources || []).some((d) => d.adapter === base || d.id === base);
const isRenderable = (base) => !!ADAPTERS[base] || hasDsFor(base); // a real, installed source (not an orphan key)
async function buildIndex() {
  const keys = await listSources();
  const cs = ((await loadCache()) || {}).sources || {};
  const storeBases = [...new Set(keys.map((k) => String(k).split(':')[0]))];
  // ORPHAN store keys — a base with stored data but NO installed adapter AND no configured datasource on THIS
  // device. They are HIDDEN from the index (via isRenderable below) but NEVER auto-deleted: on a shared/cloud
  // store a base can be unrenderable HERE (a community adapter not installed, or the cross-device config snapshot
  // not yet synced) yet fully valid on another device — auto-deleting it wiped the shared store for every device
  // (a reconnect on a second browser deleted every community source). Removing a genuinely-renamed/orphan source
  // is an explicit action in the store inspector (ui/store-browser.js), not an unattended index build.
  // Also list every ENABLED, installed datasource — even with no stored docs yet — so the Archive is a complete
  // source manager: a freshly-installed source shows up and can be Refreshed to pull its first documents (this is
  // what lets the Archive replace the popup's Sources list).
  const cfgBases = (CFG.datasources || []).filter((d) => d.enabled !== false && ADAPTERS[d.adapter]).map((d) => d.id);
  const bases = [...new Set([...storeBases, ...cfgBases])].filter(isRenderable);
  INDEX = bases.map((base) => {
    const ds = dsForBase(base);
    const adapter = (ds && ADAPTERS[ds.adapter]) || ADAPTERS[base] || null;
    const c = cs[base] || {};
    return { base, ds, adapter, name: instanceName(adapter, ds) || base, count: (c.count != null ? c.count : null), lastDate: (c.lastDate != null ? c.lastDate : null), primaryCat: primaryCatOf(adapter), accounts: c.accounts || [], keys: keys.filter((k) => String(k).split(':')[0] === base) };
  }).sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
}
// Load each source's live count + last date one at a time, yielding between them so the shell stays responsive,
// and patch that source's card/rail node in place (throbber → value). When all are known, drop empty sources
// and resort by recency. A sequence guard aborts a run superseded by a reinstall/refresh.
let hydrateSeq = 0;
async function hydrateIndex() {
  const seq = ++hydrateSeq;
  $('#astatus').textContent = t('archive_loading');
  const grid = document.querySelector('.idx-grid'); if (grid) grid.classList.add('hydrating');
  // A shard that fails to load is not an empty month. Counting what came back without saying the reading
  // was incomplete is how a month of someone's archive appears to vanish and then come back — the numbers
  // must never be presented as final when they are known to be short.
  let incomplete = false;
  for (const s of INDEX) {
    if (seq !== hydrateSeq) return; // a newer refresh started
    let count = 0, lastDate = ''; const accSet = new Set();
    for (const key of s.keys) {
      // Cache-FIRST: on a big store hosted on a cloud backend (Dropbox), a fresh getSource here is a download
      // per month shard, and this sweep runs over EVERY source on every Archive open — the read amplification
      // behind "a source timed out after 90s". A write (any sync) calls invalidate(), which DROPS this cache,
      // so a source that actually changed has no cache and is read fresh below; unchanged sources are served
      // from IndexedDB with no network. Opening a source (loadDocs) and Sync-all still read fresh.
      const src = (await getSourceCached(key).catch(() => null)) || (await getSource(key).catch(() => null));
      if (!src || !src.items) continue;
      if (src.__partial) incomplete = true;
      for (const e of Object.values(src.items)) { if (e.gone) continue; const g = accOf(e.record); if (!groupAllowed(s.ds, g)) continue; count++; const dt = (e.record && e.record.date) || ''; if (dt > lastDate) lastDate = dt; if (g) accSet.add(g); }
    }
    s.count = count; s.lastDate = lastDate; s.accounts = [...accSet].sort();
    patchMeta(s);
    await new Promise((r) => setTimeout(r, 0)); // yield → paint between sources
  }
  if (seq !== hydrateSeq) return;
  // Keep sources with documents AND every configured source (even at 0 docs — the user can Refresh it); drop
  // only orphan store keys that have no live docs and no datasource. Docs-first by recency, then empties by name.
  INDEX = INDEX.filter((s) => isRenderable(s.base) && (s.count > 0 || s.ds)).sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
  $('#astatus').textContent = incomplete ? t('archive_partial') : '';
  if (CUR === null) renderIndex(); else renderRail(); // reflect final order (index) / final counts (rail)
  if (!incomplete) await saveCache(); // never cache short numbers as if they were the truth
}
// Refresh ONLY the current source in place: recompute its stored docs + its own tree count/date and re-render,
// WITHOUT re-hydrating (re-counting) every other source. A single-source action (Refresh, Save, Send, Accounts)
// must never make the whole tree flash throbbers. Reserve buildIndex()+hydrateIndex() for Sync-all / reinstalls.
// `base` = the source the action was about: the user may be looking at another one by the time it ends, and then only
// its entry in the tree is brought up to date.
async function reloadCurrent(base = CUR) {
  if (!base) return;
  const keys = (await listSources()).filter((k) => String(k).split(':')[0] === base);
  if (CUR === base) await loadDocs(base);
  const s = INDEX.find((x) => x.base === base);
  if (s) {
    s.keys = keys;
    // Resolve the datasource by THIS entry's own base — never the live `CUR`, which a fast source-switch can flip
    // mid-await, leaving s.ds pointing at another source's datasource (the seed of a cross-source store race).
    s.ds = (CFG.datasources || []).find((d) => d.adapter === s.base) || (CFG.datasources || []).find((d) => d.id === s.base) || s.ds; // pick up a just-saved account allow-list
    let count = 0, lastDate = ''; const accSet = new Set();
    for (const key of keys) {
      const src = await getSource(key).catch(() => null); if (!src || !src.items) continue;
      for (const e of Object.values(src.items)) { if (e.gone) continue; const g = accOf(e.record); if (!groupAllowed(s.ds, g)) continue; count++; const dt = (e.record && e.record.date) || ''; if (dt > lastDate) lastDate = dt; if (g) accSet.add(g); }
    }
    s.count = count; s.lastDate = lastDate; s.accounts = [...accSet].sort();
    patchMeta(s);
    saveCache(); // keep the cache fresh after a single-source refresh
  }
  renderRail(); if (CUR === base) renderDocs();
}
function patchMeta(s) {
  const q = '[data-src="' + ((window.CSS && CSS.escape) ? CSS.escape(s.base) : s.base) + '"]';
  document.querySelectorAll('.srccard' + q + ' .sc-s').forEach((el) => { el.textContent = s.count == null ? '' : (t('n_documents', [String(s.count)]) + (s.lastDate ? ' · ' + dateLong(s.lastDate) : '')); });
  document.querySelectorAll('.node' + q + ' .cnt').forEach((el) => { el.textContent = s.count == null ? '' : String(s.count); });
}

// → true when the documents were put on screen's list; false when the user moved to another source meanwhile. CURDOCS only
// ever holds documents of CUR: they are what gets sent and filed, under CUR's name.
async function loadDocs(base, { cachedOnly = false } = {}) {
  const keys = (await listSources()).filter((k) => String(k).split(':')[0] === base);
  const entry = INDEX.find((x) => x.base === base) || {};
  const ds = entry.ds, adapter = entry.adapter;
  const dsId = (ds && ds.id) || base;
  const known = await getDocMeta(base).catch(() => ({}));
  const deliveredCache = {};
  const rows = [];
  let pendingFmt = 0; // delivered docs whose file formats haven't been scanned yet (exts unknown) → offer a scan
  for (const key of keys) {
    const src = await (cachedOnly ? getSourceCached(key) : getSource(key)).catch(() => null); if (!src || !src.items) continue;
    const stream = String(key).split(':')[1] || '';
    const formats = fileFormatsFor(adapter, stream);
    for (const [internalId, e] of Object.entries(src.items)) {
      if (e.gone) continue;
      const record = enrich(e.record || {}, known[internalId]);
      if (!groupAllowed(ds, accOf(record))) continue;
      const delivered = [];
      for (const sink of RETRIEVABLE) {
        const ck = dsId + '::' + sink.id;
        const set = deliveredCache[ck] || (deliveredCache[ck] = await deliveredSet(dsId, sink.id).catch(() => ({})));
        if (set[internalId]) delivered.push(sink);
      }
      // Per-doc formats. `known[id].exts` = the exts actually CONFIRMED (recorded at send time / by a format scan).
      // Scanned → badge only what the doc really has (solid). Unscanned → the stream's potential formats, but marked
      // uncertain ("PDF?") so a saved doc never claims a file it may not have; a scan resolves them to solid or gone.
      const km = known[internalId];
      const scanned = !!(km && Array.isArray(km.exts));
      const dfmts = scanned ? formats.filter((f) => km.exts.includes(f.ext)) : formats;
      if (delivered.length && formats.length && !scanned) pendingFmt++;
      rows.push({ base, dsId, adapter, internalId, record, delivered, formats: dfmts, _stream: stream, _scanned: scanned, _expects: formats.map((f) => f.ext), _noDoc: km && km.noDoc });
    }
  }
  rows.sort((a, b) => ((a.record.date || '') < (b.record.date || '') ? 1 : -1));
  if (CUR !== base) return false;
  CURDOCS = rows;
  PENDING_FMT = pendingFmt;
  return true;
}
async function showCurrent() { if (await loadDocs(CUR)) { renderRail(); renderDocs(); } }
function enrich(r, k) {
  if (!k) return r;
  const out = { ...r };
  if (k.date && !/^\d{4}-\d{2}-\d{2}/.test(out.date || '')) out.date = k.date;
  if (typeof k.total === 'number' && out.total == null) out.total = k.total;
  return out;
}

// ---- rendering: rail ----
const NO_ACCOUNT = '__habeas_no_account__'; // sentinel ACCOUNT = documents in a grouped source with no account
// Accounts of a source: from the currently-loaded docs when available, else the cached list (so the tree shows
// accounts instantly on open, before this source's documents finish loading).
function accountsOf(base) {
  // One bucket per account AS NAMED NOW: a renamed contract whose documents carry both its number and its name
  // is a single entry, not two.
  const ds = dsOfBase(base); const byName = new Map();
  for (const r of CURDOCS) { if (r.base !== base) continue; const a = accOf(r.record); if (a && !byName.has(accountName(ds, a))) byName.set(accountName(ds, a), a); }
  const fromDocs = [...byName.values()].sort((x, y) => accountName(ds, x).localeCompare(accountName(ds, y)));
  if (fromDocs.length) return fromDocs;
  const s = INDEX.find((x) => x.base === base);
  return (s && s.accounts && s.accounts.length) ? s.accounts.slice() : [];
}
function hasUngrouped(base) { return CURDOCS.some((r) => r.base === base && !accOf(r.record)); }
// Selectable buckets in the account tree = the real accounts + a "No account" bucket when there are docs with
// no associated account (so they're reachable, not hidden by the multi-account gate).
function bucketsOf(base) { const a = accountsOf(base); return hasUngrouped(base) ? [...a, NO_ACCOUNT] : a; }
const accLabel = (a, ds) => (a === NO_ACCOUNT ? t('archive_no_account') : accountName(ds, a));
function renderRail() {
  const rail = $('#rail');
  // No "Everything" root and no "All accounts" subnode: a source node IS its "all accounts" view (clicking it
  // clears the account filter). Mixing documents across sources isn't meaningful, so there's no aggregate node.
  let html = `<div class="rlabel">${esc(t('archive_sources'))}</div>`;
  for (const s of INDEX) {
    const on = CUR === s.base;
    html += node(s.base, catOf(s.primaryCat).i, s.name, s.count, on, catOf(s.primaryCat).f);
    if (on) {
      const buckets = bucketsOf(s.base);
      if (buckets.length > 1) {
        html += '<div class="subtree">';
        for (const a of buckets) html += `<button class="subnode${ACCOUNT === a ? ' on' : ''}${a === NO_ACCOUNT ? ' none' : ''}" data-acc="${esc(a)}"><span class="sd"></span>${esc(accLabel(a, s.ds))}</button>`;
        html += '</div>';
      }
    }
  }
  rail.innerHTML = html;
}
function node(id, icon, name, count, on, fam) {
  const cnt = count == null ? '<span class="thb" style="width:11px;height:11px;border-width:2px"></span>' : String(count);
  return `<button class="node${on ? ' on' : ''}" data-src="${esc(id)}">
    <span class="av tile ${fam}" style="width:27px;height:27px;font-size:15px">${icon}</span>
    <span class="nm">${esc(name)}</span><span class="cnt">${cnt}</span></button>`;
}

// Getting-started walkthrough: a first-run checklist at the top of the Archive home that lights up as the user
// completes each step (add a source → log in & collect → pick a destination → turn on auto). It reads REAL
// config/state so it self-updates as steps land, guides ONE step at a time (the CTA shows on the next
// actionable step), and disappears once every step is done or the user dismisses it (remembered in storage).
function gettingStartedCard() {
  if (GS_DISMISSED && !GS_FORCE) return '';
  const steps = [
    { done: (CFG.datasources || []).length > 0, title: t('gs_s1_title'), body: t('gs_s1_body'), cta: t('gs_s1_cta'), act: 'sources' },
    { done: INDEX.length > 0, title: t('gs_s2_title'), body: t('gs_s2_body'), cta: t('gs_s2_cta'), act: 'collect' },
    { done: (CFG.sinks || []).length > 0, title: t('gs_s3_title'), body: t('gs_s3_body'), cta: t('gs_s3_cta'), act: 'dest' },
    { done: (CFG.routes || []).some((r) => r.mode === 'auto'), title: t('gs_s4_title'), body: t('gs_s4_body'), cta: t('gs_s4_cta'), act: 'auto' },
  ];
  const doneN = steps.filter((s) => s.done).length;
  if (doneN === steps.length && !GS_FORCE) return ''; // fully set up → hide (unless reopened from Settings)
  const nextIdx = steps.findIndex((s) => !s.done);
  const rows = steps.map((s, i) => {
    const cls = s.done ? 'done' : (i === nextIdx ? 'next' : '');
    const badge = s.done ? '✓' : String(i + 1);
    const cta = (i === nextIdx) ? `<div class="gs-cta"><button class="wz-btn primary" data-gs="${s.act}">${esc(s.cta)}</button></div>` : '';
    return `<li class="gs-step ${cls}"><span class="gs-num">${badge}</span><div class="gs-body"><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p>${cta}</div></li>`;
  }).join('');
  return `<div class="gs" id="gs">
    <div class="gs-head"><span class="wz-ic">🚀</span><div><h2>${esc(t('gs_title'))}</h2><p>${esc(t('gs_sub'))}</p></div><span class="gs-prog">${esc(t('gs_progress', [String(doneN), String(steps.length)]))}</span></div>
    <ol class="gs-steps">${rows}</ol>
    <div class="gs-foot"><button class="wz-btn ghost" data-gs="dismiss">${esc(t('gs_dismiss'))}</button></div>
  </div>`;
}
async function onGettingStarted(act) {
  if (act === 'dismiss') { GS_DISMISSED = true; GS_FORCE = false; try { await chrome.storage.local.set({ 'habeas:gs-dismissed': true }); } catch (e) {} renderIndex(); return; }
  if (act === 'sources') { location.href = 'marketplace.html'; return; }        // browse + install a community source
  if (act === 'collect') { onSync(); return; }                                   // Sync all → collect from every source
  if (act === 'dest') { openSinkModal(); return; }                               // add any destination (shared sink form)
  if (act === 'auto') { chrome.runtime.openOptionsPage(); return; }              // auto routes are configured in Settings
}

// First-run assistant: shown at the top of the index while the canonical store is still the default per-browser
// backend. Explains the "archive" (canonical store), recommends a cloud folder for multi-device access, and sets
// it up in one click — reusing lib/storesetup.js (the tested moveStoreTo/driveSignIn/putHandle primitives).
const SINK_ICONS = { dropbox: '🗄️', drive: '☁️', webdav: '🌐', s3: '🪣', http: '🔗' };
function wizardCard() {
  if (!STORE_LOCAL || ONBOARD_DISMISSED) return '';
  const sinkOf = (type) => (CFG.sinks || []).find((s) => s.type === type);
  // Dropbox is the RECOMMENDED cloud store (Drive's drive.file scope only sees files it created — awkward). If a
  // Dropbox sink is already set up, one-click move to it; otherwise the primary button opens Settings to add one.
  const dbx = sinkOf('dropbox');
  const btns = [];
  btns.push(dbx
    ? `<button class="wz-btn primary" data-store="dropbox" data-sink="${esc(dbx.id)}">🗄️ ${esc(t('onboard_dropbox'))}</button>`
    : `<button class="wz-btn primary" data-add="dropbox">🗄️ ${esc(t('onboard_dropbox_setup'))}</button>`);
  // Any other already-configured sink backend can host the store too (reuse its credentials).
  for (const type of ['webdav', 's3']) { const s = sinkOf(type); if (s) btns.push(`<button class="wz-btn" data-store="${type}" data-sink="${esc(s.id)}">${SINK_ICONS[type]} ${esc(t('onboard_use_sink', [type.toUpperCase()]))}</button>`); }
  btns.push(`<button class="wz-btn" data-store="drive">☁️ ${esc(t('onboard_drive'))}</button>`);
  if (folderStoreAvailable()) btns.push(`<button class="wz-btn" data-store="folder">📁 ${esc(t('onboard_folder'))}</button>`);
  btns.push(`<button class="wz-btn" data-add="">➕ ${esc(t('onboard_add'))}</button>`);
  btns.push(`<button class="wz-btn ghost" data-store="dismiss">${esc(t('onboard_dismiss'))}</button>`);
  return `<div class="wizard" id="wizard">
    <div class="wz-head"><span class="wz-ic">🗄️</span><div><h2>${esc(t('onboard_title'))}</h2><p>${esc(t('onboard_body'))}</p></div></div>
    <p class="wz-cloud">☁️ ${esc(t('onboard_cloud'))}</p>
    <div class="wz-actions">${btns.join('')}</div>
    <div class="wz-status" id="wz-status"></div>
  </div>`;
}
async function onStoreSetup(kind, sinkId) {
  if (kind === 'dismiss') { ONBOARD_DISMISSED = true; try { await chrome.storage.local.set({ 'habeas:onboard-dismissed': true }); } catch (e) {} renderIndex(); return; }
  if (kind === 'advanced') { chrome.runtime.openOptionsPage(); return; }
  const wiz = $('#wizard'); if (wiz) wiz.classList.add('busy');
  const st = $('#wz-status'); if (st) st.textContent = t('onboard_moving');
  try {
    const n = kind === 'drive' ? await useDriveStore()
      : kind === 'folder' ? await useFolderStore()
      : await useSinkStore(kind, sinkId); // dropbox / webdav / s3 → reuse the configured sink's credentials
    STORE_LOCAL = false;
    if (st) st.textContent = t('onboard_moved', [String(n || 0)]);
    await buildIndex(); renderRail(); renderIndex(); hydrateIndex(); // store moved → re-read from the new backend
  } catch (e) {
    if (st) st.textContent = t('onboard_err', [(e && e.message) || String(e)]);
    if (wiz) wiz.classList.remove('busy');
  }
}
// Create ANY destination (sink) from the assistant, reusing the shared sink form (ui/sinkform.js — the same one
// Settings uses). On save: OAuth-connect if needed, and if the destination can host the archive, move it there.
function openSinkModal(preType) {
  const ov = document.createElement('div'); ov.className = 'wz-modal';
  const box = document.createElement('div'); box.className = 'card wz-modalbox';
  const h = document.createElement('h3'); h.textContent = t('onboard_add_title');
  const p = document.createElement('p'); p.className = 'muted'; p.style.margin = '4px 0 12px'; p.textContent = t('onboard_add_sub');
  const formRoot = document.createElement('div');
  const status = document.createElement('div'); status.className = 'wz-status';
  const foot = document.createElement('div'); foot.className = 'row'; foot.style.cssText = 'justify-content:flex-end;margin-top:12px;gap:8px';
  const cancel = document.createElement('button'); cancel.textContent = t('cancel');
  const close = () => ov.remove();
  cancel.onclick = close;
  foot.append(cancel);
  box.append(h, p, formRoot, status, foot);
  ov.append(box); document.body.append(ov);
  ov.onclick = (e) => { if (e.target === ov) close(); };
  mountSinkForm(formRoot, {
    type: preType,
    onSaved: async (sink) => {
      try {
        if (needsConnect(sink.type)) { status.textContent = t('onboard_connecting'); await connectSink(sink); }
        if (storeCapable(sink.type)) {
          status.textContent = t('onboard_moving');
          const n = sink.type === 'drive' ? await useDriveStore()
            : sink.type === 'http' ? await useHttpStore(sink.url)
            : await useSinkStore(sink.type, sink.id);
          STORE_LOCAL = false; close();
          await buildIndex(); renderRail(); renderIndex(); hydrateIndex(); // store moved → re-read
        } else {
          CFG = await getConfig(); // a delivery-only destination (download / local folder) — added, can't host the archive
          status.textContent = t('onboard_sink_added');
          if (CUR === null) renderIndex(); // refresh the index behind the modal (e.g. the getting-started checklist)
        }
      } catch (e) { status.textContent = t('onboard_err', [(e && e.message) || String(e)]); }
    },
  });
}

// ---- rendering: index (Everything) ----
function renderIndex() {
  CUR = null; ACCOUNT = ''; SELECTING = false; PICKED.clear();
  $('#main').classList.remove('selecting');
  const m = $('#main');
  if (!INDEX.length) { m.innerHTML = gettingStartedCard() + wizardCard() + emptyState(t('archive_empty_title'), t('archive_empty_sub')); return; }
  let html = gettingStartedCard() + wizardCard() + `<div class="idx-head"><h1>${esc(t('archive_index_title'))}</h1><p>${esc(t('archive_index_sub'))}</p></div>`;
  html += '<div class="idx-grid">';
  for (const s of INDEX) {
    const c = catOf(s.primaryCat);
    const sub = s.count == null ? '<span class="thb"></span>' : esc(t('n_documents', [String(s.count)]) + (s.lastDate ? ' · ' + dateLong(s.lastDate) : ''));
    html += `<button class="srccard" data-src="${esc(s.base)}">
      <span class="tile ${c.f}">${c.i}</span>
      <span class="sc-m"><span class="sc-t">${esc(s.name)}</span><span class="sc-s">${sub}</span></span></button>`;
  }
  html += '</div>';
  m.innerHTML = html;
}
function emptyState(title, sub) { return `<div class="empty"><div class="big">🗂️</div><div style="font-family:var(--font-head);font-weight:600;font-size:17px;color:var(--ink)">${esc(title)}</div><p style="margin-top:6px">${esc(sub)}</p></div>`; }
function loadingPane() { return `<div class="loadpane"><span class="thb big"></span><span>${esc(t('archive_loading'))}</span></div>`; }

// ---- rendering: one source's documents ----
function visibleDocs() {
  const q = ($('#q').value || '').trim().toLowerCase();
  return CURDOCS.filter((r) => {
    if (ACCOUNT === NO_ACCOUNT) { if (accOf(r.record)) return false; } // the "No account" bucket
    else if (ACCOUNT && accOf(r.record) !== ACCOUNT && accShown(r) !== accountName(dsOfBase(r.base), ACCOUNT)) return false;
    if (!q) return true;
    return [titleOf(r.record), itemNames(r.record), r.record.date, r.record.type, catLabel(r.record.category), accOf(r.record), accShown(r)].join(' ').toLowerCase().includes(q);
  });
}
function groupDocs(docs) {
  const map = new Map();
  const keyOf = (r) => {
    if (GROUPMODE === 'category') return { k: r.record.category || 'other', label: catLabel(r.record.category) };
    if (GROUPMODE === 'store') { const s = storeOf(r.record) || '—'; return { k: s, label: s }; }
    const mk = String(r.record.date || '').slice(0, 7) || '0000-00'; return { k: mk, label: monthLabel(mk) };
  };
  for (const r of docs) { const { k, label } = keyOf(r); if (!map.has(k)) map.set(k, { k, label, items: [] }); map.get(k).items.push(r); }
  const groups = [...map.values()];
  groups.sort((a, b) => (GROUPMODE === 'month') ? b.k.localeCompare(a.k) : b.items.length - a.items.length);
  return groups;
}
// Render the header + controls immediately, then APPEND the month/category groups in batches (yielding between
// them) so a source with thousands of documents paints progressively instead of freezing the tab. A sequence
// guard drops a run superseded by a newer one (group-by switch, account change, a keystroke in search).
let docsSeq = 0;
async function renderDocs() {
  const seq = ++docsSeq;
  const m = $('#main');
  const entry = INDEX.find((x) => x.base === CUR) || {};
  // Multi-account source: don't mix accounts — wait for the user to pick one in the tree before showing rows.
  // The gate lives INSIDE the doc area so the source-level controls (Refresh, Accounts) stay available.
  const buckets = bucketsOf(CUR);
  const gate = buckets.length > 1 && !ACCOUNT;
  const docs = gate ? [] : visibleDocs();
  const delivered = CURDOCS.filter((r) => r.delivered.length).length;
  let head = `<div class="crumbs"><span class="tile ${catOf(entry.primaryCat).f}" style="width:26px;height:26px;font-size:14px;border-radius:7px">${catOf(entry.primaryCat).i}</span> <b>${esc(entry.name || CUR)}</b>${ACCOUNT ? ' <span>›</span> ' + esc(accLabel(ACCOUNT)) : ''}</div>`;
  head += `<div class="summ"><span class="chip">📄 <b>${gate ? CURDOCS.length : docs.length}</b> ${esc(t('archive_docs_word'))}</span>`;
  if (delivered) head += `<span class="chip">${esc(t('archive_saved_n', [String(delivered)]))}</span>`;
  // While the store is being re-read, say so ON the count — otherwise last-known documents look final.
  if (REFRESHING) head += `<span class="chip" aria-live="polite"><span class="thb"></span> ${esc(t('archive_refreshing', [STORE_LABEL || t('store_local')]))}</span>`;
  head += `<span class="chip legend" title="${esc(t('archive_legend'))}" tabindex="0" aria-label="${esc(t('archive_legend'))}">ℹ</span>`;
  head += '</div>';
  head += accNoticeHtml(entry.ds, entry.name || CUR, t, esc); // a new account the selection leaves out: ask, don't skip
  const gb = (mode, label) => `<button data-gb="${mode}" class="${GROUPMODE === mode ? 'on' : ''}">${esc(label)}</button>`;
  const sinks = compatibleSinks(entry.adapter);
  const saveGrp = sinks.length ? `<span class="savegrp"><span class="sl">${esc(t('archive_save_to'))}</span>${sinks.map((s) => `<button class="savebtn" data-save="${esc(s.id)}" title="${esc(t('archive_save_hint', [sinkLabel(s)]))}">${sinkIcon(s)} ${esc(sinkLabel(s))}</button>`).join('')}<span class="refwrap"><button id="save-more" class="savebtn caret" aria-haspopup="menu" aria-label="${esc(t('archive_redownload'))}" title="${esc(t('archive_redownload'))}">▾</button><div id="savemenu" class="refmenu" hidden role="menu"><div class="menuhead">${esc(t('archive_redownload'))}</div>${sinks.map((s) => `<button data-redl="${esc(s.id)}"><span class="ic">${sinkIcon(s)}</span> ${esc(t('archive_redownload_to', [sinkLabel(s)]))}</button>`).join('')}</div></span></span>` : '';
  // "Refresh" = the old "List documents": incremental list into the store (delta only). Its caret opens the
  // two alternative modes — a full-history re-scan and a no-network reload from the store.
  const refreshBtn = (entry.ds ? `<span class="refwrap">
      <button id="refresh" class="refbtn" title="${esc(t('archive_refresh_hint', [entry.name || CUR]))}"><span class="ic">↻</span> ${esc(t('archive_refresh'))}</button>
      <button id="refresh-more" class="refbtn caret" aria-haspopup="menu" aria-label="${esc(t('archive_refresh_more'))}" title="${esc(t('archive_refresh_more'))}">▾</button>
      <div id="refmenu" class="refmenu" hidden role="menu">
        <button data-refmode="full" title="${esc(t('archive_refresh_full_hint'))}"><span class="ic">↻</span> ${esc(t('archive_refresh_full'))}</button>
        <button data-refmode="store" title="${esc(t('archive_load_store_hint'))}"><span class="ic">📦</span> ${esc(t('archive_load_store'))}</button>
        <button data-refmode="reconcile" title="${esc(t('archive_reconcile_hint'))}"><span class="ic">🗓️</span> ${esc(t('archive_reconcile'))}</button>
        <button data-refmode="scanformats" title="${esc(t('archive_scan_hint'))}"><span class="ic">🔎</span> ${esc(t('archive_scan'))}</button>
      </div></span>` : '');
  // Accounts (allow-list) manager — grouped sources only. Lets the user choose which accounts to track from
  // the Archive, so the popup's account picker isn't needed.
  const acctBtn = (entry.ds && groupedAdapterOf(entry.adapter)) ? `<button id="accts" class="refbtn" title="${esc(t('archive_accounts_hint'))}"><span class="ic">👤</span> ${esc(t('archive_accounts'))}</button>` : '';
  // Country instances — brand (multi-TLD) sources only: manage the per-country instances (each its own store +
  // schedule). The button shows THIS instance's country; the picker manages the whole set.
  const isBrand = !!(entry.adapter && Array.isArray(entry.adapter.domains) && entry.adapter.domains.length);
  const cLabel = (entry.ds && entry.ds.brandDomain) ? entry.ds.brandDomain.replace(/^[^.]*\./, '').toUpperCase() : t('archive_country');
  const countryBtn = (entry.ds && isBrand) ? `<button id="country" class="refbtn" title="${esc(t('archive_country_hint'))}"><span class="ic">🌍</span> ${esc(cLabel)}</button>` : '';
  // Report a problem — for anyone USING the source, not just whoever contributed it. The Contributions
  // screen only offers this inside a handoff thread, which a plain user never has.
  const reportBtn = entry.ds ? `<button id="report" class="refbtn" title="${esc(t('archive_report_hint'))}"><span class="ic">⚑</span> ${esc(t('archive_report'))}</button>` : '';
  // Export what is ON SCREEN — the account and the search box already narrowed it, so exporting anything
  // else would be surprising. CSV is the common case and is the button itself; QIF (desktop finance apps)
  // sits under the caret. This existed only in the store inspector, three clicks away behind a button
  // called "Browse archive", which is not where anyone looks for "give me my data as a spreadsheet".
  const exportBtn = `<span class="refwrap">
      <button id="export" class="refbtn" title="${esc(t('archive_export_hint'))}"><span class="ic">⬇</span> ${esc(t('archive_export'))}</button>
      <button id="export-more" class="refbtn caret" aria-haspopup="menu" aria-label="${esc(t('archive_export_more'))}" title="${esc(t('archive_export_more'))}">▾</button>
      <div id="expmenu" class="refmenu" hidden role="menu">
        <button data-exp="csv"><span class="ic">📊</span> ${esc(t('archive_export_csv'))}</button>
        <button data-exp="qif"><span class="ic">🏦</span> ${esc(t('archive_export_qif'))}</button>
      </div></span>`;
  // Entries whose data is saved but whose document is not. Also offered while some are unchecked: pressing it checks them.
  const miss = entry.ds ? missingDocs(docs) : [];
  const missBtn = entry.ds && (miss.length || docs.some((r) => !r._scanned && owedTo(r))) ? `<span class="refwrap"><button id="missing" class="refbtn" aria-haspopup="menu" title="${esc(t('archive_missing_hint'))}"><span class="ic">📄</span> ${esc(t('archive_missing'))}</button><div id="missmenu" class="refmenu" hidden role="menu">${missingByYear(miss).map(({ year, n }) => `<button data-miss="${esc(year)}">${esc(year ? t('archive_missing_year', [year, String(n)]) : t('archive_missing_undated', [String(n)]))}</button>`).join('')}${new Set(miss.map(yearOf)).size > 1 ? `<button data-miss="*">${esc(t('archive_missing_all', [String(miss.length)]))}</button>` : ''}</div></span>` : '';
  head += `<div class="docbar"><div class="groupby">${gb('month', t('group_month'))}${gb('category', t('group_category'))}${gb('store', t('group_store'))}</div>
    <div class="docbar-r">${countryBtn}${acctBtn}${refreshBtn}${exportBtn}${reportBtn}${missBtn}${saveGrp}<button id="seltoggle" class="selbtn${SELECTING ? ' on' : ''}">${esc(SELECTING ? t('archive_sel_done') : t('archive_select'))}</button></div></div>`;
  // Pending maintenance: some delivered docs haven't had their file formats scanned → a format they lack (e.g. a
  // missing invoice PDF) may still offer a button. Offer to scan (the destination probe isn't auto-run).
  if (PENDING_FMT) head += `<div class="fmtnotice" style="margin:8px 0;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2);font-size:13px;color:var(--muted);display:flex;align-items:center;gap:10px;flex-wrap:wrap">🔎 ${esc(t('archive_scan_pending', [String(PENDING_FMT)]))} <button id="scan-pending" class="refbtn">${esc(t('archive_scan'))}</button></div>`;
  // Selection bar: send the picked documents to any compatible destination (with a caret for "Re-download from
  // site" per destination), or clear. (Opening a saved file is a per-document action in its drawer, not a bulk
  // tab-spam here.)
  const sendBtns = sinks.map((s) => `<button class="go" data-sendsel="${esc(s.id)}">${sinkIcon(s)} ${esc(t('archive_send_to', [sinkLabel(s)]))}</button>`).join('');
  const sendMore = sinks.length ? `<span class="refwrap"><button id="sel-more" class="go caret2" aria-haspopup="menu" aria-label="${esc(t('archive_redownload'))}" title="${esc(t('archive_redownload'))}">▾</button><div id="selmenu" class="refmenu up" hidden role="menu"><div class="menuhead">${esc(t('archive_redownload'))}</div>${sinks.map((s) => `<button data-sendredl="${esc(s.id)}"><span class="ic">${sinkIcon(s)}</span> ${esc(t('archive_redownload_to', [sinkLabel(s)]))}</button>`).join('')}</div></span>` : '';
  const selbar = `<div class="selbar"><b id="selcount">0</b> <span>${esc(t('archive_selected_suffix'))}</span>
    <button class="pick" id="selall">${esc(t('archive_select_all'))}</button>
    <button class="pick" id="selnone">${esc(t('archive_select_none'))}</button>
    ${sendBtns}${sendMore}
    <button class="clr" id="selclear">${esc(t('archive_clear'))}</button></div>`;
  if (LAZY_OBS) { LAZY_OBS.disconnect(); LAZY_OBS = null; } // drop any prior source's lazy renderer
  m.innerHTML = head + '<div id="arch-groups"></div>' + selbar;
  m.classList.toggle('selecting', SELECTING);
  const container = document.getElementById('arch-groups');
  if (gate) { container.innerHTML = `<div class="empty"><div class="big">👈</div><div style="font-family:var(--font-head);font-weight:600;font-size:17px;color:var(--ink)">${esc(t('archive_pick_account'))}</div><p style="margin-top:6px">${esc(t('archive_pick_account_sub', [String(buckets.length)]))}</p></div>`; return; }
  if (!docs.length) { container.innerHTML = emptyState(t('no_documents'), t('archive_empty_source')); return; }
  const groups = groupDocs(docs);
  // Progressive render: paint the first few groups (newest first), then append more as a sentinel scrolls near —
  // a source with years of history no longer freezes the tab building thousands of cards up front.
  container.innerHTML = '<div id="arch-sentinel" style="height:1px"></div>';
  const sentinel = document.getElementById('arch-sentinel');
  let rendered = 0;
  const BATCH = 8;
  const renderMore = () => {
    if (seq !== docsSeq) { if (LAZY_OBS) { LAZY_OBS.disconnect(); LAZY_OBS = null; } return; } // superseded
    const end = Math.min(rendered + BATCH, groups.length);
    let html = ''; for (let gi = rendered; gi < end; gi++) html += groupHtml(groups[gi], entry);
    sentinel.insertAdjacentHTML('beforebegin', html);
    rendered = end;
    if (rendered >= groups.length && LAZY_OBS) { LAZY_OBS.disconnect(); LAZY_OBS = null; sentinel.remove(); }
  };
  renderMore(); // first batch — visible immediately
  if (rendered < groups.length) {
    LAZY_OBS = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) renderMore(); }, { rootMargin: '800px' });
    LAZY_OBS.observe(sentinel);
  }
  updateSelCount();
}
function groupHtml(g, entry) {
  const net = g.items.reduce((a, r) => { const v = (typeof r.record.total === 'number' ? r.record.total : r.record.amount); if (typeof v !== 'number') return a; const dir = r.record.direction; return a + (dir === 'out' ? -Math.abs(v) : dir === 'in' ? Math.abs(v) : v); }, 0);
  const showNet = GROUPMODE === 'month' && isBankish(entry.adapter);
  // A group checkbox in the header (shown only in selection mode) selects/deselects the whole group at once.
  const picked = g.items.filter((r) => PICKED.has(r.internalId)).length;
  const gstate = picked === 0 ? '' : picked === g.items.length ? ' on' : ' some';
  const gchk = `<span class="gchk${gstate}" data-gchk role="checkbox" aria-checked="${picked === 0 ? 'false' : picked === g.items.length ? 'true' : 'mixed'}" tabindex="0" title="${esc(t('archive_select_group'))}"></span>`;
  return `<div class="mgroup"><div class="mhead">${gchk}<h4>${esc(g.label)}</h4><span class="line"></span><span class="mtot">${showNet ? esc(fmtMoney(net, currencyOf(g.items))) : t('n_documents', [String(g.items.length)])}</span></div><div class="cards">${g.items.map(cardHtml).join('')}</div></div>`;
}
// Recompute a group header's checkbox from its cards' current picked state (on / some / none).
function refreshGroupChk(grp) {
  if (!grp) return;
  const chk = grp.querySelector('[data-gchk]'); if (!chk) return;
  const rows = [...grp.querySelectorAll('.dcard')].map((c) => CURDOCS[+c.dataset.i]).filter(Boolean);
  const n = rows.filter((r) => PICKED.has(r.internalId)).length;
  chk.classList.toggle('on', n > 0 && n === rows.length);
  chk.classList.toggle('some', n > 0 && n < rows.length);
  chk.setAttribute('aria-checked', n === 0 ? 'false' : n === rows.length ? 'true' : 'mixed');
}
const refreshAllGroupChk = () => document.querySelectorAll('.mgroup').forEach(refreshGroupChk);
function currencyOf(items) { const r = items.find((x) => x.record.currency); return (r && r.record.currency) || 'EUR'; }
function cardHtml(r) {
  const i = CURDOCS.indexOf(r);
  const c = catOf(r.record.category);
  const mv = money(r.record);
  // Solid badge = the doc really has this file (scanned); "PDF?" (faint) = a potential format not yet confirmed.
  const fmts = r.formats.length ? r.formats.map((f) => `<span class="fmt${r._scanned ? '' : ' pend'}"${r._scanned ? '' : ` title="${esc(t('fmt_unconfirmed'))}"`}>${esc((f.ext || '').toUpperCase())}${r._scanned ? '' : '?'}</span>`).join('') : '';
  const st = r.delivered.length
    ? `<span class="status sent" title="${esc(t('archive_status_saved_hint', [r.delivered.map(sinkLabel).join(', ')]))}"><span class="d"></span>${esc(t('archive_status_saved'))}</span>`
    : `<span class="status new" title="${esc(t('archive_status_local_hint'))}"><span class="d"></span>${esc(t('archive_status_local'))}</span>`;
  // Month grouping already shows the year in the group header; Category/Store don't → put the year on the card.
  const dstr = GROUPMODE === 'month' ? dateShort(r.record.date) : dateShortY(r.record.date);
  const country = r.record.country ? esc(String(r.record.country).replace(/^[^.]*\./, '').toUpperCase()) : ''; // brand multi-country → show the TLD (ES/COM)
  // For an investment record (recordType trade/cash) surface the operation (buy/sell/dividend…) and, for a trade,
  // the number of shares — right on the card. Gated to investment records so a receipt's `type` never leaks here.
  const isInv = isInvestmentRec(r.record);
  const sub = [dstr, country, isInv ? esc(sideLabel(r.record)) : '', isInv ? esc(unitsLabel(r.record)) : '',
    accOf(r.record) && ACCOUNT === '' ? esc(accShown(r)) : ''].filter(Boolean).join(' · ');
  return `<button class="dcard${PICKED.has(r.internalId) ? ' picked' : ''}" data-i="${i}">
    <span class="chk" role="checkbox" aria-checked="${PICKED.has(r.internalId) ? 'true' : 'false'}" aria-label="${esc(t('archive_select_doc'))}">✓</span>
    <span class="tile ${c.f}">${c.i}</span>
    <span class="dmeta"><span class="dtitle">${esc(titleOf(r.record))}</span>
      <span class="dsub">${esc(sub)} ${fmts}</span></span>
    <span class="damt"><span class="v ${mv.cls} tnum">${esc(mv.txt)}</span>${st}</span></button>`;
}

// ---- drawer ----
function openDrawer(r) {
  if (!r) return;
  const c = catOf(r.record.category);
  $('#dw-tile').className = 'tile ' + c.f; $('#dw-tile').textContent = c.i;
  $('#dw-title').textContent = titleOf(r.record);
  $('#dw-sub').textContent = [dateLong(r.record.date), accShown(r)].filter(Boolean).join(' · ');
  const mv = money(r.record);
  const isInv = isInvestmentRec(r.record);
  const rows = [];
  if (mv.txt) rows.push([t('archive_field_amount'), mv.txt, mv.cls]);
  // Investment@2 detail: operation, shares, unit price, gross (pre-fee) and ISIN — the "what was traded" story.
  if (isInv) {
    const sl = sideLabel(r.record); if (sl) rows.push([t('archive_field_operation'), sl]);
    const ul = unitsLabel(r.record); if (ul) rows.push([t('archive_field_units'), ul]);
    if (typeof r.record.price === 'number') rows.push([t('archive_field_price'), fmtMoney(r.record.price, r.record.currency)]);
    if (typeof r.record.grossAmount === 'number' && r.record.grossAmount !== r.record.netAmount) rows.push([t('archive_field_gross'), fmtMoney(r.record.grossAmount, r.record.currency)]);
    const isin = r.record.instrument && r.record.instrument.isin; if (isin) rows.push(['ISIN', String(isin)]);
  }
  if (r.record.category) rows.push([t('archive_field_category'), catLabel(r.record.category)]);
  if (accOf(r.record)) rows.push([t('archive_field_account'), accShown(r)]);
  const cp = nameOf(r.record.counterparty) || nameOf(r.record.description); if (cp) rows.push([t('archive_field_concept'), cp]);
  if (r.record.type && !isInv) rows.push([t('archive_field_type'), String(r.record.type)]);
  // WHERE this lives. The card only carried it in a tooltip, and the drawer showed it implicitly, as one
  // "open from X" button per destination — which says nothing at all for a record-only movement, the case
  // where the question is hardest to answer: a bank line has no file to open, so nothing on screen told
  // you which destinations hold it. Listed for one destination as well as several: "where is this?" is a
  // reasonable question with a single answer too.
  if (r.delivered.length) rows.push([t('archive_field_destinations'), r.delivered.map(sinkLabel).join(' · ')]);
  if (r.formats.length) rows.push([t('archive_field_files'), r.formats.map((f) => (f.ext || '').toUpperCase() + (r._scanned ? '' : '?')).join(' · ')]);
  let body = `<dl class="kvx">${rows.map(([k, v, cls]) => `<dt>${esc(k)}</dt><dd${cls ? ` style="color:var(--${cls === 'neg' ? 'neg' : 'pos'})"` : ''}>${esc(String(v))}</dd>`).join('')}</dl>`;
  // actions: open each delivered FILE (real). A record-only movement (a bank line) has no file — its data
  // rode the manifest — so it gets an honest note, not a broken "open". Nothing delivered → the sync note.
  const acts = [];
  if (r.formats.length) for (const sink of r.delivered) for (const f of r.formats) { const pv = PREVIEWABLE.has((f.ext || '').toLowerCase()); acts.push(actBtn(pv ? '👁' : '⬇', t(pv ? 'archive_preview_from' : 'open_from', [sinkLabel(sink)]), (r.formats.length > 1 ? f.name : f.ext.toUpperCase()), `open:${sink.id}:${f.ext}`, true)); }
  // A document that lives in a mailbox: never copied, so it opens straight from the mail (EMAIL-SOURCE.md §6).
  if (isMailRecord(r.record)) {
    const x = r.record.extra;
    if (x.attachment) acts.push(actBtn('👁', t('archive_mail_view'), (x.attachment.name || 'PDF'), 'mail:view', true));
    if (x.messageUrl) acts.push(`<a class="refbtn" target="_blank" rel="noopener" href="${esc(x.messageUrl)}">✉ ${esc(t('archive_mail_open'))}</a>`);
    else if (x.messageIdKind !== 'computed') acts.push(actBtn('✉', t('archive_mail_open'), '', 'mail:open', false)); // webmails with no link by Message-ID: resolved now
  }
  if (acts.length) body += `<div class="actions">${acts.join('')}</div>`;
  else {
    // No openable file. Distinguish a DOCUMENT stream (statement/invoice — it should have a PDF, just not here
    // yet) from a genuinely record-only MOVEMENT (a bank line whose data rode the manifest). Calling a statement
    // "a movement" is wrong: its file simply wasn't fetched (e.g. the source's auth failed at send time).
    const canFile = fileFormatsFor(r.adapter, r._stream).length > 0;
    const note = !r.delivered.length ? (canFile ? 'archive_file_notyet' : 'archive_no_dest')
      : canFile ? 'archive_file_missing'
      : 'archive_delivered_data';
    body += `<div class="actions-note">${esc(t(note))}</div>`;
  }
  // Send THIS document to one destination, and see which destinations already hold it (per the delivery ledger).
  const dws = docSinkStatus(compatibleSinks(r.adapter), r.delivered);
  if (dws.length) body += `<div class="dwsinks"><div class="dwhead">${esc(t('archive_dw_send_head'))}</div>${dws.map(({ sink, has }) =>
    `<div class="dwsink"><span class="ai">${sinkIcon(sink)}</span><span class="grow">${esc(sinkLabel(sink))}<small class="${has ? 'has' : 'miss'}">${esc(t(has ? 'archive_dw_has' : 'archive_dw_missing'))}</small></span><button class="refbtn" data-dwsend="${esc(sink.id)}">${esc(t(has ? 'archive_dw_resend' : 'archive_dw_send'))}</button></div>`).join('')}</div>`;
  body += `<div class="detail" id="dw-detail" hidden></div>`; // filled from the stored JSON detail on demand
  body += `<button class="rawtoggle" id="rawtoggle">${esc(t('archive_raw_show'))}</button><pre class="raw" id="rawbox" hidden></pre>`;
  const b = $('#dw-body'); b.innerHTML = body;
  void loadStoredDetail(r); // fetch the order's JSON breakdown (items, payment, refund) and render it
  b.dataset.i = String(CURDOCS.indexOf(r));
  const rb = $('#rawbox'); rb.textContent = JSON.stringify(r.record, null, 2);
  $('#rawtoggle').onclick = () => { rb.hidden = !rb.hidden; };
  b.querySelectorAll('[data-dwsend]').forEach((el) => { el.onclick = () => {
    b.querySelectorAll('[data-dwsend]').forEach((x) => { x.disabled = true; });
    el.textContent = t('archive_sending_n', ['1']); // the status line sits behind the panel: show progress here
    sendDocs(el.dataset.dwsend, [r]);
  }; });
  b.querySelectorAll('[data-act]').forEach((el) => { el.onclick = () => {
    if (el.dataset.act === 'mail:view') { previewMail(r); return; }
    if (el.dataset.act === 'mail:open') {
      el.disabled = true;
      messageUrlAtClick(r.record, mailDeps())
        .then((url) => { if (url) chrome.tabs.create({ url }); else $('#astatus').textContent = t('mail_open_gone'); })
        .catch((e) => { $('#astatus').textContent = t('mail_open_' + ((e && e.code) || 'download')); })
        .finally(() => { el.disabled = false; });
      return;
    }
    const [, sinkId, ext] = el.dataset.act.split(':');
    const sink = (CFG.sinks || []).find((s) => s.id === sinkId);
    if (sink && PREVIEWABLE.has((ext || '').toLowerCase())) previewFile(r, sink, ext); // inline preview in the Archive
    else openFile(r, sinkId, ext);                                                     // other types → the full-tab viewer
  }; });
  $('#drawer').classList.add('on'); $('#scrim').classList.add('on'); $('#drawer').setAttribute('aria-hidden', 'false');
  // Lazy format scan: the FIRST time a delivered doc's detail opens, probe which file formats it actually has and
  // record them — so a format it lacks (e.g. a missing invoice PDF) stops offering its button. Runs in the
  // background; if it changes the formats and this doc's drawer is still open, re-render it.
  if (r.delivered.length && !r._scanned) {
    const entry = INDEX.find((x) => x.base === r.base); const before = r.formats.length; const myI = String(CURDOCS.indexOf(r));
    if (entry) scanDocFormats(entry, r).then(() => { if (r.formats.length !== before && $('#drawer').classList.contains('on') && $('#dw-body') && $('#dw-body').dataset.i === myI) openDrawer(r); }).catch(() => {});
  }
}
function actBtn(icon, label, sub, act, primary) {
  return `<button class="abtn ${primary ? 'primary' : ''}" data-act="${esc(act)}"><span class="ai">${icon}</span><span class="grow">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
}
function closeDrawer() { $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); $('#drawer').setAttribute('aria-hidden', 'true'); DW_SEQ++; }
// On opening a document, pull its stored JSON detail (the `data` artifact saved next to the file) back from a
// retrievable destination and render the order breakdown — line items, payment, refund. Fetched on demand, so
// the full detail shows even though the compact store record only keeps date/total. No-ops silently when the
// source has no JSON detail, nothing was delivered to a readable destination, or the file can't be found.
let DW_SEQ = 0;
async function loadStoredDetail(r) {
  const el = $('#dw-detail'); if (!el) return;
  const known = detailView(r.record); // the articles are in the record too
  if (hasDetail(known)) { el.hidden = false; el.innerHTML = detailHtml(known, r.record); }
  if (!r.adapter || !artifactKinds(r.adapter).some((k) => k.kind === 'data')) return; // this source emits no JSON detail
  const sink = (r.delivered || []).find(isRetrievable); if (!sink) return;            // nothing readable to fetch from
  const seq = ++DW_SEQ;
  el.hidden = false;
  if (!hasDetail(known)) el.innerHTML = `<div class="dloading"><span class="thb"></span> ${esc(t('archive_detail_loading'))}</div>`;
  try {
    const res = await retrieveDelivered(sink, r.adapter, r.record, 'json', { only: true });
    if (seq !== DW_SEQ) return; // a newer drawer opened
    if (!res || !res.blob) { el.hidden = !hasDetail(known); return; }
    const view = detailView(JSON.parse(await res.blob.text()));
    if (!hasDetail(view)) { el.hidden = !hasDetail(known); return; }
    el.innerHTML = detailHtml(view, r.record);
  } catch (e) { if (seq === DW_SEQ) el.hidden = !hasDetail(known); } // not JSON / not found → just no panel
}
function detailHtml(view, record) {
  const cur = view.currency || record.currency || 'EUR';
  let html = '';
  if (view.items.length) {
    const rows = view.items.map((it) => {
      const price = it.price != null ? `<td class="num">${esc(fmtMoney(Number(it.price), cur))}</td>` : '<td class="num"></td>';
      const ret = it.returned ? `<span class="ret">${esc(it.returned)}</span>` : '';
      return `<tr><td>${esc(it.name || '—')}${ret}</td>${price}</tr>`;
    }).join('');
    html += `<div class="dsec"><h4>${esc(t('archive_detail_items', [String(view.items.length)]))}</h4><table class="ditems"><tbody>${rows}</tbody></table></div>`;
  }
  const m = view.meta, rows = [];
  if (m.paymentMethod) rows.push([t('archive_field_payment'), String(m.paymentMethod) + (m.paymentLast4 ? ' ···· ' + m.paymentLast4 : '')]);
  if (m.returnStatus) rows.push([t('archive_field_return'), String(m.returnStatus)]);
  if (m.refundTotal != null) rows.push([t('archive_field_refund'), fmtMoney(Number(m.refundTotal), cur)]);
  if (rows.length) html += `<div class="dsec"><dl class="kvx">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`).join('')}</dl></div>`;
  return html;
}
// sinkLabel now lives in lib/sinklabel.js — three copies had drifted apart.
// Software destinations the background can deliver to unattended (mirrors the Auto-sync tab). 'download' and
// 'local-folder' need a page/user context, so they're not offered as an on-demand archive save.
const AUTO_SINK_TYPES = new Set(['drive', 'http', 'webdav', 's3', 'dropbox', 'email']);
const SINK_ICON = { drive: '☁️', dropbox: '🗄️', s3: '🪣', webdav: '🌐', http: '🔗' };
const sinkIcon = (s) => SINK_ICON[s.type] || '📤';
function compatibleSinks(adapter) { return adapter ? (CFG.sinks || []).filter((s) => AUTO_SINK_TYPES.has(s.type) && sinkAcceptsSource(s, adapter)) : []; }
// Save = deliver every NOT-yet-saved document of the CURRENT source to a destination, reusing the background's
// full pipeline (session → list new → fetch → write → ledger). Honest about a missing session.
async function deliver(sinkId, opts = {}) {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds) return;
  const sink = (CFG.sinks || []).find((s) => s.id === sinkId); if (!sink) return;
  beginOp(() => chrome.runtime.sendMessage({ type: 'habeas:stop' })); // Stop → abort the background op
  $('#astatus').textContent = t('archive_saving');
  const onStatus = (ch, area) => { const v = area === 'local' && ch['habeas:status'] && ch['habeas:status'].newValue; if (v && v.msg) $('#astatus').textContent = v.msg; };
  chrome.storage.onChanged.addListener(onStatus);
  try {
    // opts.force → "Re-download from site": re-fetch + re-deliver even already-delivered docs (bypass the ledger skip).
    const r = await sendOp({ type: 'habeas:deliver', datasource: entry.ds.id, sink: sinkId, force: !!opts.force }, { onRetry: (n, m) => { $('#astatus').textContent = t('op_retrying', [String(n), String(m + 1)]); } });
    if (r && r.ok && r.warning) $('#astatus').textContent = r.warning; // saved, but some documents did not come
    else if (r && r.ok && r.status === 'done') $('#astatus').textContent = r.new ? t('archive_saved_ok', [String(r.new), sinkLabel(sink)]) : t('archive_save_none');
    else if (r && r.status === 'nosession') $('#astatus').textContent = t('archive_save_nosession', [entry.name]);
    else $('#astatus').textContent = t('archive_save_err', [(r && r.error) || 'error']);
  } catch (e) { $('#astatus').textContent = t('archive_save_err', [(e && e.message) || String(e)]); }
  finally {
    chrome.storage.onChanged.removeListener(onStatus);
    endOp();
    await reloadCurrent(entry.base); // just this source — not a full-tree re-hydrate
    // Docs already delivered (ledger-skipped, so no exts recorded this run) would keep showing "PDF?" until a
    // manual scan. Resolve them now: probe the retrievable destination for the formats each doc actually has.
    if (CUR === entry.base && PENDING_FMT && isRetrievable(sink)) { try { await scanFormats(); } catch (e) {} }
  }
}
// Reads an order's saved detail back from whichever destination holds it (one folder listing each, not a request per file).
function keptDetail(adapter) {
  const caches = { driveCache: driveCache(), dropboxCache: dropboxCache() };
  return async (d) => {
    for (const sink of RETRIEVABLE) { const r = await retrieveDelivered(sink, adapter, { ...d.record, internalId: d.internalId }, 'json', { only: true, ...caches }).catch(() => null); if (r && r.blob) return r; }
    return null;
  };
}
// Pull NEW documents for the current source into the store — no destination. The Archive becomes self-sufficient:
// the user lists/refreshes in place (session/login/challenges handled by the background) before deciding where to send.
async function refreshSource(mode) {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds) return;
  const adapter = entry.adapter;
  // A source from the email lists the local mail index: the background refreshes it (no site, no session here).
  if (isDerived(adapter)) {
    $('#astatus').textContent = t('archive_refreshing');
    await chrome.runtime.sendMessage({ type: 'habeas:derived-refresh' }).catch(() => null);
    $('#astatus').textContent = '';
    await reloadFromStore().catch(() => {});
    return;
  }
  if (!(await hasConsent(adapter))) { $('#astatus').textContent = t('needs_consent'); return; }
  const auth = await getAuth(adapter);
  if (!auth) { try { await ensureSiteFetch(adapter, { open: true, ds: entry.ds }); } catch (e) {} $('#astatus').textContent = t('archive_refresh_nosession', [entry.name]); return; }
  const aborter = new AbortController();
  beginOp(() => { try { aborter.abort(); } catch (e) {} }); // Stop → abort the in-page list
  const btn = $('#refresh'); if (btn) { btn.disabled = true; btn.classList.add('spin'); }
  $('#astatus').textContent = mode === 'full' ? t('archive_rescanning') : t('archive_refreshing');
  try {
    const net = await ensureSiteFetch(adapter, { open: true, ds: entry.ds });
    // EXACTLY the same list core as the classic "List documents" (runtime/lister.js), run in THIS page: saved
    // allow-list or the transient account picker (pickGroup), incremental unless mode:'full', → the store.
    const res = await listSourceInto(adapter, {
      auth, net, ds: entry.ds, mode, signal: aborter.signal,
      pickGroup: (eff, a, n) => pickGroup(eff, a, n),
      kept: keptDetail(adapter),
      onProgress: (sid, eff, sk, p) => {
        if (p.phase === 'items') { $('#astatus').textContent = t(p.from === 'kept' ? 'archive_items_kept' : 'archive_items_site', [String(p.done), String(p.total)]); return; }
        if (p.phase === 'save') $('#astatus').textContent = t('archive_saving_n', [String(p.count || 0), entry.name]);
        else if (p.page) $('#astatus').textContent = t('status_listing_page', [entry.name, String(p.page), String((p.docs && p.docs.length) || 0)]);
        else $('#astatus').textContent = t('archive_listing', [entry.name]); // phase 'list' — before the (slow) call
      },
    });
    $('#astatus').textContent = [res.new ? t('archive_refresh_ok', [String(res.new)]) : t('archive_refresh_none'), accountNoticeText(res.accounts, entry.name, t)].filter(Boolean).join(' · ');
  } catch (e) {
    const msg = (e && e.message) || String(e);
    pushDiag(adapter.id, { phase: 'list', message: msg });
    const cUrl = challengeUrlOf(msg);
    if (cUrl || /captcha-delivery|datadome|geo\.captcha|challenge-platform|__cf_chl|cf-browser-verification|just a moment|akam[ai]/i.test(msg)) {
      try { await chrome.tabs.create({ url: cUrl || siteBaseUrl(adapter), active: true }); } catch (e2) {}
      $('#astatus').textContent = t('archive_refresh_challenge', [entry.name]);
    } else if (/csrf|4\d\d|5\d\d|forbidden|unauthor|sign ?in|log ?in|session|not logged/i.test(msg)) {
      // Repair the login: for a resetCookies source (WiZink corrupts its own cookies) wipe them, and open/point
      // the site tab at its sign-in page so the user can re-authenticate — the popup did this, the Archive didn't.
      const cleared = await recoverSession(adapter);
      $('#astatus').textContent = cleared ? t('cookies_cleared', [String(cleared)]) : t('archive_refresh_nosession', [entry.name]);
    } else { $('#astatus').textContent = t('archive_refresh_err', [msg]); }
  } finally {
    endOp();
    const b = $('#refresh'); if (b) { b.disabled = false; b.classList.remove('spin'); }
    await reloadCurrent(entry.base); // just this source — not a full-tree re-hydrate
  }
}
// "Load from store": re-read the current source from the local canonical store and re-render — no network.
// Picks up documents that arrived via background auto-sync while this tab was open.
async function reloadFromStore() {
  if (!CUR) return;
  $('#astatus').textContent = t('archive_loading');
  await reloadCurrent();
  $('#astatus').textContent = '';
}
// Recover real dates into the store from what was already delivered (the sink's manifest carries the precise
// date even when the store record only has a year) — no re-fetch from the source. The store then moves each doc
// to its month shard. Then reload so the view reflects the upgraded dates.
// Scan the delivered documents of the current source and record, per document, which file FORMATS actually
// exist on the destination — so the Archive can hide a format button a document doesn't have (an old order with
// no invoice PDF). Probes each document format against the sinks the doc was delivered to; skips docs whose
// exts are already known. Progress in the status line; Stop aborts. `known[id].exts` is read back in loadDocs.
// Probe ONE delivered document's file formats against its sinks, record the exts, and update the doc's
// `formats` in place (so a missing-format button disappears). Returns the exts found. `r._scanned` marks it done.
async function scanDocFormats(entry, r, caches) {
  const fmts = fileFormatsFor(entry.adapter, r._stream); // the document formats this source can produce (e.g. pdf)
  const found = [];
  for (const f of fmts) {
    for (const sink of r.delivered) {
      // existsOnly → probe by metadata/HEAD, no download (a doc that HAS the PDF isn't re-downloaded just to check).
      const res = await retrieveDelivered(sink, r.adapter, r.record, f.ext, { only: true, existsOnly: true, ...(caches || {}) }).catch(() => null);
      if (res && res.exists) { found.push(f.ext); break; }
    }
  }
  const exts = [...new Set(found)];
  await rememberDocMeta(entry.base, [{ internalId: r.internalId, exts }]);
  r.formats = fmts.filter((f) => exts.includes(f.ext)); r._scanned = true;
  return exts;
}
async function scanFormats() {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds || !entry.adapter) { $('#astatus').textContent = t('archive_reconcile_nods'); return; }
  const meta = await getDocMeta(entry.base).catch(() => ({}));
  const docs = CURDOCS.filter((r) => r.base === entry.base && r.delivered.length && !(meta[r.internalId] && Array.isArray(meta[r.internalId].exts)));
  if (!docs.length) { $('#astatus').textContent = t('archive_scan_none'); return; }
  const aborter = new AbortController();
  beginOp(() => { try { aborter.abort(); } catch (e) {} });
  let n = 0;
  // One folder listing per destination for the whole scan — a per-document probe over a few thousand
  // documents is what turns "check which formats I have" into an operation that never ends.
  const caches = { driveCache: driveCache(), dropboxCache: dropboxCache() };
  try {
    for (const r of docs) {
      if (aborter.signal.aborted) break;
      await scanDocFormats(entry, r, caches);
      $('#astatus').textContent = t('archive_scan_progress', [String(++n), String(docs.length)]);
    }
  } finally {
    endOp();
    if (CUR === entry.base && await loadDocs(entry.base)) renderDocs(); // re-render so buttons reflect the scanned formats
    $('#astatus').textContent = t('archive_scan_ok', [String(n)]);
  }
}
// "Download the missing documents": check the destinations not checked yet, then offer what is missing by year.
async function openMissing() {
  const base = CUR;
  if (visibleDocs().some((r) => !r._scanned && owedTo(r))) { await scanFormats(); if (CUR !== base) return; $('#astatus').textContent = ''; }
  if (!missingDocs(visibleDocs()).length) { $('#astatus').textContent = t('archive_missing_none'); return; }
  toggleMenu('missmenu');
}
async function downloadMissing(year) {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds) return;
  const picked = missingDocs(visibleDocs()).filter((r) => year === '*' || yearOf(r) === year);
  // Another computer may have fetched them meanwhile: look at the destination again before asking the site.
  const caches = { driveCache: driveCache(), dropboxCache: dropboxCache() };
  const bySink = new Map();
  for (const r of picked) { if ((await scanDocFormats(entry, r, caches)).length) continue; const s = owedTo(r); (bySink.get(s.id) || bySink.set(s.id, []).get(s.id)).push(r); }
  if (CUR !== entry.base) return;
  if (!bySink.size) { renderDocs(); $('#astatus').textContent = t('archive_missing_none'); return; }
  for (const [sinkId, rows] of bySink) if (!(await sendDocs(sinkId, rows, { documentsOnly: true }))) break;
}
async function reconcileDates() {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds) { $('#astatus').textContent = t('archive_reconcile_nods'); return; }
  $('#astatus').textContent = t('archive_reconcile_running');
  const onStatus = (ch, area) => { const v = area === 'local' && ch['habeas:status'] && ch['habeas:status'].newValue; if (v && v.msg) $('#astatus').textContent = v.msg; }; // live progress from the background
  chrome.storage.onChanged.addListener(onStatus);
  try {
    const r = await sendOp({ type: 'habeas:reconcile', datasource: entry.ds.id }, { onRetry: (n, m) => { $('#astatus').textContent = t('op_retrying', [String(n), String(m + 1)]); } });
    if (r && r.ok) { await reloadCurrent(entry.base); $('#astatus').textContent = r.upgraded ? t('archive_reconcile_ok', [String(r.upgraded)]) : t('archive_reconcile_none'); }
    else $('#astatus').textContent = t('archive_reconcile_err', [(r && r.error) || 'error']);
  } catch (e) { $('#astatus').textContent = t('archive_reconcile_err', [(e && e.message) || String(e)]); }
  finally { chrome.storage.onChanged.removeListener(onStatus); }
}
// Dropdown menus (Refresh modes, Save re-download). Opening one closes the others.
function toggleMenu(id) { const m = $('#' + id); if (!m) return; const willOpen = m.hidden; closeMenus(); m.hidden = !willOpen; }
// Download the rows currently on screen. Generation is pure (lib/csv.js, lib/qif.js) and shared with the
// store inspector, so both places agree on what a record's date, description and amount are — and the
// decimal separator is read from the same stored preference, since whoever needs the comma needs it here too.
async function exportVisible(fmt) {
  const docs = visibleDocs();
  const records = docs.map((r) => r.record).filter(Boolean);
  if (!records.length) { $('#astatus').textContent = t('archive_export_empty'); return; }
  const name = (CUR || 'store') + (ACCOUNT && ACCOUNT !== NO_ACCOUNT ? '-' + ACCOUNT : '');
  if (fmt === 'qif') {
    const order = localStorage.getItem('habeas-qif-date') === 'MDY' ? 'MDY' : 'DMY';
    const { text, exported, skipped } = recordsToQif(records, { dateOrder: order });
    // An investment operation we cannot identify is left out rather than guessed — say so instead of
    // quietly handing over a short file.
    if (!exported) { $('#astatus').textContent = t('archive_export_qif_none', [String(skipped)]); return; }
    download(new Blob([text], { type: 'application/qif;charset=utf-8' }), qifFileName(name));
    $('#astatus').textContent = t('archive_export_done', [String(exported)]) + (skipped ? ' — ' + t('archive_export_qif_skipped', [String(skipped)]) : '');
    return;
  }
  const decimal = localStorage.getItem('habeas-csv-decimal') === ',' ? ',' : '.';
  download(new Blob([recordsToCsv(records, { decimal })], { type: 'text/csv;charset=utf-8' }), csvFileName(name));
  $('#astatus').textContent = t('archive_export_done', [String(records.length)]);
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

function closeMenus() { document.querySelectorAll('.refmenu').forEach((m) => { m.hidden = true; }); }
function openFile(r, sinkId, ext) {
  const url = chrome.runtime.getURL(`src/ui/docview.html?sink=${encodeURIComponent(sinkId)}&src=${encodeURIComponent(r.base)}&id=${encodeURIComponent(r.internalId)}${ext ? '&ext=' + encodeURIComponent(ext) : ''}`);
  chrome.tabs.create({ url });
}
// Inline preview inside the Archive: fetch the delivered file's blob from its sink and render it in an overlay
// (PDF/HTML in an iframe, images in an <img>) — no new tab. Falls back to the full-tab viewer for other types.
const PREVIEWABLE = new Set(['pdf', 'html', 'htm', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg']);
// The MIME each previewable ext must carry so the browser renders (not downloads) a blob: URL in an iframe/img.
const PREVIEW_MIME = { pdf: 'application/pdf', html: 'text/html', htm: 'text/html', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
let PV_URL = null, PV_CTX = null;
function closePreview() {
  const ov = $('#preview'); if (ov) ov.hidden = true;
  const body = $('#pv-body'); if (body) body.innerHTML = '';
  if (PV_URL) { try { URL.revokeObjectURL(PV_URL); } catch (e) {} PV_URL = null; }
  PV_CTX = null;
}
async function previewFile(r, sink, ext) {
  PV_CTX = { r, sink, ext };
  const ov = $('#preview'); const body = $('#pv-body'); const title = $('#pv-title');
  if (!ov || !body) { openFile(r, sink.id, ext); return; } // no overlay in the DOM → fall back
  if (title) title.textContent = titleOf(r.record) + (r.record.date ? ' · ' + String(r.record.date).slice(0, 10) : '');
  body.innerHTML = `<div class="pv-msg"><span class="thb big"></span> ${esc(t('archive_preview_loading'))}</div>`;
  ov.hidden = false;
  try {
    // only:true — preview EXACTLY the requested format; never fall back to another ext (a missing PDF invoice,
    // e.g. an old Amazon order past retention, must not silently return the JSON detail → the viewer downloads it).
    const res = await retrieveDelivered(sink, r.adapter, r.record, ext, { only: true });
    if (PV_CTX && PV_CTX.r !== r) return; // a newer preview started
    if (!res || !res.blob) { body.innerHTML = `<div class="pv-msg">${esc(t('archive_preview_fail'))}</div>`; return; }
    if (PV_URL) { try { URL.revokeObjectURL(PV_URL); } catch (e) {} }
    const kind = (res.ext || ext || '').toLowerCase();
    // A sink (Dropbox &c.) hands the blob back as application/octet-stream, so an <iframe> would DOWNLOAD it
    // instead of rendering. Re-wrap it with the MIME the extension implies so the browser previews it inline.
    const mime = PREVIEW_MIME[kind];
    const blob = (mime && res.blob.type !== mime) ? new Blob([res.blob], { type: mime }) : res.blob;
    PV_URL = URL.createObjectURL(blob);
    // Images → <img>; everything else (PDF/HTML) → <iframe> with the correct MIME so the browser renders inline.
    // (MV3 forbids `blob:` in object-src, so a plugin <embed> isn't an option; if a PDF still downloads here on
    // Chrome, "Open in a tab" renders it reliably via a top-level navigation.)
    body.innerHTML = /^(png|jpe?g|webp|gif|svg)$/.test(kind)
      ? `<img class="pv-img" src="${PV_URL}" alt="" />`
      : `<iframe class="pv-frame" src="${PV_URL}"></iframe>`;
  } catch (e) { body.innerHTML = `<div class="pv-msg">${esc((e && e.message) || String(e))}</div>`; }
}
// Preview a document that lives in the user's mailbox: resolved by Message-ID in the open webmail tab and shown
// from memory. Nothing is stored; a missing tab or another signed-in account says so instead of failing silently.
async function previewMail(r) {
  PV_CTX = { r };
  const ov = $('#preview'); const body = $('#pv-body'); const title = $('#pv-title');
  if (!ov || !body) return;
  if (title) title.textContent = titleOf(r.record) + (r.record.date ? ' · ' + String(r.record.date).slice(0, 10) : '');
  body.innerHTML = `<div class="pv-msg"><span class="thb big"></span> ${esc(t('archive_preview_loading'))}</div>`;
  ov.hidden = false;
  try {
    const res = await fetchFromMailbox(r.record, mailDeps());
    if (PV_CTX && PV_CTX.r !== r) return;
    if (PV_URL) { try { URL.revokeObjectURL(PV_URL); } catch (e) {} }
    PV_URL = URL.createObjectURL(res.blob);
    body.innerHTML = `<iframe class="pv-frame" src="${PV_URL}"></iframe>`;
  } catch (e) {
    const code = (e && e.code) || '';
    body.innerHTML = `<div class="pv-msg">${esc(code ? t('mail_open_' + code) : ((e && e.message) || String(e)))}</div>`;
  }
}

// Manage which accounts a grouped source tracks (the persisted allow-list), straight from the Archive — so
// the popup's account picker is no longer needed. Enumerates every grouped stream's accounts, saves ds.groups
// + ds.groupLabels, then reloads (the tree + what's shown honor the new allow-list).
// Returns true if the user saved an account selection, false if cancelled / not applicable / no session.
// opts.reload (default true) refreshes the view after saving; refreshSource passes false (it lists + reloads next).
// Manage the COUNTRY INSTANCES of a brand source: each chosen country becomes its own datasource (own store,
// ledger and schedule) so amazon.es and amazon.com never mix. Reconciles the datasource set to the picked
// countries, then rebuilds the index (instances may have appeared or vanished).
async function onPickCountry() {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds || !entry.adapter || !Array.isArray(entry.adapter.domains)) return;
  const cfg = await getConfig();
  const current = instancesOf(cfg.datasources, entry.adapter.id).map((d) => d.brandDomain).filter(Boolean);
  const chosen = await pickCountry(entry.adapter.domains, current);
  if (chosen == null) return; // cancelled
  const before = cfg.datasources;
  cfg.datasources = reconcileInstances(before, entry.adapter, chosen);
  noteRemoved(cfg, 'datasources', before);
  await saveConfig(cfg); CFG = cfg;
  await buildIndex();
  if (!INDEX.find((x) => x.base === CUR)) { CUR = null; renderIndex(); } // this instance's country was un-chosen
  else { await showCurrent(); }
  hydrateIndex();
}
// Multi-select: pick the countries a brand source is installed for (each becomes its own instance). Uses the
// standard modal box (centred, its own scroll) so a long TLD list never clips like the preview overlay did.
// Returns the chosen array, or null on cancel.
function pickCountry(domains, current) {
  const sel = new Set(current || []);
  return new Promise((resolve) => {
    const ov = document.createElement('div'); ov.className = 'wz-modal';
    const box = document.createElement('div'); box.className = 'wz-modalbox';
    box.style.cssText = 'background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:18px;width:min(420px,94vw)';
    const row = (dn) => `<button class="wz-btn${sel.has(dn) ? ' primary' : ''}" data-cc="${esc(dn)}" style="justify-content:flex-start;width:100%"><span class="cc-tick" style="display:inline-block;width:1em">${sel.has(dn) ? '✓' : ''}</span> ${esc(dn)}</button>`;
    box.innerHTML = `<div class="wz-head"><div><h3>${esc(t('archive_country'))}</h3><p class="muted" style="margin:6px 0 0;font-size:13px">${esc(t('archive_country_sub'))}</p></div></div>
      <div style="display:flex;flex-direction:column;gap:6px;margin:14px 0">${domains.map(row).join('')}</div>
      <div style="display:flex;justify-content:flex-end;gap:8px"><button class="wz-btn ghost" id="cc-cancel">${esc(t('cancel'))}</button><button class="wz-btn primary" id="cc-ok">${esc(t('archive_country_done'))}</button></div>`;
    ov.appendChild(box);
    document.body.appendChild(ov);
    const done = (v) => { try { ov.remove(); } catch (e) {} resolve(v); };
    box.querySelector('#cc-ok').onclick = () => done([...sel]);
    box.querySelector('#cc-cancel').onclick = () => done(null);
    ov.onclick = (e) => { if (e.target === ov) done(null); };
    box.querySelectorAll('[data-cc]').forEach((b) => { b.onclick = () => { const d = b.dataset.cc; if (sel.has(d)) sel.delete(d); else sel.add(d); b.classList.toggle('primary'); const tk = b.querySelector('.cc-tick'); if (tk) tk.textContent = sel.has(d) ? '✓' : ''; }; });
  });
}
async function onManageAccounts(opts = {}) {
  const entry = INDEX.find((x) => x.base === CUR); if (!entry || !entry.ds || !entry.adapter) return false;
  const gAdapters = groupedAdaptersOf(entry.adapter); if (!gAdapters.length) return false;
  const derived = isDerived(entry.adapter); // contracts of a source from the email come from the local index
  if (!derived && !(await hasConsent(entry.adapter))) { $('#astatus').textContent = t('needs_consent'); return false; }
  const auth = derived ? {} : await getAuth(entry.adapter);
  if (!auth) { try { await ensureSiteFetch(entry.adapter, { open: true, ds: entry.ds }); } catch (e) {} $('#astatus').textContent = t('login_wait'); return false; }
  $('#astatus').textContent = t('accounts_loading');
  let net;
  if (derived) net = collectionNet(await unionIndex(CFG.collections || []), entry.adapter.rule, entry.ds.contracts || []);
  else { try { net = await ensureSiteFetch(entry.adapter, { open: false, ds: entry.ds }); } catch (e) {} }
  let selected;
  try { selected = await manageAccounts(gAdapters, auth, net, (entry.ds.groups) || null, { retired: Object.keys(entry.ds.groupLineage || {}) }); }
  catch (e) { $('#astatus').textContent = t('accounts_failed') + (e && e.message ? ' — ' + e.message : ''); return false; }
  if (selected == null) { $('#astatus').textContent = ''; return false; } // cancelled
  const cfg = await getConfig();
  const d = (cfg.datasources || []).find((x) => x.id === entry.ds.id);
  if (d) { const asL = (g) => ({ id: String(g.id), label: groupLabelOf(g) }); applyPick(d, (selected.offered || selected).map(asL), selected.map(asL)); await saveConfig(cfg); }
  CFG = cfg;
  $('#astatus').textContent = t('accounts_saved', [String(selected.length)]);
  if (opts.reload === false) return true; // caller (refreshSource) will list + reload
  // The allow-list changed what's visible → refresh index + docs. If the current account was dropped, reset it.
  await buildIndex();
  if (CUR === entry.base && ACCOUNT && d && d.groupLabels && d.groupLabels.length && !d.groupLabels.includes(ACCOUNT)) ACCOUNT = '';
  if (CUR) { await showCurrent(); }
  hydrateIndex();
  return true;
}
// Send the HAND-PICKED documents (selection mode) to a destination, from the store. Delivers each record's
// manifest and re-fetches its file when the source can still produce it (background sendStoredDocs).
async function sendSelected(sinkId, opts = {}) {
  return sendDocs(sinkId, CURDOCS.filter((r) => PICKED.has(r.internalId)), opts);
}
// The one send path, for the selection bar (the picked documents) and the detail panel (one document).
async function sendDocs(sinkId, rows, opts = {}) {
  // The source is the documents' own, never just the one on screen.
  const base = rows.length ? rows[0].base : CUR;
  const entry = INDEX.find((x) => x.base === base); if (!entry || !entry.ds || rows.some((r) => r.base !== base)) return;
  const sink = (CFG.sinks || []).find((s) => s.id === sinkId); if (!sink) return;
  // Pass the picked docs' RECORDS (which THIS page already read from the archive) to the background — so it
  // doesn't have to re-read the store, which the service worker can't always do (a Dropbox/folder-backed archive
  // isn't readable from the background the way it is from a page). The background just fetches files + delivers.
  let fine = false; // → true when the site went on answering
  const reopen = $('#drawer').classList.contains('on') && rows.length === 1 ? rows[0].internalId : null;
  const docs = rows.map((r) => ({ internalId: r.internalId, record: r.record, stream: r._stream || '', ds: r.dsId }));
  if (!docs.length) { $('#astatus').textContent = t('nothing_selected'); return; }
  beginOp(() => chrome.runtime.sendMessage({ type: 'habeas:stop' })); // Stop → abort the background op
  $('#astatus').textContent = t('archive_sending_n', [String(docs.length)]);
  const onStatus = (ch, area) => { const v = area === 'local' && ch['habeas:status'] && ch['habeas:status'].newValue; if (v && v.msg) $('#astatus').textContent = v.msg; };
  chrome.storage.onChanged.addListener(onStatus);
  try {
    // opts.force → "Re-download from site": re-fetch the selected docs' files + details fresh (opens the site tab).
    const r = await sendOp({ type: 'habeas:send', datasource: entry.ds.id, sink: sinkId, docs, force: !!opts.force, documentsOnly: !!opts.documentsOnly }, { onRetry: (n, m) => { $('#astatus').textContent = t('op_retrying', [String(n), String(m + 1)]); } });
    if (r && r.ok && r.status === 'done') {
      fine = !r.warning;
      if (r.warning) $('#astatus').textContent = r.warning; // sent, but some documents did not come
      else if (opts.documentsOnly) $('#astatus').textContent = r.sent ? t('archive_missing_ok', [String(r.sent)]) + (r.absent ? ' · ' + t('archive_missing_absent', [String(r.absent)]) : '') : t('archive_missing_nothing', [entry.name]);
      else if (r.sent) $('#astatus').textContent = t('archive_sent_ok', [String(r.sent), sinkLabel(sink)]);
      else if (!r.found) $('#astatus').textContent = t('archive_send_notfound') + (r.debug ? ' · ' + r.debug : '');   // none passed (unexpected)
      else $('#astatus').textContent = t('archive_send_incompat', [sinkLabel(sink)]);   // found but the sink's filter rejected them
    }
    else if (r && r.status === 'nosession') $('#astatus').textContent = t('archive_save_nosession', [entry.name]);
    else $('#astatus').textContent = t('archive_save_err', [(r && r.error) || 'error']);
  } catch (e) { $('#astatus').textContent = t('archive_save_err', [(e && e.message) || String(e)]); }
  finally {
    chrome.storage.onChanged.removeListener(onStatus);
    endOp();
    if (CUR === entry.base) { PICKED.clear(); SELECTING = false; }
    await reloadCurrent(entry.base); // just this source — not a full-tree re-hydrate
    // Sent from the detail panel → show it again with the destinations' fresh state.
    if (reopen != null) { const again = CURDOCS.find((x) => x.internalId === reopen); if (again) openDrawer(again); }
    // Resolve any still-"PDF?" cards (ledger-skipped docs got no exts this run) by probing the retrievable sink.
    if (CUR === entry.base && PENDING_FMT && isRetrievable(sink)) { try { await scanFormats(); } catch (e) {} }
  }
  return fine;
}

// ---- selection (batch) ----
function updateSelCount() { const el = $('#selcount'); if (el) el.textContent = String(PICKED.size); }
// Select all currently-visible documents (respecting the account/search filter), or clear the selection.
function selectAllVisible(on) {
  if (on) for (const r of visibleDocs()) PICKED.add(r.internalId); else PICKED.clear();
  document.querySelectorAll('.dcard').forEach((card) => { const r = CURDOCS[+card.dataset.i]; if (r) markPicked(card, PICKED.has(r.internalId)); });
  refreshAllGroupChk();
  updateSelCount();
}
function toggleSelecting() {
  SELECTING = !SELECTING; if (!SELECTING) PICKED.clear();
  renderDocs();
}
// Enter selection mode from a long-press on a card — turn on the mode and pre-select that document, WITHOUT a
// full re-render (so the just-pressed card + its group checkbox update in place; a re-render would drop the
// still-down pointer). The CSS `.selecting` class reveals the card/group checkboxes and the selection bar.
function enterSelectingWith(card) {
  startSelecting();
  const r = card && CURDOCS[+card.dataset.i];
  if (r) { PICKED.add(r.internalId); markPicked(card, true); refreshGroupChk(card.closest('.mgroup')); }
  updateSelCount();
}
// Turn selection mode on in place (no re-render): shows the selection bar and flips the "Select" button.
function startSelecting() {
  if (SELECTING) return;
  SELECTING = true;
  $('#main').classList.add('selecting');
  const st = $('#seltoggle'); if (st) { st.classList.add('on'); st.textContent = t('archive_sel_done'); }
}
function markPicked(card, on) {
  card.classList.toggle('picked', on);
  const c = card.querySelector('.chk'); if (c) c.setAttribute('aria-checked', on ? 'true' : 'false');
}

// ---- navigation ----
async function openSource(base) {
  CUR = base; ACCOUNT = ''; SELECTING = false; PICKED.clear();
  CURDOCS = []; PENDING_FMT = 0; docsSeq++; closeDrawer(); // nothing of the previous source stays within reach
  $('#main').innerHTML = loadingPane(); // until we know whether there is anything cached to show
  renderRail();

  // Paint the documents from the last successful read FIRST. A cloud-backed store is several requests
  // per source, and waiting on Dropbox to redraw a list that has not changed since this morning is the
  // whole complaint. The refresh below replaces them in place; `REFRESHING` keeps the spinner visible so
  // "these are last time's documents, and they are being checked" is never mistaken for "this is final".
  REFRESHING = true;
  try {
    await loadDocs(base, { cachedOnly: true });
    if (CUR !== base) return;
    if (CURDOCS.length) { pickGroupMode(base); renderRail(); renderDocs(); }
  } catch (e) { /* no cache is simply the old behaviour */ }

  const mine = await loadDocs(base);
  if (!mine) return; // navigated away mid-load
  REFRESHING = false;
  const entry = INDEX.find((x) => x.base === base);
  // Default grouping: by month for banks OR any source with a single category (grouping by category would be one
  // useless bucket — e.g. Amazon is all "marketplace"); by category when the source spans several (Carrefour).
  pickGroupMode(base);
  renderRail(); renderDocs();
}
// Default grouping: by month for banks OR any source with a single category (grouping by category would be
// one useless bucket — e.g. Amazon is all "marketplace"); by category when the source spans several.
function pickGroupMode(base) {
  const entry = INDEX.find((x) => x.base === base);
  const cats = new Set(CURDOCS.map((r) => r.record && r.record.category).filter((c) => c != null));
  GROUPMODE = isBankish(entry && entry.adapter) || cats.size <= 1 ? 'month' : 'category';
}
function goIndex() { CUR = null; renderRail(); renderIndex(); }
// Include an announced account in the selection, or leave it out for good; then show the source again.
async function answerPending(label, include) {
  const entry = INDEX.find((x) => x.base === CUR);
  if (!entry || !entry.ds) return;
  const cfg = await getConfig();
  const d = (cfg.datasources || []).find((x) => x.id === entry.ds.id);
  if (!d) return;
  decidePending(d, label, include);
  await saveConfig(cfg);
  CFG = cfg;
  Object.assign(entry.ds, { groups: d.groups, groupLabels: d.groupLabels, groupsHidden: d.groupsHidden, groupsPending: d.groupsPending });
  renderDocs();
}

// ---- events ----
function wire() {
  $('#opts').onclick = () => chrome.runtime.openOptionsPage();
  { const l = $('#logs'); if (l) l.onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/activity.html') }); }
  { const s = $('#astop'); if (s) s.onclick = () => { if (CURRENT_STOP) CURRENT_STOP(); s.disabled = true; $('#astatus').textContent = t('stopping'); }; }
  // The status line is single-line-clamped (ellipsis); mirror its text into the title so hover shows the full message.
  { const as = $('#astatus'); if (as && typeof MutationObserver !== 'undefined') { const mo = new MutationObserver(() => { as.title = as.textContent || ''; }); mo.observe(as, { childList: true, characterData: true, subtree: true }); } }
  // Live per-document progress from the background (Save/Send) → patch cards as they download.
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch['habeas:doc-progress']) applyDocProgress(ch['habeas:doc-progress'].newValue); });
  { const c = $('#pv-close'); if (c) c.onclick = closePreview; }
  { const tb = $('#pv-tab'); if (tb) tb.onclick = () => { if (PV_CTX) openFile(PV_CTX.r, PV_CTX.sink.id, PV_CTX.ext); }; }
  $('#dw-close').onclick = closeDrawer;
  $('#scrim').onclick = closeDrawer;
  $('#q').oninput = () => { if (CUR) renderDocs(); else renderIndex(); };
  $('#sync').onclick = onSync;
  // the brand returns to the source index (there's no "Everything" node in the tree anymore)
  document.querySelectorAll('.abar .logo, .abar .brand').forEach((el) => { el.style.cursor = 'pointer'; el.onclick = goIndex; });
  // rail delegation
  $('#rail').onclick = (ev) => {
    const acc = ev.target.closest('[data-acc]'); if (acc) { ACCOUNT = acc.dataset.acc; renderRail(); renderDocs(); return; }
    const src = ev.target.closest('[data-src]'); if (src) openSource(src.dataset.src);
  };
  // Long-press a document → enter selection mode + select it (touch-friendly; the "Select" button still works).
  { const m = $('#main'); let timer = null;
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    m.addEventListener('pointerdown', (ev) => {
      LP_SWALLOW = false; cancel();
      if (SELECTING) return; // already selecting → the click handler toggles normally
      const card = ev.target.closest('.dcard'); if (!card) return;
      timer = setTimeout(() => { timer = null; LP_SWALLOW = true; enterSelectingWith(card); }, 500);
    });
    for (const e of ['pointerup', 'pointermove', 'pointercancel', 'pointerleave']) m.addEventListener(e, cancel);
  }
  // main delegation (index cards, group-by, select toggle, doc cards)
  $('#main').onclick = (ev) => {
    if (LP_SWALLOW) { LP_SWALLOW = false; return; } // eat the click that follows a long-press
    const wa = ev.target.closest('[data-add]'); if (wa) { openSinkModal(wa.dataset.add || undefined); return; }
    const ws = ev.target.closest('[data-store]'); if (ws) { onStoreSetup(ws.dataset.store, ws.dataset.sink); return; }
    const gsb = ev.target.closest('[data-gs]'); if (gsb) { onGettingStarted(gsb.dataset.gs); return; }
    const sc = ev.target.closest('.srccard'); if (sc) { openSource(sc.dataset.src); return; }
    const gb = ev.target.closest('[data-gb]'); if (gb) { GROUPMODE = gb.dataset.gb; renderDocs(); return; }
    const sv = ev.target.closest('[data-save]'); if (sv) { deliver(sv.dataset.save); return; }
    const ai = ev.target.closest('[data-accinc],[data-accout]'); if (ai) { answerPending(ai.dataset.accinc || ai.dataset.accout, ai.dataset.accinc != null); return; }
    const rl = ev.target.closest('[data-redl]'); if (rl) { closeMenus(); deliver(rl.dataset.redl, { force: true }); return; }
    const ss = ev.target.closest('[data-sendsel]'); if (ss) { sendSelected(ss.dataset.sendsel); return; }
    const mi = ev.target.closest('[data-miss]'); if (mi) { closeMenus(); downloadMissing(mi.dataset.miss); return; }
    if (ev.target.closest('#missing')) { openMissing(); return; }
    const sr = ev.target.closest('[data-sendredl]'); if (sr) { closeMenus(); sendSelected(sr.dataset.sendredl, { force: true }); return; }
    if (ev.target.closest('#sel-more')) { toggleMenu('selmenu'); return; }
    const rm = ev.target.closest('[data-refmode]'); if (rm) { closeMenus(); const m = rm.dataset.refmode; if (m === 'full') refreshSource('full'); else if (m === 'reconcile') reconcileDates(); else if (m === 'scanformats') scanFormats(); else reloadFromStore(); return; }
    if (ev.target.closest('#scan-pending')) { scanFormats(); return; }
    if (ev.target.closest('#refresh-more')) { toggleMenu('refmenu'); return; }
    if (ev.target.closest('#export-more')) { toggleMenu('expmenu'); return; }
    if (ev.target.closest('#export')) { closeMenus(); exportVisible('csv'); return; }
    { const e = ev.target.closest('[data-exp]'); if (e) { closeMenus(); exportVisible(e.dataset.exp); return; } }
    if (ev.target.closest('#save-more')) { toggleMenu('savemenu'); return; }
    if (ev.target.closest('#accts')) { onManageAccounts(); return; }
    if (ev.target.closest('#country')) { onPickCountry(); return; }
    if (ev.target.closest('#report')) {
      const e = INDEX.find((x) => x.base === CUR) || {};
      // Key by adapter.id — that is what pushDiag() writes under, and `base` can be an instance key.
      openReportDialog((e.adapter && e.adapter.id) || CUR, e.name || CUR);
      return;
    }
    if (ev.target.closest('#refresh')) { closeMenus(); refreshSource(); return; }
    if (ev.target.closest('#selall')) { selectAllVisible(true); return; }
    if (ev.target.closest('#selnone')) { selectAllVisible(false); return; }
    if (ev.target.closest('#seltoggle')) { toggleSelecting(); return; }
    if (ev.target.closest('#selclear')) { PICKED.clear(); SELECTING = false; renderDocs(); return; }
    // Group header checkbox → select/deselect every document in that month/category/store at once.
    const gchk = ev.target.closest('[data-gchk]'); if (gchk) {
      startSelecting();
      const grp = gchk.closest('.mgroup'); const cards = [...grp.querySelectorAll('.dcard')];
      const allPicked = cards.every((c) => { const r = CURDOCS[+c.dataset.i]; return r && PICKED.has(r.internalId); });
      for (const c of cards) { const r = CURDOCS[+c.dataset.i]; if (!r) continue; if (allPicked) PICKED.delete(r.internalId); else PICKED.add(r.internalId); markPicked(c, !allPicked); }
      refreshGroupChk(grp); updateSelCount(); return;
    }
    const card = ev.target.closest('.dcard'); if (card) {
      const r = CURDOCS[+card.dataset.i]; if (!r) return;
      // The checkbox is always on show: ticking it starts a selection; elsewhere on the card opens the details
      // (or, once selecting, toggles the card too).
      if (cardClickAction({ selecting: SELECTING, onCheckbox: !!ev.target.closest('.chk') }) === 'toggle') {
        startSelecting();
        const on = !PICKED.has(r.internalId); if (on) PICKED.add(r.internalId); else PICKED.delete(r.internalId);
        markPicked(card, on); updateSelCount(); refreshGroupChk(card.closest('.mgroup'));
      } else openDrawer(r);
    }
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if ($('#preview') && !$('#preview').hidden) { closePreview(); return; } closeDrawer(); closeMenus(); } });
  // Dismiss any open dropdown (Refresh modes, Save re-download) on a click outside a split button (the #main
  // handler keeps the just-clicked one open; this catches everything else).
  document.addEventListener('click', (e) => { if (!e.target.closest('.refwrap')) closeMenus(); });
  // A source was (re)installed → drop our cached adapters and re-read, so the Archive reflects the NEW
  // definition instead of the copy loaded when this tab opened.
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch['habeas:sources-rev']) return;
    (async () => {
      ADAPTERS = await getAdapters(); CFG = await getConfig(); RETRIEVABLE = (CFG.sinks || []).filter((s) => isRetrievable(s));
      await buildIndex();
      if (CUR && INDEX.some((x) => x.base === CUR)) { await showCurrent(); } else { renderRail(); renderIndex(); }
      hydrateIndex();
    })().catch(() => {});
  });
}
async function onSync() {
  const b = $('#sync');
  b.disabled = true; beginOp(() => chrome.runtime.sendMessage({ type: 'habeas:sync-stop' })); // Stop → stop the sweep
  $('#astatus').textContent = t('sync_all_running');
  const onStatus = (ch, area) => { const v = area === 'local' && ch['habeas:status'] && ch['habeas:status'].newValue; if (v && v.msg) $('#astatus').textContent = v.msg; };
  chrome.storage.onChanged.addListener(onStatus);
  try {
    const r = await sendOp({ type: 'habeas:sync-all' }, { onRetry: (n, m) => { $('#astatus').textContent = t('op_retrying', [String(n), String(m + 1)]); } });
    if (r && r.ok && (r.status === 'done' || r.status === 'stopped')) $('#astatus').textContent = t('sync_all_done', [String(r.new || 0), String(r.sources || 0)]);
    else if (r && r.status === 'busy') $('#astatus').textContent = t('sync_all_running');
    else $('#astatus').textContent = t('sync_all_err', [(r && r.error) || 'error']);
  } catch (e) { $('#astatus').textContent = t('sync_all_err', [(e && e.message) || String(e)]); }
  finally {
    chrome.storage.onChanged.removeListener(onStatus);
    b.disabled = false; endOp();
    await buildIndex(); if (CUR) { await showCurrent(); } else { renderRail(); renderIndex(); } hydrateIndex();
  }
}

async function init() {
  applyI18n();
  try { LANG = chrome.i18n.getUILanguage() || 'en'; } catch (e) { LANG = 'en'; }
  ESLANG = LANG.toLowerCase().startsWith('es');
  ADAPTERS = await getAdapters();
  CFG = await getConfig();
  RETRIEVABLE = (CFG.sinks || []).filter((s) => isRetrievable(s));
  // First-run assistant: the store is still the default per-browser backend AND the user hasn't dismissed it.
  // Where the archive actually lives, named — so the refresh indicator can say "loading from Dropbox"
  // instead of something that sounds like it is going back to the bank. Prefer the destination's own
  // name (the user chose it) over the generic backend label.
  try {
    const sc = await getStoreConfig();
    STORE_LOCAL = (sc.backend || 'local') === 'local';
    const sink = sc.sinkId && (CFG.sinks || []).find((x) => x.id === sc.sinkId);
    STORE_LABEL = (sink && sink.name) || t(BACKEND_LABEL[sc.backend] || 'store_local');
  } catch (e) {}
  try { ONBOARD_DISMISSED = !!(await chrome.storage.local.get('habeas:onboard-dismissed'))['habeas:onboard-dismissed']; } catch (e) {}
  try { GS_DISMISSED = !!(await chrome.storage.local.get('habeas:gs-dismissed'))['habeas:gs-dismissed']; } catch (e) {}
  wire();
  const params = new URLSearchParams(location.search);
  if (params.get('gs') === '1') { GS_FORCE = true; GS_DISMISSED = false; } // reopened from Settings → show it
  const want = params.get('src');
  // 1) Paint REAL data instantly from the local cache — sources, counts, accounts — before touching the store.
  const cache = await loadCache();
  if (cache && Object.keys((cache.sources) || {}).length) {
    seedIndexFromCache(cache);
    renderRail();
    if (!(want && INDEX.some((x) => x.base === want))) renderIndex(); // (a deep-link opens its source below)
  }
  // 2) Reconcile against the store (buildIndex re-seeds counts from cache too → still no throbbers for known
  //    sources), then hydrate live counts in the background and refresh the cache.
  await buildIndex();
  renderRail();
  if (want && INDEX.some((x) => x.base === want)) await openSource(want);
  else renderIndex();
  hydrateIndex();
}
init();
