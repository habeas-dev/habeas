import { chrome } from '../lib/ext.js';
import { applyI18n, t } from '../lib/i18n.js';
import { upsert, getConfig } from '../lib/config.js';
import { getAdapters } from '../adapters/index.js';
import { addGrant, getGrant, grantUsableBy, updateGrant } from '../lib/grants.js';
import { appendLog } from '../lib/state.js';
import { sinkIdForOrigin, originHost } from '../lib/exthooks.js';
import { secureSinkHeaders } from '../lib/sinkheaders.js';

const $ = (s) => document.querySelector(s);
const reqId = new URLSearchParams(location.search).get('req');

async function init() {
  applyI18n();
  const o = await chrome.storage.session.get('extreq:' + reqId);
  const req = o['extreq:' + reqId];
  if (!req) { $('#status').textContent = t('authz_expired'); $('#allow').disabled = true; return; }
  $('#origin').textContent = req.origin;
  if (req.kind === 'list-sources') {
    // Consent to reveal WHICH sources are enabled (public metadata only) — no source/dest/scope to show.
    $('#intro').textContent = t('authz_ls_intro');
    $('#note').textContent = t('authz_ls_note');
    for (const id of ['row-source', 'row-dest', 'row-name', 'row-scope']) { const el = document.getElementById(id); if (el) el.hidden = true; }
    $('#deny').onclick = () => resolve(false, req);
    $('#allow').onclick = () => resolve(true, req);
    return;
  }
  if (req.kind === 'register-sink') {
    // Consent to become a DESTINATION only — no source, no scope, no pull capability. Show the
    // destination URL + its editable name; the user routes sources to it later, from Settings.
    $('#intro').textContent = t('authz_sink_intro');
    $('#note').textContent = t('authz_sink_note');
    $('#dest').textContent = req.sink.url;
    $('#namein').value = (req.sink && req.sink.name) || originHost(req.origin);
    for (const id of ['row-source', 'row-scope']) { const el = document.getElementById(id); if (el) el.hidden = true; }
    $('#deny').onclick = () => resolve(false, req);
    $('#allow').onclick = () => resolve(true, req);
    return;
  }
  if (req.kind === 'query') {
    // Consent to SEARCH-and-return-picks: the site may ask Habeas to search the user's documents; results
    // are shown in Habeas's own window and only the ones the USER picks get routed to this destination.
    // No source is named (a query spans the enabled sources) and no scope, so those rows stay hidden.
    // With `details`, also the facts of what the user links; `grantId` widens a permission already given.
    $('#intro').textContent = t(req.details ? 'authz_query_details_intro' : 'authz_query_intro');
    $('#note').textContent = t(req.details ? 'authz_query_details_note' : 'authz_query_note');
    if (req.grantId) $('#row-name').hidden = true;
    $('#dest').textContent = req.sink.url;
    $('#namein').value = (req.sink && req.sink.name) || originHost(req.origin);
    for (const id of ['row-source', 'row-scope']) { const el = document.getElementById(id); if (el) el.hidden = true; }
    $('#deny').onclick = () => resolve(false, req);
    $('#allow').onclick = () => resolve(true, req);
    return;
  }
  const adapters = await getAdapters();
  const adapter = adapters[req.source];
  $('#source').textContent = (adapter && adapter.name) || req.source;
  $('#dest').textContent = req.sink.url;
  // The destination's visible name — prefilled with the site's proposal (or its host) and EDITABLE before approving.
  $('#namein').value = (req.sink && req.sink.name) || originHost(req.origin);
  $('#scope').textContent = req.filter && req.filter.categories && req.filter.categories.length ? req.filter.categories.join(', ') : t('authz_scope_all');
  $('#deny').onclick = () => resolve(false, req);
  $('#allow').onclick = () => resolve(true, req, adapter);
}

async function resolve(allow, req, adapter) {
  const cleanup = () => chrome.storage.session.remove(['extreq:' + reqId, 'extls:' + req.origin, 'extq:' + req.origin]);
  if (!allow) {
    await appendLog({ kind: req.kind === 'list-sources' ? 'authz-listsources' : (req.kind === 'register-sink' ? 'authz-sink' : 'authz'), origin: req.origin, source: req.source, status: 'denied' });
    await cleanup();
    $('#status').textContent = t('authz_denied'); disable();
    setTimeout(() => window.close(), 800);
    return;
  }
  if (req.kind === 'register-sink') {
    // Register the destination ONLY: upsert the origin-bound sink, no route and no grant. The user
    // wires sources to it from Settings afterwards. Re-registration keeps a previously-paired token
    // when the site omits headers (same rule as a re-proposal).
    const sinkId = sinkIdForOrigin(req.origin);
    const editedName = (($('#namein') && $('#namein').value) || '').trim();
    const sink = { id: sinkId, name: editedName || originHost(req.origin), type: 'http', url: req.sink.url };
    if (req.sink.headers) sink.headers = req.sink.headers;
    else {
      const cfg = await getConfig();
      const prev = (cfg.sinks || []).find((s) => s.id === sinkId);
      if (prev && prev.headersRef) sink.headersRef = prev.headersRef;
      else if (prev && prev.headers) sink.headers = prev.headers;
    }
    await upsert('sinks', await secureSinkHeaders(sink));
    await appendLog({ kind: 'authz-sink', origin: req.origin, sink: originHost(req.origin), status: 'granted' });
    await cleanup();
    $('#status').textContent = t('authz_granted'); disable();
    setTimeout(() => window.close(), 900);
    return;
  }
  if (req.kind === 'list-sources') {
    // A capability grant to see the enabled-source list — origin only, no route/sink/datasource.
    await addGrant({ id: 'g_' + crypto.randomUUID(), origin: req.origin, kind: 'list-sources', createdAt: new Date().toISOString(), lastUsedAt: null });
    await appendLog({ kind: 'authz-listsources', origin: req.origin, status: 'granted' });
    await cleanup();
    $('#status').textContent = t('authz_granted'); disable();
    setTimeout(() => window.close(), 900);
    return;
  }
  if (req.kind === 'query' && req.grantId) { // the destination stays exactly as it is
    const g = await getGrant(req.grantId), ok = grantUsableBy(g, req.origin);
    if (ok) await updateGrant(g.id, { details: true });
    await appendLog({ kind: 'authz-query', origin: req.origin, sink: originHost(req.origin), status: ok ? 'granted' : 'denied' });
    await cleanup();
    $('#status').textContent = t(ok ? 'authz_granted' : 'authz_denied'); disable();
    setTimeout(() => window.close(), 900);
    return;
  }
  if (req.kind === 'query') {
    // Register the origin-bound destination (so the user's picks have somewhere to go) AND mint the
    // query capability grant. One consent covers both: search-and-return-picks needs a place to return to.
    const sinkId = sinkIdForOrigin(req.origin);
    const editedName = (($('#namein') && $('#namein').value) || '').trim();
    const sink = { id: sinkId, name: editedName || originHost(req.origin), type: 'http', url: req.sink.url };
    if (req.sink.headers) sink.headers = req.sink.headers;
    else {
      // Re-approval WITHOUT headers keeps a previously-paired credential (same rule as re-proposal).
      const cfg = await getConfig();
      const prev = (cfg.sinks || []).find((s) => s.id === sinkId);
      if (prev && prev.headersRef) sink.headersRef = prev.headersRef;
      else if (prev && prev.headers) sink.headers = prev.headers;
    }
    await upsert('sinks', await secureSinkHeaders(sink));
    await addGrant({ id: 'g_' + crypto.randomUUID(), origin: req.origin, kind: 'query', sinkId, ...(req.details ? { details: true } : {}), createdAt: new Date().toISOString(), lastUsedAt: null });
    await appendLog({ kind: 'authz-query', origin: req.origin, sink: originHost(req.origin), status: 'granted' });
    await cleanup();
    $('#status').textContent = t('authz_granted'); disable();
    setTimeout(() => window.close(), 900);
    return;
  }
  if (!adapter) { $('#status').textContent = t('authz_unknown_source'); return; }
  const sinkId = sinkIdForOrigin(req.origin);
  // Give the auto-created destination a friendly, visible name: whatever the user left in the editable name field
  // (prefilled with the site's proposal or its host), never a bare "ext-…" id.
  const editedName = (($('#namein') && $('#namein').value) || '').trim();
  const sink = { id: sinkId, name: editedName || originHost(req.origin), type: 'http', url: req.sink.url };
  if (req.sink.headers) sink.headers = req.sink.headers;
  else {
    // Re-proposal WITHOUT headers keeps the already-paired credential: a consumer cannot re-read
    // its pairing token (it only ever sees it once), so absence means "don't change it" — otherwise
    // connecting a second source would silently wipe the sink's stored token.
    const cfg = await getConfig();
    const prev = (cfg.sinks || []).find((s) => s.id === sinkId);
    if (prev && prev.headersRef) sink.headersRef = prev.headersRef;
    else if (prev && prev.headers) sink.headers = prev.headers;
  }
  if (req.filter && req.filter.categories && req.filter.categories.length) sink.accepts = { categories: req.filter.categories };
  // Pairing-token headers go to the encrypted secrets store (headersRef), never plaintext config.
  await upsert('sinks', await secureSinkHeaders(sink));
  // MERGE with an existing datasource — upsert replaces the whole object, which used to wipe the
  // user's saved state (account selection ds.groups/groupLabels, brandDomain, groups cache…).
  {
    const cfgDs = await getConfig();
    const prevDs = (cfgDs.datasources || []).find((d) => d.id === req.source);
    await upsert('datasources', { options: {}, ...(prevDs || {}), id: req.source, adapter: req.source, enabled: true });
  }
  await upsert('routes', { id: req.source + '->' + sinkId, datasource: req.source, sink: sinkId, mode: 'external' });
  const grant = { id: 'g_' + crypto.randomUUID(), origin: req.origin, datasourceId: req.source, sinkId, filter: req.filter || null, createdAt: new Date().toISOString(), lastUsedAt: null };
  await addGrant(grant);
  await appendLog({ kind: 'authz', origin: req.origin, source: req.source, sink: originHost(req.origin), status: 'granted' });
  await chrome.storage.session.remove('extreq:' + reqId);
  $('#status').textContent = t('authz_granted'); disable();
  setTimeout(() => window.close(), 900);
}

function disable() { $('#allow').disabled = true; $('#deny').disabled = true; }

init();
