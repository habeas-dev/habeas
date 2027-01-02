// The testbench channel (testbench/README.md): a page served on localhost drives Habeas's internals so a fix can
// be reproduced and checked in the real browser, by a person or by an assistant driving it. Three locks, all
// required: an UNPACKED install (a store install never answers), the switch in Settings → Advanced (off by
// default), and a LOCAL origin (taken from the message's sender, never from its body).
// Answers carry no session values and no files: header names, counts, sizes, hashes, the activity log.
// Every browser piece is injected, so the commands are tested against fakes.

export const TESTBENCH_KEY = 'habeas:testbench';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const STALE = 'habeas-testbench-stale';

export function isLocalOrigin(origin) {
  try { const u = new URL(String(origin)); return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL_HOSTS.has(u.hostname); }
  catch (e) { return false; }
}

export function testbenchAllowed({ installType, enabled, origin } = {}) {
  return installType === 'development' && enabled === true && isLocalOrigin(origin);
}

const hostOf = (s) => String(s || '').replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '').replace(/^\*\./, '');
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// deps: version, installType, getLog(), getConfig(), collectionDef(provider), sessionAll(), sessionRemove(keys),
// sessionSet(obj), webmails (definition ids), registrableDomain(host), hasSession(def, auth), loadAuth(def), getRecords(dsId),
// runMarker(), runningRoutes(), siteTabs(dsId), syncSource(dsId), recover(dsId),
// fetchFromMailbox(record, {refreshSession}), refreshSession(def, trace) → bool, reload(), later(fn).
// Kinds of failure and how many: the messages themselves may carry a path of the archive.
const reasonsOf = (why) => (why || []).reduce((o, m) => { const k = (/timed out/.test(m) && 'timeout') || (/\b([45]\d\d)\b/.exec(m) || [])[1] || (/came back empty/.test(m) && 'empty') || 'other'; o[k] = (o[k] || 0) + 1; return o; }, {});
// Newest first. No ids, no query strings, nothing of what the page answered.
const maskIds = (v) => String(v || '').replace(/[0-9a-f]{8}-[0-9a-f-]{13,}|\d[\d-]{6,}/gi, '[id]').replace(/\S+@\S+/g, '[id]');
export function failuresOf(diag) {
  return ((diag && diag.entries) || []).map((e) => {
    let where = ''; try { const u = new URL(e.url); where = u.host + maskIds(u.pathname); } catch (x) {}
    const msg = String(e.message || ''), http = /^[a-z ]+ \d{3}\b/i.exec(msg);
    return { at: String(e.at || '').slice(0, 19), phase: e.phase || '', method: e.method || '', where, status: e.status ?? null, error: http ? http[0] : maskIds(msg.split(/[<?]/)[0]).trim().slice(0, 120) };
  }).reverse();
}

export function makeTestbench(deps) {
  const fail = (error, extra) => ({ ok: false, error, ...extra });

  async function collectionOf(id) {
    const cfg = await deps.getConfig();
    const col = (cfg.collections || []).find((c) => c.id === id);
    // A configured mailbox names its webmail definition in `def`; a webmail may also be named directly ('gmail'),
    // which is all opening a document needs — the record carries its webmail, not the mailbox.
    const def = col ? deps.collectionDef(col.def) : deps.collectionDef(id);
    return def ? { col: col || null, def } : null;
  }
  // The storage.session keys holding this webmail's capture: every host sharing its registrable domain.
  async function sessionKeys(def) {
    const doms = new Set([def.api && def.api.host, ...(def.match || [])].map((h) => deps.registrableDomain(hostOf(h))).filter(Boolean));
    const all = await deps.sessionAll();
    return { all, keys: Object.keys(all).filter((k) => k.startsWith('auth:') && doms.has(deps.registrableDomain(hostOf(k.slice(5))))) };
  }
  const replayed = (def) => (def.auth && def.auth.replayHeaders) || [];

  const commands = {
    ping: async () => ({ ok: true, version: deps.version, installType: deps.installType }),

    log: async ({ kind, limit = 20 } = {}) => {
      const log = await deps.getLog();
      return { ok: true, entries: log.filter((e) => !kind || e.kind === kind).slice(0, Math.max(1, Math.min(100, limit))) };
    },

    datasources: async () => {
      const cfg = await deps.getConfig();
      return { ok: true, datasources: (cfg.datasources || []).map((d) => ({ id: d.id, adapter: d.adapter, name: d.name || '' })) };
    },

    collections: async () => {
      const cfg = await deps.getConfig();
      const out = [];
      for (const c of cfg.collections || []) {
        const def = deps.collectionDef(c.def);
        if (!def) { out.push({ id: c.id, provider: c.def, enabled: !!c.enabled, session: false, present: [], missing: [] }); continue; }
        const auth = await deps.loadAuth(def);
        const merged = (auth && auth.merged) || {};
        const present = replayed(def).filter((h) => merged[h]);
        out.push({ id: c.id, provider: c.def, enabled: c.enabled !== false, session: !!deps.hasSession(def, auth), present, missing: replayed(def).filter((h) => !merged[h]) });
      }
      const webmails = [];
      for (const id of deps.webmails || []) {
        const def = deps.collectionDef(id); if (!def) continue;
        const auth = await deps.loadAuth(def);
        const merged = (auth && auth.merged) || {};
        webmails.push({ id, session: !!deps.hasSession(def, auth), present: replayed(def).filter((h) => merged[h]), missing: replayed(def).filter((h) => !merged[h]) });
      }
      return { ok: true, collections: out, webmails };
    },

    'forget-session': async ({ collection } = {}) => {
      const f = await collectionOf(collection);
      if (!f) return fail('unknown collection');
      const { keys } = await sessionKeys(f.def);
      await deps.sessionRemove(keys);
      return { ok: true, removed: keys.length };
    },

    'stale-session': async ({ collection } = {}) => {
      const f = await collectionOf(collection);
      if (!f) return fail('unknown collection');
      const { all, keys } = await sessionKeys(f.def);
      const names = replayed(f.def);
      const spoil = (o) => { const r = { ...(o || {}) }; for (const h of names) if (h in r) r[h] = STALE; return r; };
      const patch = {};
      let spoiled = 0;
      for (const k of keys) {
        const a = all[k] || {};
        const byPath = {};
        for (const [p, h] of Object.entries(a.byPath || {})) byPath[p] = spoil(h);
        patch[k] = { ...a, merged: spoil(a.merged), byPath };
        spoiled += names.filter((h) => a.merged && h in a.merged).length;
      }
      await deps.sessionSet(patch);
      return { ok: true, keys: keys.length, spoiled };
    },

    contracts: async ({ datasource } = {}) => {
      const ds = ((await deps.getConfig()).datasources || []).find((d) => d.id === datasource);
      if (!ds) return fail('unknown datasource');
      return { ok: true, contracts: (ds.contracts || []).map((c) => ({ id: c.id, label: c.label, aliases: c.aliases || [], count: c.count })) };
    },

    records: async ({ datasource, limit = 10, mail = false } = {}) => {
      if (!datasource) return fail('datasource required');
      let recs = await deps.getRecords(datasource);
      if (mail) recs = recs.filter((r) => r && r.extra && r.extra.mailbox && r.extra.messageId && r.extra.attachment);
      return { ok: true, total: recs.length, named: recs.filter((r) => r && Array.isArray(r.items) && r.items.length).length, records: recs.slice(0, Math.max(1, Math.min(100, limit))).map((r) => ({ id: r.internalId, date: r.date })) };
    },

    'open-mail-pdf': async ({ datasource, id, via } = {}) => {
      if (!datasource || !id) return fail('datasource and id required');
      const rec = (await deps.getRecords(datasource)).find((r) => r && r.internalId === id);
      if (!rec) return fail('no such record');
      const renewals = [];
      const refreshSession = (def) => deps.refreshSession(def, (t) => renewals.push(t));
      const t0 = Date.now();
      try {
        const res = await deps.fetchFromMailbox(rec, { refreshSession, ...(via ? { via } : {}) }); // via: 'extension' probes fetching the file from the extension
        const buf = await res.blob.arrayBuffer();
        const head = new TextDecoder().decode(new Uint8Array(buf).slice(0, 5));
        const sha = hex(await crypto.subtle.digest('SHA-256', buf)).slice(0, 16);
        return { ok: true, pdf: head === '%PDF-', bytes: buf.byteLength, sha256: sha, ms: Date.now() - t0, renewals };
      } catch (e) {
        return fail(String((e && e.message) || e), { code: (e && e.code) || 'error', ...(e && e.detail ? { detail: e.detail } : {}), ms: Date.now() - t0, renewals });
      }
    },

    'mail-session': async ({ collection } = {}) => {
      const f = await collectionOf(collection);
      if (!f) return fail('unknown collection');
      let trace = null;
      const ok = await deps.refreshSession(f.def, (t) => { trace = t; });
      return { ok: !!ok, trace };
    },

    index: async ({ collection } = {}) => {
      if (!deps.indexCollection) return fail('not available');
      try { const r = await deps.indexCollection(collection); return { ok: r && r.status === 'ok', ...r }; }
      catch (e) { return fail(String((e && e.message) || e), { stack: String((e && e.stack) || '').split('\n').slice(0, 6).join('\n') }); }
    },

    // What a source is doing right now: the run in flight and its phase, each route's waits, and every tab its
    // requests could go through (host and path only — a query string can carry a token).
    // Times the archive search behind «what is this?». Counts and times only, never what was found.
    search: async (query = {}) => {
      const t0 = Date.now(); let firstResultMs = null;
      const r = await deps.search(query, (u) => { if (firstResultMs == null && u.candidates.length) firstResultMs = Date.now() - t0; });
      return { ok: true, ms: Date.now() - t0, firstResultMs, sources: r.total, found: r.candidates.length, failed: r.failed.length, reasons: reasonsOf(r.why) };
    },

    // The requests of a source that failed lately: which step, which status, where.
    failures: async ({ datasource } = {}) => {
      if (!datasource) return fail('datasource required');
      return { ok: true, failures: failuresOf(await deps.readDiag(datasource)) };
    },

    runs: async ({ datasource } = {}) => {
      const cfg = await deps.getConfig();
      if (!(cfg.datasources || []).some((d) => d.id === datasource)) return fail('unknown datasource');
      const all = await deps.sessionAll();
      const live = deps.runningRoutes ? deps.runningRoutes() : [];
      const routes = (cfg.routes || []).filter((r) => r.datasource === datasource).map((r) => ({
        id: r.id, sink: r.sink, mode: r.mode, running: live.includes(r.id), last: all['autoLast:' + r.id] || null, cooldown: all['autoCd:' + r.id] || null,
      }));
      const at = (url) => { try { const u = new URL(url); return u.host + u.pathname; } catch (e) { return ''; } };
      const tabs = (await deps.siteTabs(datasource)).map((t) => ({ id: t.id, at: at(t.url), status: t.status, active: !!t.active, discarded: !!t.discarded }));
      return { ok: true, run: (await deps.runMarker()) || null, routes, tabs };
    },

    sync: async ({ datasource } = {}) => {
      if (!((await deps.getConfig()).datasources || []).some((d) => d.id === datasource)) return fail('unknown datasource');
      const r = (await deps.syncSource(datasource)) || {};
      return { ok: r.status === 'done', ...r };
    },

    // The same as "Recover data from destination" in the Archive. The browser side runs it; ask `records` for the outcome.
    recover: async ({ datasource } = {}) => {
      if (!((await deps.getConfig()).datasources || []).some((d) => d.id === datasource)) return fail('unknown datasource');
      const t0 = Date.now();
      return { ok: true, recovered: await deps.recover(datasource), ms: Date.now() - t0 };
    },

    reload: async () => { deps.later(() => deps.reload()); return { ok: true }; },
  };

  return async function run(cmd, args) {
    const fn = Object.prototype.hasOwnProperty.call(commands, cmd) ? commands[cmd] : null;
    if (!fn) return fail('unknown command: ' + String(cmd));
    try { return await fn(args || {}); }
    catch (e) { return fail(String((e && e.message) || e)); }
  };
}
