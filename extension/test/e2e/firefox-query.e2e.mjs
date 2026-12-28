// e2e in FIREFOX: a site asks Habeas to search, and to show an entry. The full list of cases is in entry-card.e2e.mjs
// (Chromium); here, that the same windows work where `chrome` is a shim, the background is an event page and there is
// no Playwright to drive an extension. Real Firefox over WebDriver BiDi, throwaway profile, invented data.
//   [FIREFOX=/path/to/firefox] [SHOTS=dir] node extension/test/e2e/firefox-query.e2e.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTestExtension } from './harness.mjs';

const results = [];
const check = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? ' — ' + d : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; } return null; };

const store = {}, wait = {}, posted = [], reads = [];
const server = createServer(async (q, r) => {
  const path = q.url.split('?')[0];
  if (path.startsWith('/store/')) {
    const id = decodeURIComponent(path.slice(7).replace(/\.json$/, ''));
    if (id === 'index') return r.end(JSON.stringify({ sources: Object.keys(store) }));
    reads.push(id); if (wait[id]) await sleep(wait[id]);
    r.statusCode = store[id] ? 200 : 404; return r.end(JSON.stringify(store[id] || null));
  }
  if (path === '/in') { let b = ''; for await (const c of q) b += c; posted.push(b); return r.end('{}'); }
  r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>app</title>app');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://localhost:${server.address().port}`;

const UUID = '11111111-2222-4333-8444-555555555555', EXT = `moz-extension://${UUID}/`;
const profile = mkdtempSync(join(tmpdir(), 'habeas-ff-')), extDir = buildTestExtension();
writeFileSync(join(profile, 'user.js'), Object.entries({
  'extensions.webextensions.uuids': JSON.stringify({ 'habeas@habeas.dev': UUID }),
  'browser.shell.checkDefaultBrowser': false, 'browser.startup.page': 0, 'datareporting.policy.dataSubmissionEnabled': false,
  'app.update.enabled': false, 'browser.aboutwelcome.enabled': false, 'dom.disable_open_during_load': false,
}).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
// Firefox lets no outside tool navigate to an extension page, so the test copy opens the one used for seeding itself.
appendFileSync(join(extDir, 'src/background.js'), "\nbrowser.tabs.create({ url: browser.runtime.getURL('src/ui/options.html') });\n");
const ff = spawn(process.env.FIREFOX || 'firefox', ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });

let ws, n = 0; const waiting = new Map();
const bidi = (method, params = {}) => new Promise((res, rej) => { const id = ++n; waiting.set(id, [res, rej, method]); ws.send(JSON.stringify({ id, method, params })); });
const unwrap = (v) => (v.type === 'array' ? v.value.map(unwrap) : v.type === 'object' ? Object.fromEntries(v.value.map(([k, x]) => [k, unwrap(x)])) : v.value);
async function run(context, fn, ...args) { // a function in a page, its result as JSON
  const r = await bidi('script.evaluate', { target: { context }, awaitPromise: true, userActivation: true, expression: `(async () => JSON.stringify(await (${fn})(...${JSON.stringify(args)})) ?? 'null')()` });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
  return JSON.parse(unwrap(r.result));
}
const tabs = async () => (await bidi('browsingContext.getTree', { maxDepth: 0 })).contexts;
const windowOf = (name) => until(async () => (await tabs()).find((t) => t.url.startsWith(EXT + 'src/ui/' + name)));
const gone = (context) => until(async () => !(await tabs()).some((t) => t.context === context));
const shot = async (context, name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name), Buffer.from((await bidi('browsingContext.captureScreenshot', { context })).data, 'base64')); };

const watchdog = setTimeout(() => { console.log('FAIL  took over 80 s'); ff.kill('SIGKILL'); process.exit(1); }, 80000);
try {
  const url = await new Promise((res, rej) => { let s = ''; ff.on('error', rej); ff.on('exit', () => rej(new Error('Firefox closed: ' + s.slice(-300)))); ff.stderr.on('data', (d) => { s += d; const m = /BiDi listening on (ws:\S+)/.exec(s); if (m) res(m[1]); }); });
  ws = new WebSocket(url + '/session');
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no BiDi')); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); if (m.type === 'error') w[1](new Error(`${w[2]}: ${m.error} ${m.message}`)); else w[0](m.result); };
  const { capabilities } = await bidi('session.new', { capabilities: {} });
  console.log(`Firefox ${capabilities.browserVersion}`);
  await bidi('webExtension.install', { extensionData: { type: 'path', path: extDir } });

  const opened = await windowOf('options.html');
  if (!opened) throw new Error('the extension did not start');
  const seed = opened.context; await until(() => run(seed, () => document.readyState === 'complete'));
  const base = (o) => ({ service: o.id, version: '2026-01-01', trust: 'community', match: [`https://www.${o.id}.example/*`], domain: `${o.id}.example`, auth: { mode: 'cookie', replayHeaders: [] }, fields: { internalId: 'id', date: 'd', amount: 'a' }, api: { host: `https://www.${o.id}.example`, list: { path: '/l', paging: 'none', itemsPath: 'x' } }, ...o });
  const items = (...rs) => ({ meta: {}, items: Object.fromEntries(rs.map((x) => [x.internalId, { record: x, at: '2026-06-01T00:00:00Z' }])) });
  store.wallet = items({ internalId: 'w1', date: '2026-05-10', amount: -46, currency: 'EUR', counterparty: 'Librería Ficticia' });
  store.shop = items({ internalId: 'usd', date: '2026-05-10', total: 49.9, currency: 'USD', store: { name: 'Tienda Dólar' } });
  wait.shop = 1500;
  await run(seed, async (sources, origin) => {
    const lib = (p) => import(browser.runtime.getURL('src/lib/' + p));
    const [{ sinkIdForOrigin }, { markPointed }, { addGrant }] = await Promise.all([lib('exthooks.js'), lib('state.js'), lib('grants.js')]);
    const sink = sinkIdForOrigin(origin);
    await browser.storage.local.set({ 'habeas:sources': sources, 'habeas:store': { backend: 'http', url: origin + '/store' }, 'habeas:config': { version: 1, datasources: sources.map((s) => ({ id: s.id, adapter: s.id, enabled: true, options: {} })), sinks: [{ id: sink, type: 'http', url: origin + '/in' }], routes: [] } });
    await markPointed('wallet', sink, ['w1']); await addGrant({ kind: 'query', origin, sinkId: sink });
  }, [base({ id: 'wallet', name: 'Cartera Inventada', schema: 'transaction@1', categories: ['banking'], explainsCharges: true }), base({ id: 'shop', name: 'Tienda Inventada', schema: 'receipt@1', categories: ['retail'] })], origin);

  const app = (await bidi('browsingContext.create', { type: 'tab' })).context;
  await bidi('browsingContext.navigate', { context: app, url: origin + '/', wait: 'complete' });
  const ask = (api, payload) => run(app, (api, payload) => new Promise((res) => {
    const id = 'r' + Math.random();
    addEventListener('message', (e) => { if (e.data && e.data.__habeasExt === 'res' && e.data.id === id) res(e.data.response); });
    setTimeout(() => res('no answer'), 8000); postMessage({ __habeasExt: 'req', id, api, payload }, location.origin);
  }), api, payload);
  const shown = JSON.stringify({ ok: true, status: 'shown' });
  const query = { amount: -46, amountTolerance: 0.01, currency: 'EUR', dateFrom: '2026-05-01', dateTo: '2026-05-31', rates: { base: 'EUR', days: { '2026-05-08': { USD: 0.9235 } } } };
  const state = (c) => run(c, () => ({ spin: !document.querySelector('#spin').hidden, cands: [...document.querySelectorAll('.cand')].map((x) => x.innerText), amount: document.querySelector('#f-amount').value, cur: document.querySelector('#f-cur').value, from: document.querySelector('#f-from').value, progress: document.querySelector('#progress').innerText, cancel: document.querySelector('#cancel').innerText, height: document.body.scrollHeight }));

  const res = await ask('query', { ref: 'm1', query });
  check('the site only learns that something was shown', JSON.stringify(res) === shown, JSON.stringify(res));
  const p = await windowOf('query.html');
  check('the search window opens', !!p);
  const early = await until(async () => { const s = await state(p.context); return s.cancel && s.spin && s.cands.length === 1 && s; });
  check('what is searched is filled in, and the first result comes while it goes on', !!early && early.amount === '46' && early.cur === 'EUR' && early.from === '2026-05-01' && !!early.progress, JSON.stringify(early || await state(p.context)));
  await shot(p.context, 'firefox-searching.png');
  const end = await until(async () => { const s = await state(p.context); return !s.spin && s; });
  check('both are found, the dollars converted', !!end && end.cands.length === 2 && end.cands[1].includes('Tienda Dólar') && /49[.,]90/.test(end.cands[1]) && /46[.,]08/.test(end.cands[1]), JSON.stringify(end && end.cands));
  await shot(p.context, 'firefox-done.png');
  // Choosing where, with a real mouse.
  const press = async (sel) => {
    const [x, y] = await run(p.context, (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; }, sel);
    await bidi('input.performActions', { context: p.context, actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
  };
  const where = () => run(p.context, () => ({ sum: document.querySelector('#f-source-sum').innerText, on: [...document.querySelectorAll('#f-opts input:checked')].map((x) => x.value) }));
  const before = await where(); wait.shop = 0; reads.length = 0;
  await press('#f-source-sum'); await press('#f-opts label:has([value=wallet]) span');
  const one = await where(); await press('#intro');
  const narrowed = await until(async () => { const s = await state(p.context); return !s.spin && s.cands.length === 1 && s; });
  check('clicking a source chooses only it, and closing the list searches there', before.on.length === 0 && one.on.join() === 'wallet' && one.sum === 'Cartera Inventada' && !!narrowed && [...new Set(reads)].join() === 'wallet', JSON.stringify([before, one, reads]));
  await press('#f-source-sum'); await press('#f-opts [value=wallet]'); const back = await where(); await press('#intro');
  check('unticking it goes back to all', back.sum === before.sum && !!(await until(async () => { const s = await state(p.context); return !s.spin && s.cands.length === 2; })), JSON.stringify(back));
  await run(p.context, () => { document.querySelectorAll('.cand input')[1].click(); document.querySelector('#route').click(); });
  check('what was ticked is linked, and the window closes', !!(await gone(p.context)) && posted.length === 1 && /"internalId": ?"usd"/.test(posted[0]) && !/"w1"/.test(posted[0]), `${posted.length} posted`);

  wait.shop = 6000; await ask('query', { ref: 'm2', query });
  const c = await windowOf('query.html'); await until(async () => (await state(c.context)).cancel);
  const busy = (await state(c.context)).spin; run(c.context, () => { setTimeout(() => document.querySelector('#cancel').click(), 50); }).catch(() => {});
  check('cancel closes it in the middle of a search', busy && !!(await until(async () => !(await tabs()).some((t) => t.context === c.context), 3000)));

  const v = await ask('show-document', { source: 'wallet:', internalId: 'w1' });
  const d = await windowOf('docview.html');
  const text = d && await until(async () => { const t = await run(d.context, () => document.body.innerText); return t.includes('Librería Ficticia') && t; });
  check('an entry with no document is shown', JSON.stringify(v) === shown && !!text, JSON.stringify(v));
} catch (e) { check('ran to the end', false, String((e && e.message) || e)); } finally {
  clearTimeout(watchdog); if (ws) ws.close(); server.close(); server.closeAllConnections();
  const closed = ff.exitCode != null ? null : new Promise((r) => ff.once('exit', r)); ff.kill(); await Promise.race([closed, sleep(5000)]);
  for (const x of [profile, extDir]) rmSync(x, { recursive: true, force: true, maxRetries: 3 });
}
console.log(`\nfirefox-query: ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.length >= 9 && results.every(Boolean) ? 0 : 1);
