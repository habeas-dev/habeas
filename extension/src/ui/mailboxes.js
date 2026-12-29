// Settings → Mailboxes (EMAIL-SOURCE.md): connect a webmail as a COLLECTION, find invoices in it, confirm the
// providers detection proposes (sender + subject templates), name their contracts, and assign the invoices
// whose contract is unclear. The setup (mailboxes, ignored senders, sources) and the index
// travel only through the user's own archive to their other computers (lib/mailsync.js, lib/mailindex.js). The mail itself is never copied — only read in the user's own Gmail tab.
import { chrome } from '../lib/ext.js';
import { getConfig, saveConfig, upsert } from '../lib/config.js';
import { getAdapters, saveSource } from '../adapters/index.js';
import { requestCapturePermissions, registerCapture, unregisterCapture } from '../lib/capture.js';
import { collectionDef, COLLECTION_DEFS, unionIndex, mergeDerivedDs } from '../lib/mailbox.js';
import { activateBox, removeBox } from '../lib/mailsync.js';
import { getIndex, saveIndex, ruleMatches } from '../lib/collection.js';
import { proposals, ruleFromChoice, driftTemplates, nativeDomains } from '../lib/mailrules.js';
import { discoverContracts, applyContracts, assignEntry } from '../lib/contracts.js';
import { derivedSource, isDerived } from '../lib/derived.js';
import { t } from '../lib/i18n.js';
import { PROGRESS_KEY, progressMessage, searchOutcome } from '../lib/mailprogress.js';
import { esc } from '../lib/esc.js';

// The busiest providers first; a real mailbox gave 78 suggestions in a year, too many to list at once.
const PROPOSALS_SHOWN = 15;
let SHOW_ALL = false;
const CATS = ['utility', 'energy', 'water', 'telecom', 'insurance', 'subscription', 'healthcare', 'education', 'transport', 'retail', 'marketplace', 'travel', 'government'];
const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'provider';
const fmtDate = (iso) => { try { return new Date(iso).toLocaleString(); } catch (e) { return iso; } };

// Opening the screen: what this browser has, at once; then again if the user's other computers have something newer.
export async function openMailboxes(root) {
  await renderMailboxes(root);
  const r = await chrome.runtime.sendMessage({ type: 'habeas:mail-pull' }).catch(() => null);
  if (r && r.changed && !root.contains(document.activeElement)) await renderMailboxes(root);
}
export async function renderMailboxes(root) {
  if (!root) return;
  watchMailProgress(root);
  const [cfg, adapters] = await Promise.all([getConfig(), getAdapters()]);
  const cols = cfg.collections || [];
  const idx = await unionIndex(cols);
  const derived = (cfg.datasources || []).filter((d) => isDerived(adapters[d.adapter])).map((ds) => ({ ds, adapter: adapters[ds.adapter] }));
  const props = proposals(idx, { rules: derived.map((d) => d.adapter.rule), dismissed: cfg.mailDismissed || [], covered: nativeDomains(cfg.datasources || [], adapters) });

  const boxes = cols.map((c) => {
    const def = collectionDef(c.def);
    const who = c.account ? esc(c.account) : `<span class="muted">${esc(t('mail_waiting_tab', [def ? def.name : c.def]))}</span>`;
    const waits = c.enabled === false; // came from another computer: this browser has not given its permission yet
    const stat = waits ? esc(t('mail_box_elsewhere')) : c.lastScan ? esc(t('mail_box_status', [String(c.entries || 0), fmtDate(c.lastScan)])) : esc(t('mail_box_never'));
    return `<div class="mbox" data-col="${esc(c.id)}"><div><b>${esc(def ? def.name : c.def)}</b> · ${who}<div class="muted">${stat}</div><div class="mprog" data-mprog="${esc(c.id)}" aria-live="polite"></div></div>
      <div class="dest-actions">${waits ? `<button class="primary" data-mail-activate="${esc(c.id)}">${esc(t('mail_activate'))}</button>` : `<button class="primary" data-mail-index="${esc(c.id)}">${esc(t('mail_find_invoices'))}</button>`}<button data-mail-remove="${esc(c.id)}">${esc(t('remove'))}</button></div></div>`;
  }).join('');
  const connect = Object.values(COLLECTION_DEFS).filter((d) => !cols.some((c) => c.def === d.id))
    .map((d) => `<button class="primary" data-mail-connect="${esc(d.id)}">${esc(t('mail_connect', [d.name]))}</button>`).join(' ');

  // Providers already covered by an installed native source come last (proposals() sorts them there) and folded:
  // their invoices already arrive, so creating a mail source for them would duplicate them unless the user means to.
  const open = props.filter((p) => !p.coveredBy);
  const covered = props.filter((p) => p.coveredBy);
  const shown = SHOW_ALL ? open : open.slice(0, PROPOSALS_SHOWN);
  const card = (p, i) => `<div class="mprop" data-prop="${i}">
      ${p.coveredBy ? `<div class="mwarn">${esc(t('mail_covered_by', [p.coveredBy]))}</div>` : ''}
      <div><b>${esc(p.name)}</b> <span class="muted">${esc(p.via ? t('mail_via', [p.via]) : p.senders.join(', '))}</span></div>
      <div class="muted">${esc(t('mail_prop_counts', [String(p.candidates), String(p.total)]))}</div>
      <div class="msub">${esc(t('mail_subject_templates'))}</div>
      ${p.templates.map((tp, j) => `<label class="mtpl"><input type="checkbox" data-tpl="${j}" ${tp.suggested ? 'checked' : ''}/> <code>${esc(tp.readable)}</code> <span class="muted">(${tp.count})</span></label>`).join('')}
      <div class="toolbar"><select data-cat>${CATS.map((c) => `<option value="${c}">${esc(t('cat_' + c) || c)}</option>`).join('')}</select>
      <button class="primary" data-prop-create="${i}">${esc(t('mail_create_source'))}</button><button data-prop-dismiss="${i}">${esc(t('mail_ignore_sender'))}</button></div></div>`;
  const propHtml = shown.map((p) => card(p, props.indexOf(p))).join('')
    + (covered.length ? `<details class="mcovered"><summary>${esc(t('mail_covered_heading', [String(covered.length)]))}</summary>${covered.map((p) => card(p, props.indexOf(p))).join('')}</details>` : '');

  const srcHtml = derived.map(({ ds, adapter }) => {
    const mine = Object.values(idx).filter((e) => e && !e.gone && ruleMatches(adapter.rule, e));
    const contracts = ds.contracts || [];
    const toAssign = mine.filter((e) => !e.contract || !contracts.some((c) => c.id === e.contract));
    const drift = driftTemplates(idx, adapter.rule);
    return `<div class="msrc" data-ds="${esc(ds.id)}"><div><b>${esc(adapter.name)}</b> <span class="muted">${esc(t('mail_from_email'))} · ${esc(adapter.rule.senders.join(', '))}</span></div>
      <div class="muted">${esc(t('mail_src_counts', [String(mine.length), String(contracts.length)]))}</div>
      ${contracts.length ? `<div class="msub">${esc(t('mail_contracts'))}</div>` + contracts.map((c) => `<label class="mctr">${esc((c.aliases || [c.id]).slice(0, 2).join(' · '))}${c.lineage ? ` <span class="muted">(${esc(c.lineage.join(' → '))})</span>` : ''}<input data-ctr="${esc(c.id)}" value="${esc(c.label || c.id)}"/></label>`).join('') : ''}
      ${toAssign.length ? `<div class="msub">${esc(t('mail_to_assign'))} (${toAssign.length})</div>` + toAssign.slice(0, 20).map((e) => `<div class="massign">${esc(e.date || '')} · ${esc(e.subject)}${e.amount != null ? ' · ' + esc(String(e.amount)) + ' ' + esc(e.currency || '') : ''}
        <select data-assign="${esc(e.id)}"><option value="">—</option>${contracts.map((c) => `<option value="${esc(c.id)}">${esc(c.label || c.id)}</option>`).join('')}</select></div>`).join('') : ''}
      ${drift.length ? `<div class="msub">${esc(t('mail_new_templates'))}</div>` + drift.map((tp) => `<div class="mtpl"><code>${esc(tp.readable)}</code> (${tp.count}) <button data-drift-accept="${esc(tp.re)}">${esc(t('mail_accept'))}</button><button data-drift-reject="${esc(tp.re)}">${esc(t('mail_reject'))}</button></div>`).join('') : ''}
    </div>`;
  }).join('');

  root.innerHTML = `${boxes || `<p class="muted">${esc(t('mail_none'))}</p>`}<div class="toolbar">${connect}</div>
    <div class="subhead">${esc(t('mail_proposals'))}</div>${propHtml || `<p class="muted">${esc(t(cols.length ? 'mail_no_proposals' : 'mail_connect_first'))}</p>`}
    ${open.length > shown.length ? `<button data-prop-all>${esc(t('mail_show_all', [String(open.length)]))}</button>` : ''}
    <div class="subhead">${esc(t('mail_sources'))}</div>${srcHtml || `<p class="muted">${esc(t('mail_no_sources'))}</p>`}`;

  const rerender = () => renderMailboxes(root);
  const all = root.querySelector('[data-prop-all]'); if (all) all.onclick = () => { SHOW_ALL = true; rerender(); };
  const turnOn = async (def, id) => {
    if (!(await requestCapturePermissions(def))) return; // user gesture: the host permission for the webmail
    await registerCapture(def);
    await saveConfig(activateBox(await getConfig(), { id, def: def.id }));
    rerender();
  };
  root.querySelectorAll('[data-mail-connect]').forEach((b) => { b.onclick = () => turnOn(collectionDef(b.dataset.mailConnect)); });
  root.querySelectorAll('[data-mail-activate]').forEach((b) => { b.onclick = () => turnOn(collectionDef(cols.find((c) => c.id === b.dataset.mailActivate).def), b.dataset.mailActivate); });
  root.querySelectorAll('[data-mail-remove]').forEach((b) => { b.onclick = async () => {
    const before = await getConfig();
    const col = (before.collections || []).find((c) => c.id === b.dataset.mailRemove);
    const c2 = removeBox(before, b.dataset.mailRemove);
    await saveConfig(c2);
    if (col && !c2.collections.some((c) => c.def === col.def && c.enabled !== false)) await unregisterCapture(col.def);
    await chrome.storage.local.remove('habeas:collection:' + b.dataset.mailRemove); // the local index only; the mail is untouched
    rerender();
  }; });
  showProgress(root, (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY]); // a search already running when the page opens
  root.querySelectorAll('[data-mail-index]').forEach((b) => { b.onclick = async () => {
    b.disabled = true; b.textContent = t('mail_searching');
    const r = await chrome.runtime.sendMessage({ type: 'habeas:collection-index', id: b.dataset.mailIndex }).catch(() => null);
    const why = searchOutcome(r, t);
    if (why) alertBox(root, why);
    rerender();
  }; });
  root.querySelectorAll('[data-prop-create]').forEach((b) => { b.onclick = async () => {
    const p = props[Number(b.dataset.propCreate)];
    const card = b.closest('.mprop');
    const ticks = [...card.querySelectorAll('[data-tpl]')];
    const accepted = ticks.filter((x) => x.checked).map((x) => p.templates[Number(x.dataset.tpl)].re);
    const rejected = ticks.filter((x) => !x.checked).map((x) => p.templates[Number(x.dataset.tpl)].re);
    if (!accepted.length) return;
    const rule = ruleFromChoice(p, { accepted, rejected });
    let id = 'mail-' + slug(p.name); const ads = await getAdapters(); let n = 2; while (ads[id]) id = 'mail-' + slug(p.name) + '-' + n++;
    const adapter = derivedSource({ id, name: p.name, service: p.senders[0], rule, categories: [card.querySelector('[data-cat]').value] });
    await saveSource(adapter);
    await createDerivedDs(adapter);
    rerender();
  }; });
  root.querySelectorAll('[data-prop-dismiss]').forEach((b) => { b.onclick = async () => {
    const p = props[Number(b.dataset.propDismiss)];
    const c2 = await getConfig(); c2.mailDismissed = [...new Set([...(c2.mailDismissed || []), ...p.senders])]; await saveConfig(c2);
    rerender();
  }; });
  root.querySelectorAll('[data-ctr]').forEach((inp) => { inp.onchange = async () => {
    const dsId = inp.closest('[data-ds]').dataset.ds;
    const c2 = await getConfig(); const ds = c2.datasources.find((d) => d.id === dsId); if (!ds) return;
    ds.contracts = (ds.contracts || []).map((c) => (c.id === inp.dataset.ctr ? { ...c, label: inp.value.trim() || c.id } : c));
    ds.groupLabels = (ds.groups || []).map((id) => { const c = ds.contracts.find((x) => x.id === id); return c ? c.label : id; });
    await saveConfig(c2);
    chrome.runtime.sendMessage({ type: 'habeas:derived-refresh' }).catch(() => {});
  }; });
  root.querySelectorAll('[data-assign]').forEach((sel) => { sel.onchange = async () => {
    if (!sel.value) return;
    const dsId = sel.closest('[data-ds]').dataset.ds;
    const c2 = await getConfig(); const ds = c2.datasources.find((d) => d.id === dsId); if (!ds) return;
    for (const col of c2.collections || []) {
      const ix = await getIndex(col.id);
      if (!ix[sel.dataset.assign]) continue;
      const r = assignEntry(ix, ds.contracts || [], sel.dataset.assign, sel.value);
      await saveIndex(col.id, r.index);
      ds.contracts = r.contracts;
    }
    await saveConfig(c2);
    await chrome.runtime.sendMessage({ type: 'habeas:derived-refresh' }).catch(() => null);
    rerender();
  }; });
  const editRule = async (dsId, fn) => {
    const c2 = await getConfig(); const ds = c2.datasources.find((d) => d.id === dsId); const ads = await getAdapters(); const a = ds && ads[ds.adapter];
    if (!a) return;
    const rule = fn({ ...a.rule, subjects: [...(a.rule.subjects || [])], rejected: [...(a.rule.rejected || [])] });
    // A changed rule is a changed behaviour: a new version, never the same one reused.
    await saveSource({ ...a, rule, version: new Date().toISOString().slice(0, 10) + '.' + Date.now().toString(36) });
    await chrome.runtime.sendMessage({ type: 'habeas:derived-refresh' }).catch(() => null);
    rerender();
  };
  root.querySelectorAll('[data-drift-accept]').forEach((b) => { b.onclick = () => editRule(b.closest('[data-ds]').dataset.ds, (r) => ({ ...r, subjects: [...r.subjects, b.dataset.driftAccept] })); });
  root.querySelectorAll('[data-drift-reject]').forEach((b) => { b.onclick = () => editRule(b.closest('[data-ds]').dataset.ds, (r) => ({ ...r, rejected: [...r.rejected, b.dataset.driftReject] })); });
}

// A confirmed provider: discover its contracts in the index, enable it as a datasource with every contract
// selected and named by its own label, write the assignments into the indexes, then list it into the store.
async function createDerivedDs(adapter) {
  const cfg = await getConfig();
  const cols = cfg.collections || [];
  const idxs = {}; const mine = [];
  for (const c of cols) { idxs[c.id] = await getIndex(c.id); for (const e of Object.values(idxs[c.id])) if (e && !e.gone && ruleMatches(adapter.rule, e)) mine.push(e); }
  const found = discoverContracts(mine);
  const { ds, assign } = mergeDerivedDs((cfg.datasources || []).find((d) => d.id === adapter.id), adapter, found);
  for (const c of cols) await saveIndex(c.id, applyContracts(idxs[c.id], { assign }));
  await upsert('datasources', ds);
  await chrome.runtime.sendMessage({ type: 'habeas:derived-refresh' }).catch(() => null);
}

function alertBox(root, text) {
  const p = document.createElement('p'); p.className = 'note'; p.textContent = text;
  root.prepend(p);
}

// Live progress of a running search, written by the background (lib/mailprogress.js). A stale entry (a run cut
// short by a reload) is ignored after a minute without news.
const lang = () => { try { return chrome.i18n.getUILanguage(); } catch (e) { return undefined; } };
function showProgress(root, p) {
  root.querySelectorAll('[data-mprog]').forEach((el) => { el.textContent = ''; });
  if (!p || !p.id || Date.now() - (p.at || 0) > 60000) return;
  const el = root.querySelector(`[data-mprog="${CSS.escape(p.id)}"]`);
  if (el) el.textContent = progressMessage(p, t, lang());
  const b = root.querySelector(`[data-mail-index="${CSS.escape(p.id)}"]`);
  if (b) { b.disabled = true; b.textContent = t('mail_searching'); }
}
let watching = null;
export function watchMailProgress(root) {
  if (watching || !root) return;
  watching = (changes, area) => { if (area === 'local' && PROGRESS_KEY in changes) showProgress(root, changes[PROGRESS_KEY].newValue); };
  chrome.storage.onChanged.addListener(watching);
}
