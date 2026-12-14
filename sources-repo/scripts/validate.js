// Adapter validation — pure, zero-dependency. Two jobs:
//   1. Structural validation: an adapter is DATA (no functions / no code), with the fields the
//      runtime needs. Mirrors adapters/schema/adapter.schema.json.
//   2. The security guard: every host an adapter touches (the site it matches, the API host it
//      replays the captured session to) must share ONE registrable domain (eTLD+1) — unless the
//      adapter declares an explicit `crossDomainHosts` allowlist, which is permitted but surfaced
//      to the user as an off-site-consent decision. This makes silent JWT exfiltration impossible.

// Compact public-suffix handling. Full PSL is huge; we bundle the common multi-label suffixes
// (ccSLDs) and default to "last two labels" otherwise. Conservative and good enough for the
// markets Habeas targets; the guard errs toward treating unknowns as their last two labels.
const MULTI_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'me.uk', 'net.uk', 'ltd.uk', 'plc.uk',
  'com.es', 'org.es', 'gob.es', 'edu.es', 'nom.es',
  'com.br', 'com.mx', 'com.ar', 'com.au', 'com.tr', 'com.cn', 'com.co', 'com.pe',
  'com.ve', 'com.py', 'com.uy', 'com.ec', 'com.pt', 'com.sg', 'com.hk',
  'co.jp', 'or.jp', 'ne.jp', 'co.kr', 'co.nz', 'co.in', 'co.za', 'co.il',
]);

export function hostOf(urlOrHost) {
  let h = String(urlOrHost || '').trim();
  h = h.replace(/^[a-z]+:\/\//i, '');       // strip scheme
  h = h.split('/')[0].split('?')[0];         // strip path/query
  h = h.split('@').pop();                     // strip userinfo
  h = h.split(':')[0];                        // strip port
  return h.toLowerCase().replace(/\.$/, '');
}

export function registrableDomain(urlOrHost) {
  const parts = hostOf(urlOrHost).split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return MULTI_SUFFIXES.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

// Every host an adapter reads from / replays credentials to.
export function collectHosts(adapter) {
  const hosts = new Set();
  // Walk the WHOLE graph for any key called `host`, rather than listing the places one may appear.
  // The list used to be api.host / api.pdf / api.detail / api.document, and it was silently
  // incomplete: api.csrf, api.groups and everything under streams[] and formats[] were never seen.
  // A source could therefore name a foreign host inside a stream, pass validation with no errors at
  // all, and have the runtime replay the captured bearer to it without any consent screen, since
  // crossDomainHosts is only consulted for hosts the guard collected. Enumerating is what caused
  // that; walking is fail-closed, so a field added later is covered without anyone remembering to.
  const walk = (v, seen) => {
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x, seen); return; }
    for (const k of Object.keys(v)) {
      if (k === 'host' && typeof v[k] === 'string') hosts.add(hostOf(v[k]));
      else walk(v[k], seen);
    }
  };
  walk(adapter, new Set());
  for (const m of adapter.match || []) hosts.add(hostOf(m));
  for (const h of adapter.captureHosts || []) hosts.add(hostOf(h));
  if (adapter.openUrl) hosts.add(hostOf(adapter.openUrl)); // the tab we open must stay within the source's domain
  return [...hosts].filter(Boolean);
}

// The core security check. Returns a structured result the loader/consent UI can use.
export function checkHosts(adapter) {
  const base = registrableDomain(adapter.domain || (adapter.api && adapter.api.host) || '');
  const extra = [...new Set((adapter.crossDomainHosts || []).map(registrableDomain))].filter(Boolean);
  // Brand domains: several TLDs of the SAME brand (amazon.es/.com/.de…), each with its own browser-isolated
  // cookie session → allowed without off-site consent (cookie-mode only, enforced in validateAdapter).
  const brand = [...new Set((adapter.domains || []).map(registrableDomain))].filter(Boolean);
  const allowed = new Set([base, ...extra, ...brand].filter(Boolean));
  const hosts = collectHosts(adapter);
  const offenders = hosts.filter((h) => !allowed.has(registrableDomain(h)));
  return {
    ok: offenders.length === 0,
    base,
    allowed: [...allowed],
    crossDomain: extra,             // extra registrable domains → require explicit user consent
    brand,
    hosts,
    offenders,                      // hosts not covered by base / crossDomain / brand → hard reject
  };
}

// Deep "data only" guard: reject any function value anywhere in the object graph.
function hasNoCode(v, seen = new Set()) {
  if (typeof v === 'function') return false;
  if (v && typeof v === 'object') {
    if (seen.has(v)) return true;
    seen.add(v);
    for (const k of Object.keys(v)) if (!hasNoCode(v[k], seen)) return false;
  }
  return true;
}

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SCHEMA_RE = /^[a-z_]+@\d+$/;
const PAGING = new Set(['offsets', 'offset', 'page', 'cursor', 'none', 'years']);

// A source may declare STREAMS × FORMATS (see extension lib/outputs.js). Each selectable output is a
// (stream, format) pair resolved as base ⊕ stream ⊕ format; each resolved output must be a valid
// extraction. Inlined here so the registry validator stays zero-dependency.
export function outputsOf(adapter) {
  const streams = adapter && adapter.streams;
  if (!streams || !streams.length) return [{ id: '', stream: '', format: '' }];
  const out = [];
  for (const s of streams) {
    const formats = (s.formats && s.formats.length) ? s.formats : [{ id: '' }];
    for (const f of formats) out.push({ id: s.id + (f.id ? '/' + f.id : ''), stream: s.id, format: f.id });
  }
  return out;
}
export function resolveOutput(adapter, outputId) {
  if (!adapter || !adapter.streams || !adapter.streams.length) return adapter;
  const [sid, fid] = String(outputId || '').split('/');
  const s = adapter.streams.find((x) => x.id === sid) || adapter.streams[0];
  const f = (s.formats || []).find((x) => x.id === fid) || (s.formats || [])[0] || {};
  const eff = {
    ...adapter,
    api: { ...(adapter.api || {}), ...(s.api || {}), ...(f.api || {}) },
    fields: { ...(adapter.fields || {}), ...(s.fields || {}), ...(f.fields || {}) },
    schema: f.schema || s.schema || adapter.schema,
    categories: f.categories || s.categories || adapter.categories,
  };
  delete eff.streams;
  return eff;
}

// Validate one extraction (a base source, or a resolved stream/format output): its list, schema, fields.
function checkExtraction(a, req, label) {
  const p = label ? `[${label}] ` : '';
  req(typeof a.schema === 'string' && SCHEMA_RE.test(a.schema), p + 'schema like "receipt@1" required');
  const list = (a.api && a.api.list) || {};
  const ws = a.api && a.api.ws;
  const mtop = a.api && a.api.mtop;
  if (mtop) {
    // Alibaba mtop-API source (AliExpress…): no HTTP list — declares the mtop api + a component-key extractor.
    req(typeof mtop.api === 'string' && mtop.api, p + 'api.mtop.api required');
    req(a.api.itemsFromKeys && typeof a.api.itemsFromKeys.prefix === 'string' && a.api.itemsFromKeys.prefix, p + 'api.itemsFromKeys.prefix required for an mtop source');
  } else if (ws) {
    // WebSocket-API source (Trade Republic): no HTTP list — declares a ws(s):// endpoint + a subscription.
    req(typeof ws.url === 'string' && /^wss?:\/\//.test(ws.url), p + 'api.ws.url must be a ws:// or wss:// URL');
    req(ws.sub && typeof ws.sub.type === 'string' && ws.sub.type, p + 'api.ws.sub.type required');
    req(typeof ws.itemsPath === 'string' && ws.itemsPath.length > 0, p + 'api.ws.itemsPath required');
  } else if (list.paging === 'synthetic') {
    // Synthetic list: documents aren't enumerated from an API list — they exist once per period/account
    // (a monthly or per-account statement). No path/itemsPath; the document itself comes from api.pdf.
    req(list.synthetic && ['months', 'group', 'group-months'].includes(list.synthetic.each), p + 'api.list.synthetic.each must be months|group|group-months');
  } else {
    req((typeof list.path === 'string' && list.path.startsWith('/')) || (Array.isArray(list.paths) && list.paths.length > 0 && list.paths.every((x) => typeof x === 'string' && x.startsWith('/'))), p + 'api.list.path (or api.list.paths[]) required');
    req(list.from === 'html' || (typeof list.itemsPath === 'string' && list.itemsPath.length > 0) || (Array.isArray(list.itemsPath) && list.itemsPath.length > 0 && list.itemsPath.every((x) => typeof x === 'string' && x)), p + 'api.list.itemsPath required — a dotted path, or an array of candidate paths (unless list.from is "html")');
    req(!list.paging || PAGING.has(list.paging), p + 'api.list.paging must be offsets|offset|page|cursor|none|years');
  }
  const fields = a.fields || {};
  req(typeof fields.internalId === 'string', p + 'fields.internalId required');
  req(typeof fields.date === 'string', p + 'fields.date required');
}

// Canonical category catalog — the ONLY values a source may emit (used for sink compatibility).
// One source of truth; keep in sync with the schema enum and docs/categories.md. Extend here.
export const CATEGORIES = [
  // Retail purchases (receipts)
  'grocery', 'fuel', 'sports', 'fashion', 'electronics', 'home', 'diy', 'pharmacy',
  'restaurant', 'marketplace', 'travel', 'entertainment', 'retail',
  // Services (invoices)
  'energy', 'water', 'telecom', 'utility', 'tolls', 'transport', 'insurance',
  'subscription', 'domains', 'education', 'healthcare', 'government',
  // Financial (transactions / holdings)
  'card', 'cash', 'banking', 'investment', 'pension', 'crypto', 'loan',
  // Fallback
  'other',
];
const CATSET = new Set(CATEGORIES);

// Backtracking-safe subset for regular expressions shipped as data (zero-dependency copy of
// extension/src/lib/saferegex.js — keep the two in step).
function unsafeReason(src, { anchored = true } = {}) {
  if (typeof src !== 'string' || !src) return 'empty';
  if (src.length > 300) return 'longer than 300 characters';
  try { new RegExp(src); } catch (e) { return 'not a valid regular expression'; }
  if (anchored && (!src.startsWith('^') || !/(^|[^\\])\$$/.test(src))) return 'must be anchored with ^ and $';
  if (/\\[1-9]|\\k</.test(src)) return 'backreferences are not allowed';
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { const j = src.indexOf(']', i + 2); if (j < 0) break; i = j; continue; }
    if (c === '(') { stack.push({ q: false }); continue; }
    if (c === ')') {
      const g = stack.pop() || { q: false };
      const next = src[i + 1];
      const quantified = next === '*' || next === '+' || next === '{' || next === '?';
      if (g.q && quantified && next !== '?') return 'nested quantifiers are not allowed';
      if (stack.length && (g.q || quantified)) stack[stack.length - 1].q = true;
      continue;
    }
    if ((c === '*' || c === '+' || c === '{') && stack.length) stack[stack.length - 1].q = true;
  }
  return null;
}

function validateDerived(a, req) {
  req(hasNoCode(a), 'adapter must be data only (no functions / code)');
  req(typeof a.id === 'string' && ID_RE.test(a.id), 'id: kebab-case required');
  req(typeof a.name === 'string' && a.name.length > 0, 'name required');
  req(typeof a.service === 'string' && a.service.length > 0, 'service required');
  req(Array.isArray(a.categories) && a.categories.length > 0 && a.categories.every((c) => CATSET.has(c)), 'categories[] required, from the catalog');
  const api = a.api || {};
  req(api.host === 'collection:', 'a derived source has no host of its own (api.host must be "collection:")');
  req(!a.crossDomainHosts && !(a.match && a.match.length) && !api.pdf && !api.detail && !api.document && !api.csrf && !(a.streams && a.streams.length), 'a derived source must not name sites, documents or streams: it only reads the collection index');
  const rule = a.rule || {};
  req(Array.isArray(rule.senders) && rule.senders.length > 0 && rule.senders.every((x) => typeof x === 'string' && x.length > 2), 'rule.senders must list the sender addresses or domains');
  for (const key of ['subjects', 'rejected']) {
    if (rule[key] == null) continue;
    req(Array.isArray(rule[key]), 'rule.' + key + ' must be an array of templates');
    for (const t of rule[key] || []) { const why = unsafeReason(t); req(!why, 'rule.' + key + ' template ' + JSON.stringify(String(t).slice(0, 60)) + ': ' + why); }
  }
  req(a.groupNoun == null || ['account', 'card', 'contract'].includes(a.groupNoun), 'groupNoun must be account, card or contract');
  checkExtraction(a, req);
}

export function validateAdapter(adapter) {
  const errors = [];
  const req = (cond, msg) => { if (!cond) errors.push(msg); };

  req(adapter && typeof adapter === 'object' && !Array.isArray(adapter), 'adapter must be an object');
  // A DERIVED source (via: "collection") reads a local mail index, never a website: no host, no session, no
  // capture. Same rules as the extension's validator (extension/src/adapters/validate.js#validateDerived).
  if (!errors.length && adapter.via === 'collection') { validateDerived(adapter, req); return { ok: !errors.length, errors }; }
  if (!errors.length) {
    req(hasNoCode(adapter), 'adapter must be data only (no functions / code)');
    req(typeof adapter.id === 'string' && ID_RE.test(adapter.id), 'id: kebab-case required');
    req(typeof adapter.name === 'string' && adapter.name.length > 0, 'name required');
    req(typeof adapter.service === 'string' && adapter.service.length > 0, 'service required');
    req(Array.isArray(adapter.match) && adapter.match.length > 0, 'match[] required');
    req(Array.isArray(adapter.categories) && adapter.categories.length > 0, 'categories[] required');
    const badCats = (adapter.categories || []).filter((c) => !CATSET.has(c));
    req(!badCats.length, `unknown categor${badCats.length > 1 ? 'ies' : 'y'}: ${badCats.join(', ')} — use the allowed catalog (see docs/categories.md)`);
    if (adapter.categorize) {
      const czVals = [adapter.categorize.default, ...Object.values(adapter.categorize.map || {})].filter((v) => v != null);
      const badCz = czVals.filter((c) => !CATSET.has(c));
      req(!badCz.length, `categorize maps to unknown categor${badCz.length > 1 ? 'ies' : 'y'}: ${badCz.join(', ')}`);
    }
    const api = adapter.api || {};
    // https everywhere; http only for loopback (local dev/testing sources — can't be MITM'd off-box).
    const okScheme = typeof api.host === 'string' && (/^https:\/\//.test(api.host) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(api.host));
    req(okScheme, 'api.host must be https (http allowed only for loopback)');
    // Extraction (list + schema + fields) is per OUTPUT when the source declares streams×formats — each
    // resolved output must be a valid extraction; otherwise the source itself is the single output.
    if (adapter.streams && adapter.streams.length) { for (const o of outputsOf(adapter)) checkExtraction(resolveOutput(adapter, o.id), req, o.id); }
    else checkExtraction(adapter, req);

    // A published version must say what it changed. The failure this catches is quiet and expensive: a
    // source is bumped, the catalog serves the new version, and its guide page on habeas.dev renders a
    // history that stops one entry earlier — so the page shows a version whose change is undocumented,
    // and any older entry describing the old behaviour keeps standing as if it were still true. That is
    // worse than an absent changelog, because a reader has no way to tell the history is behind.
    // Only enforced once a source keeps a changelog at all: the first version of a new source has
    // nothing to report against, and demanding an entry there would just invite a filler line.
    if (Array.isArray(adapter.changelog) && adapter.changelog.length) {
      const versions = adapter.changelog.map((e) => e && e.version);
      req(versions.includes(adapter.version),
        `changelog has no entry for the current version (${adapter.version}); newest entry is ${versions[0]}`);
    }
    const auth = adapter.auth || {};
    req(Array.isArray(auth.replayHeaders), 'auth.replayHeaders must be an array (may be empty for cookie auth)');
    if (adapter.throttle != null) {
      const th = adapter.throttle;
      req(th && typeof th.minMs === 'number' && th.minMs >= 0 && (th.jitterMs == null || (typeof th.jitterMs === 'number' && th.jitterMs >= 0)),
        'throttle must be { minMs: number≥0, jitterMs?: number≥0 }');
    }

    if (Array.isArray(adapter.domains) && adapter.domains.length) {
      req(auth.mode === 'cookie', 'a multi-domain source (domains[]) must use auth.mode "cookie" — the browser then isolates each domain session, so one domain\'s session can never reach another');
      req(adapter.domains.every((d) => typeof d === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(d)), 'domains[] must be registrable domains, e.g. "amazon.es"');
    }

    const h = checkHosts(adapter);
    req(h.ok, h.offenders.length
      ? `hosts outside the source domain (${h.base}): ${h.offenders.join(', ')} — add them to crossDomainHosts to allow with consent`
      : 'no host to derive the source domain from');
  }
  return { ok: errors.length === 0, errors };
}
