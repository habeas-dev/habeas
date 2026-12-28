// e2e: changing source in the Archive while another one is still being read. A document of one source must never be
// shown, sent or filed under another. Real extension, invented data, an archive on a slow server.
import { createServer } from 'node:http';
import { launchExtension } from './setup.mjs';

const results = [];
const check = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? ' — ' + d : ''}`); };
const store = {}, wait = {}, writes = [], posted = [], davAsked = [];
const server = createServer(async (q, r) => {
  const path = decodeURIComponent(q.url.split('?')[0]);
  let b = ''; for await (const c of q) b += c;
  if (path === '/in') { posted.push(b); return r.end('{}'); }
  if (path.startsWith('/dav/')) { davAsked.push(path); r.statusCode = /t1\.json$/.test(path) ? 200 : 404; return r.end(JSON.stringify({ date: '2026-05-04', total: 4, items: [{ title: 'Candil &amp; mecha', price: 4 }] })); }
  const id = path.replace(/^\/store\//, '').replace(/\.json$/, '');
  if (q.method !== 'GET') { writes.push(id); if (b) store[id] = JSON.parse(b); return r.end('{}'); }
  if (id === 'index') return r.end(JSON.stringify({ sources: Object.keys(store) }));
  if (wait[id]) await new Promise((z) => setTimeout(z, wait[id]));
  r.statusCode = store[id] ? 200 : 404; r.end(JSON.stringify(store[id] || null));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://localhost:${server.address().port}`;
const { page: p, close } = await launchExtension();
const api = (id) => ({ host: `https://www.${id}.example`, list: { path: '/l', paging: 'none', itemsPath: 'x' } });
const base = (o) => ({ service: o.id, version: '2026-01-01', trust: 'community', match: [`https://www.${o.id}.example/*`], domain: `${o.id}.example`, auth: { mode: 'cookie', replayHeaders: [] }, fields: { internalId: 'id', date: 'd', amount: 'a', total: 'a' }, api: api(o.id), ...o });
const items = (...rs) => ({ meta: {}, items: Object.fromEntries(rs.map((x) => [x.internalId, { record: x, at: '2026-06-01T00:00:00Z' }])) });
try {
  store['bank:mov'] = items({ internalId: 'b1', date: '2026-05-05', amount: -9.99, currency: 'EUR', description: 'COMPRA TARJETA', group: 'Tarjeta Inventada' });
  store.shop = items({ internalId: 's1', date: '2026-05-03', total: 5, currency: 'EUR', store: { name: 'Tienda del Barrio' } });
  await p.evaluate(async ([sources, origin]) => {
    await chrome.storage.local.set({ 'habeas:sources': sources, 'habeas:store': { backend: 'http', url: origin + '/store' }, 'habeas:config': { version: 1, datasources: sources.map((s) => ({ id: s.id, adapter: s.id, enabled: true, options: {} })), sinks: [{ id: 'app', type: 'http', url: origin + '/in' }, { id: 'nube', type: 'webdav', url: origin + '/dav' }], routes: [] } });
  }, [[base({ id: 'bank', name: 'Banco Inventado', categories: ['banking'], schema: 'transaction@1', streams: [{ id: 'mov', name: 'Movimientos', schema: 'transaction@1', api: api('bank') }] }), base({ id: 'shop', name: 'Tienda Inventada', categories: ['retail'], schema: 'receipt@1' }), base({ id: 'tea', name: 'Tetería Inventada', categories: ['retail'], schema: 'receipt@1', api: { ...api('tea'), detail: { path: '/o/{internalId}', fields: { date: { re: 'd' } }, items: { each: 'x', fields: { title: { group: 1 } } } } } })], origin]);
  p.setDefaultTimeout(8000);
  const open = async () => { await p.goto(p.url().replace(/src\/ui\/.*/, 'src/ui/archive.html')); await p.waitForSelector('#rail [data-src="shop"]'); await p.waitForTimeout(700); };
  const go = (id) => p.click(`#rail [data-src="${id}"]`);
  const forget = () => p.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('habeas-storecache'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  const cards = () => p.locator('.dcard').allInnerTexts();
  const cached = () => p.evaluate(async () => (await chrome.storage.local.get('habeas:archive-cache'))['habeas:archive-cache'].sources);

  await open(); await forget();
  wait['bank:mov'] = 1500; await go('bank'); await p.waitForTimeout(150); await go('shop');
  await p.waitForSelector('.dcard'); await p.waitForTimeout(2200);
  await p.click('[data-gb="store"]');
  const seen = await cards();
  check('a source left before it loads does not end up in the one on screen', seen.length === 1 && seen[0].includes('Tienda del Barrio'), seen.join(' / '));
  await p.locator('.dcard .chk').first().click(); await p.click('[data-sendsel="app"]');
  for (let i = 0; i < 40 && !posted.length; i++) await p.waitForTimeout(100);
  await p.waitForTimeout(500);
  check('what is sent from there is its own, and nothing is filed under the wrong source', posted.length === 1 && posted[0].includes('s1') && !posted[0].includes('b1') && !writes.includes('shop:mov') && !store['shop:mov'], `${posted.length} sent; writes ${writes}`);

  wait['bank:mov'] = 0; delete store['shop:mov']; await open(); await go('bank'); await p.waitForSelector('.dcard');
  wait['bank:mov'] = 1200; await p.click('#refresh-more'); await p.click('[data-refmode="store"]'); await p.waitForTimeout(150); await go('shop'); await p.waitForTimeout(3200);
  const rail = await p.innerText('#rail'), c = await cached();
  check('an account of the source being re-read does not appear under the new one', !rail.includes('Tarjeta Inventada') && (await cards()).join().includes('Tienda del Barrio'), rail.replace(/\s+/g, ' '));
  check('nor is it remembered there for the next time', !(c.shop.accounts || []).length && c.shop.count === 1 && (c.bank.accounts || []).join() === 'Tarjeta Inventada', JSON.stringify(c));

  wait['bank:mov'] = 0;
  store.shop = items({ internalId: 's2', date: '2026-05-03', total: 5, currency: 'EUR', store: {}, items: [{ name: 'Taza de prueba', price: 2 }, { name: 'Vela de prueba', price: 3 }] }, { internalId: 's3', date: '2026-05-02', total: 7, currency: 'EUR', store: {}, items: [{ name: 'Farol de prueba', price: 7 }] });
  await open(); await go('shop'); await p.waitForFunction(() => document.querySelectorAll('.dcard').length === 2);
  const named = await cards();
  check('an order is named by its articles', /Taza de prueba (and|y) 1 (more|más)/.test(named[0]) && named[1].includes('Farol de prueba'), named.join(' / '));
  await p.fill('#q', 'vela'); await p.waitForFunction(() => document.querySelectorAll('.dcard').length === 1);
  await p.click('.dcard .dtitle'); await p.waitForSelector('.ditems');
  check('and found by any of them, with all of them inside', (await p.locator('.ditems tr').count()) === 2, await p.innerText('.ditems'));

  store.tea = items({ internalId: 't1', date: '2026-05-04', total: 4, currency: 'EUR', store: {} }, { internalId: 't2', date: '2026-05-01', total: 1, currency: 'EUR', store: {} });
  const rec = await p.evaluate(() => chrome.runtime.sendMessage({ type: 'habeas:reconcile', datasource: 'tea' }));
  const tea = store.tea.items;
  check('"Recover data" fills in the articles from the saved files, and only what is there', rec.ok && rec.upgraded === 1 && tea.t1.record.items[0].name === 'Candil & mecha' && tea.t2.record.items === undefined && davAsked.length > 0, JSON.stringify([rec, tea]));

  const n = posted.length, w = writes.length;
  const foreign = await p.evaluate((docs) => chrome.runtime.sendMessage({ type: 'habeas:send', datasource: 'shop', sink: 'app', docs }), [{ internalId: 'b1', stream: 'mov', record: store['bank:mov'].items.b1.record }]);
  const other = await p.evaluate((docs) => chrome.runtime.sendMessage({ type: 'habeas:send', datasource: 'shop', sink: 'app', docs }), [{ internalId: 'b1', stream: '', ds: 'bank', record: store['bank:mov'].items.b1.record }]);
  check('the background refuses a document of another source, whoever asks', foreign.ok === false && other.ok === false && posted.length === n && writes.length === w, JSON.stringify([foreign, other]));
} catch (e) { check('ran to the end', false, String(e).slice(0, 300)); } finally { await close(); server.close(); server.closeAllConnections(); }
console.log(`\narchive-switch: ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.length >= 8 && results.every(Boolean) ? 0 : 1);
