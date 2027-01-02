// e2e: "Download the missing documents" in the Archive. Real extension, an invented shop whose invoices sit behind a
// resolver page, and a WebDAV destination that holds the data of every order but not every invoice.
import { createServer } from 'node:http';
import { launchExtension } from './setup.mjs';

const results = [];
const check = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? ' — ' + d : ''}`); };
const files = {}, store = {}, asked = []; let busy = false;
const server = createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), path = decodeURIComponent(u.pathname);
  const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks);
  if (path.startsWith('/dav/')) {
    if (q.method === 'PUT') { files[path] = body.toString(); r.statusCode = 201; return r.end(); }
    if (q.method === 'MKCOL') { r.statusCode = 405; return r.end(); }
    r.statusCode = files[path] == null ? 404 : 200; return r.end(q.method === 'HEAD' ? undefined : files[path]);
  }
  if (path.startsWith('/store/')) {
    const id = path.replace(/^\/store\//, '').replace(/\.json$/, '');
    if (q.method !== 'GET') { if (body.length) store[id] = JSON.parse(body); return r.end('{}'); }
    if (id === 'index') return r.end(JSON.stringify({ sources: Object.keys(store) }));
    r.statusCode = store[id] ? 200 : 404; return r.end(JSON.stringify(store[id] || null));
  }
  r.setHeader('content-type', 'text/html');
  if (path === '/popover') {
    const id = u.searchParams.get('id'); asked.push(id);
    if (busy || (id === 'o-dec' && asked.filter((x) => x === id).length === 1)) { // o-dec: busy only the first time
 r.statusCode = 503; return r.end('busy'); }
    return r.end(id === 'o-none' ? '<p>no invoice</p>' : `<a href="/file/${id}.pdf">Invoice</a>`);
  }
  if (path.startsWith('/file/')) { r.setHeader('content-type', 'application/pdf'); return r.end('%PDF-1.4 ' + path); }
  if (path.startsWith('/detail/')) { asked.push('detail'); return r.end('{}'); }
  r.end('<!doctype html><title>shop</title>');
});
await new Promise((z) => server.listen(0, '127.0.0.1', z));
const origin = `http://localhost:${server.address().port}`;
const { page: p, close, context } = await launchExtension();
try {
  const shop = { id: 'shop', name: 'Tienda Inventada', service: 'shop', version: '2026-01-01', trust: 'community', match: [origin + '/*'], domain: 'localhost', categories: ['retail'], auth: { mode: 'cookie', replayHeaders: [] }, retry: { status: [503], max: 1, delayMs: 100 }, schema: 'receipt@1', fields: { internalId: 'id', date: 'date' },
    api: { host: origin, list: { path: '/l', paging: 'none', itemsPath: 'x' }, detail: { path: '/detail/{internalId}' }, pdf: { resolve: { path: '/popover?id={internalId}', linkMatch: 'href="(/file/[^"]+)"' } } } };
  const orders = [['o-none', '2026-08-01'], ['o-aug', '2026-08-15'], ['o-has', '2026-09-01'], ['o-dec', '2026-12-20'], ['o-old', '2025-03-03']];
  store.shop = { meta: {}, items: Object.fromEntries(orders.map(([internalId, date]) => [internalId, { record: { internalId, date, total: 5, currency: 'EUR', store: { name: 'T' } }, at: '2026-12-30T00:00:00Z' }])) };
  await p.evaluate(async ([s, origin, ids]) => {
    await chrome.storage.local.set({ 'habeas:sources': [s], 'habeas:store': { backend: 'http', url: origin + '/store' },
      'habeas:consent': {}, 'habeas:config': { version: 1, datasources: [{ id: 'shop', adapter: 'shop', enabled: true, options: {} }], sinks: [{ id: 'dav', type: 'webdav', name: 'Disco', url: origin + '/dav' }], routes: [] } });
    const st = await import(chrome.runtime.getURL('src/lib/state.js')); await st.markDelivered('shop', 'dav', ids);
  }, [shop, origin, orders.map((o) => o[0])]);
  // Where the destination keeps the one invoice it has: the same path the extension writes to.
  const has = await p.evaluate(async (s) => { const m = await import(chrome.runtime.getURL('src/lib/retrieve.js')); return m.candidatePaths(s, { id: 'dav', type: 'webdav' }, { internalId: 'o-has', date: '2026-09-01' }, 'pdf')[0].path; }, shop);
  files['/dav/' + has] = '%PDF-1.4 had it';
  const tab = await context.newPage(); await tab.goto(origin + '/'); await p.bringToFront();

  p.setDefaultTimeout(10000);
  await p.goto(p.url().replace(/src\/ui\/.*/, 'src/ui/archive.html'));
  await p.click('#rail [data-src="shop"]'); await p.waitForSelector('.dcard');
  const openMenu = async () => { await p.click('#missing'); await p.waitForSelector('#missmenu:not([hidden])'); return p.locator('#missmenu button').allInnerTexts(); };
  const settle = () => p.waitForFunction(() => document.querySelector('#stop')?.hidden !== false || !document.body.classList.contains('busy')).catch(() => {});
  const pdfs = () => Object.keys(files).filter((f) => f.endsWith('.pdf')).length;

  const menu = await openMenu();
  check('the destination is checked first, and the menu counts by year', menu.length === 3 && /2026/.test(menu[0]) && /3/.test(menu[0].replace('2026', '')) && /2025/.test(menu[1]) && /4/.test(menu[2]), menu.join(' / '));
  check('nothing is asked of the site until a year is chosen', asked.length === 0, asked.join());

  await p.click('#missmenu [data-miss="2026"]');
  for (let i = 0; i < 80 && pdfs() < 3; i++) await p.waitForTimeout(100);
  await p.waitForTimeout(1200); await settle();
  check('the missing ones of that year arrive, and only those are asked for', pdfs() === 3 && asked.slice().sort().join() === 'o-aug,o-dec,o-dec,o-none', JSON.stringify({ n: pdfs(), asked }));
  const said = await p.innerText('#astatus');
  check('it says how many came and how many the site does not have', /2/.test(said) && /1/.test(said), said);

  asked.length = 0;
  const again = await openMenu();
  check('the one the site does not have is not offered again', again.length === 1 && /2025/.test(again[0]) || (again.length === 2 && /2025/.test(again[0]) && /1/.test(again[1])), again.join(' / '));

  // The site says stop: two refusals and no more.
  store.shop.items = { ...store.shop.items, ...Object.fromEntries([1, 2, 3, 4].map((n) => ['o-b' + n, { record: { internalId: 'o-b' + n, date: '2023-01-0' + n, total: 1, currency: 'EUR', store: { name: 'T' } }, at: '2026-12-30T00:00:00Z' }])) };
  await p.evaluate(async (ids) => { const st = await import(chrome.runtime.getURL('src/lib/state.js')); await st.markDelivered('shop', 'dav', ids); await new Promise((r) => { const q = indexedDB.deleteDatabase('habeas-storecache'); q.onsuccess = q.onerror = q.onblocked = () => r(); }); }, ['o-b1', 'o-b2', 'o-b3', 'o-b4']);
  busy = true; asked.length = 0;
  await p.reload(); await p.click('#rail [data-src="shop"]'); await p.waitForFunction(() => document.querySelectorAll('.dcard').length === 9);
  await openMenu(); await p.click('#missmenu [data-miss="2023"]');
  await p.waitForTimeout(2500);
  const cut = await p.innerText('#astatus');
  check('a site that answers 503 twice is left alone, and the user is told how many remain', new Set(asked).size === 2 && /4/.test(cut), JSON.stringify({ asked, cut }));
} catch (e) { check('ran to the end', false, String(e).slice(0, 400)); } finally { await close(); server.close(); server.closeAllConnections(); }
console.log(`\nmissing-docs: ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.length >= 6 && results.every(Boolean) ? 0 : 1);
