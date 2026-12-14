// Persistent ACCOUNT FILTER for grouped sources (a bank with many accounts/cards). Unlike grouppicker
// (a transient "which account, this time?" choice), this lets the user pick — and SAVE — which accounts
// are offered at all. The saved allow-list (datasource.groups) is then enforced everywhere data is offered:
// listing, auto and sweep only ever touch the chosen accounts. Returns the selected id array, or null on cancel.
import { nounKey } from '../lib/groupnoun.js';
import { listGroups } from '../runtime/inventory.js';
import { t } from '../lib/i18n.js';
import { esc } from '../lib/esc.js';

// Generic across grouped sources: ING exposes `iban`, WiZink `mask`, CaixaBank `card` — show whichever,
// masked to its last 4, plus the account type when present. Falls back to the raw id so a label is never empty.
const last4 = (s) => (String(s || '').match(/(\w{4})\s*$/) || [, ''])[1];
const accLabel = (g) => {
  const m = g.iban || g.mask || g.card || g.cardMask || g.alias;
  return [g.name || g.alias, m ? '· …' + last4(m) : '', g.type ? '· ' + String(g.type).toLowerCase().replace(/_/g, ' ') : '']
    .filter(Boolean).join(' ').trim() || String(g.id || '');
};

// Show the checklist. `current` = the saved allow-list (array of ids), or null/undefined = "all offered"
// (every box checked by default). Only accounts that have an id (are actually listable) are shown.
// `gAdapters` is one grouped adapter OR an ARRAY of them — a multi-stream source keeps its accounts in
// SEVERAL streams (Raisin: the current account in tams, savings + deposits in dbff), so enumerate every
// grouped stream and merge by id. A single stream failing (e.g. one product type) doesn't kill the picker.
// opts.retired: labels of accounts the site no longer lists (a re-issued card's predecessor). Shown below the
// checklist so the user knows their history is still there; nothing to tick, there is nothing left to list.
// The returned array also carries `.offered` (every account shown), so the caller can record what was unchecked.
export async function manageAccounts(gAdapters, auth, net, current, opts = {}) {
  const adapters = (Array.isArray(gAdapters) ? gAdapters : [gAdapters]).filter((a) => a && a.api && a.api.groups);
  if (!adapters.length) return null;
  const byId = new Map(); let lastErr = null;
  for (const ga of adapters) {
    try { for (const g of (await listGroups(ga, auth, net)).filter((g) => g.id != null && g.id !== '')) { const k = String(g.id); if (!byId.has(k)) byId.set(k, g); } }
    catch (e) { lastErr = e; }
  }
  const groups = [...byId.values()];
  if (!groups.length) { if (lastErr) throw lastErr; return null; }
  const checked = (id) => (current == null ? true : current.map(String).includes(String(id)));
  return await new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:10000';
    const box = document.createElement('div'); box.className = 'card'; box.style.cssText = 'min-width:320px;max-width:92%;max-height:82vh;overflow:auto;margin:16px';
    const h = document.createElement('h3'); h.textContent = t(nounKey('accounts_pick_title', gAdapters));
    const p = document.createElement('p'); p.className = 'muted'; p.style.margin = '4px 0 10px'; p.textContent = t(nounKey('accounts_pick_sub', gAdapters));
    const list = document.createElement('div');
    list.innerHTML = groups.map((g) => `<label style="display:flex;align-items:center;gap:8px;padding:5px 2px"><input type="checkbox" value="${esc(String(g.id))}" ${checked(g.id) ? 'checked' : ''}><span>${esc(accLabel(g))}</span></label>`).join('');
    const quick = document.createElement('div'); quick.className = 'row'; quick.style.cssText = 'gap:8px;margin:6px 0';
    const bAll = document.createElement('button'); bAll.textContent = t('sel_all');
    const bNone = document.createElement('button'); bNone.textContent = t('sel_none');
    const setAll = (v) => list.querySelectorAll('input').forEach((c) => { c.checked = v; });
    bAll.onclick = () => setAll(true); bNone.onclick = () => setAll(false);
    quick.append(bAll, bNone);
    const row = document.createElement('div'); row.className = 'row'; row.style.cssText = 'margin-top:12px;gap:8px;justify-content:flex-end';
    const cancel = document.createElement('button'); cancel.textContent = t('cancel');
    const ok = document.createElement('button'); ok.className = 'primary'; ok.textContent = t('save');
    const done = (v) => { ov.remove(); resolve(v); };
    cancel.onclick = () => done(null);
    // Return the selected GROUP OBJECTS (not just ids) so the caller can persist both the ids (for listing)
    // and each account's label (for filtering what's shown from the store).
    ok.onclick = () => { const ids = new Set([...list.querySelectorAll('input:checked')].map((c) => c.value)); const sel = groups.filter((g) => ids.has(String(g.id))); sel.offered = groups; done(sel); };
    ov.onclick = (e) => { if (e.target === ov) done(null); };
    const retired = (opts.retired || []).filter(Boolean);
    const gone = document.createElement('div');
    if (retired.length) {
      gone.className = 'muted'; gone.style.cssText = 'margin-top:10px;font-size:.9em';
      gone.innerHTML = `<div>${esc(t('accounts_retired_head'))}</div>` + retired.map((l) => `<div style="padding:3px 2px">· ${esc(l)}</div>`).join('');
    }
    row.append(cancel, ok); box.append(h, p, quick, list, gone, row); ov.append(box); document.body.append(ov);
  });
}
