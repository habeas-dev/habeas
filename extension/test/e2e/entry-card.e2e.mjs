// e2e: a site asks Habeas to show entries that have no file, and to search. Real extension, real pages, invented
// data: the card, the honest wording, the identical refusals, and the picker's order.
import { createServer } from 'node:http';
import { launchExtension } from './setup.mjs';

const results = [];
const check = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
let stored = true; // whether the WebDAV destination still holds the shop's document
const store = {}, wait = {}, posted = []; // the archive on a server of the user's: per-source JSON, as slow as `wait` says; -1 = down
const server = createServer(async (q, r) => {
  const path = q.url.split('?')[0];
  if (path.startsWith('/store/')) {
    const id = decodeURIComponent(path.slice(7).replace(/\.json$/, ''));
    if (id === 'index') return r.end(JSON.stringify({ sources: Object.keys(store) }));
    if (wait[id]) await new Promise((z) => setTimeout(z, Math.abs(wait[id])));
    r.statusCode = wait[id] < 0 ? 500 : store[id] ? 200 : 404;
    return r.end(JSON.stringify(store[id] || null));
  }
  if (path === '/in') { let b = ''; for await (const c of q) b += c; posted.push(b); return r.end('{}'); }
  if (q.url.startsWith('/dav')) { const hit = stored && q.method === 'GET' && q.url.endsWith('.html'); r.statusCode = hit ? 200 : 404; r.setHeader('content-type', 'text/html'); return r.end(hit ? '<p>DOCUMENTO DE PRUEBA</p>' : ''); }
  r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>app</title>app'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://localhost:${server.address().port}`;
const { context: ctx, id, page: seed, close } = await launchExtension();

const base = (o) => ({ service: o.id, version: '2026-01-01', trust: 'community', match: [`https://www.${o.id}.example/*`], domain: `${o.id}.example`, auth: { mode: 'cookie', replayHeaders: [] }, fields: { internalId: 'id', date: 'd', amount: 'a' }, ...o, api: { host: `https://www.${o.id}.example`, list: { path: '/l', paging: 'none', itemsPath: 'x' }, ...(o.api || {}) } });
const SOURCES = [
  base({ id: 'bank', name: 'Banco Inventado', schema: 'transaction@1', categories: ['banking'] }),
  base({ id: 'wallet', name: 'Cartera Inventada', schema: 'transaction@1', categories: ['banking'], explainsCharges: true, api: { detail: { path: '/d/{internalId}' } } }),
  base({ id: 'shop', name: 'Tienda Inventada', schema: 'receipt@1', categories: ['retail'], api: { pdf: { path: '/p/{internalId}' } } }),
];

try {
  await seed.evaluate(async ([sources, origin]) => {
    const c = globalThis.browser ?? globalThis.chrome;
    const lib = (p) => import(c.runtime.getURL('src/lib/' + p));
    const [{ sinkIdForOrigin }, { putItems }, { markPointed }, { addGrant }] = await Promise.all([lib('exthooks.js'), lib('store.js'), lib('state.js'), lib('grants.js')]);
    const sink = sinkIdForOrigin(origin);
    await c.storage.local.set({
      'habeas:config': { version: 1, datasources: sources.map((s) => ({ id: s.id, adapter: s.id, enabled: true, options: {} })), sinks: [{ id: sink, type: 'http', url: origin + '/in' }], routes: [] },
      'habeas:sources': sources,
    });
    const day = (n) => '2026-05-' + String(1 + (n % 28)).padStart(2, '0');
    await putItems('bank', Array.from({ length: 70 }, (_, i) => ({ internalId: 'b' + i, record: { internalId: 'b' + i, date: day(i), amount: -9.99, currency: 'EUR', description: 'COMPRA TARJETA' } })));
    await putItems('wallet', [{ internalId: 'w1', record: { internalId: 'w1', date: '2026-05-04', amount: -9.99, currency: 'EUR', counterparty: 'Librería Ficticia', description: '<img src=x onerror="document.title=\'PWNED\'"> dos libros', type: 'PAYMENT', items: [{ name: 'Libro de prueba', price: 4.5 }], sourceUrl: 'https://www.wallet.example/t/w1' } }]);
    await putItems('shop', [{ internalId: 's1', record: { internalId: 's1', date: '2026-05-03', total: 9.99, currency: 'EUR', store: { name: 'Tienda del Barrio' }, sourceUrl: 'javascript:alert(1)' } }, { internalId: 's2', record: { internalId: 's2', date: '2026-05-02', total: 1 } }]);
    await markPointed('wallet', sink, ['w1', 'vanished']);
    await markPointed('shop', sink, ['s1']);
    await addGrant({ kind: 'query', origin, sinkId: sink });
  }, [SOURCES, origin]);

  const app = await ctx.newPage();
  await app.goto(origin + '/');
  const ask = (api, payload) => app.evaluate(([api, payload]) => new Promise((res) => {
    const id = 'r' + Math.random();
    const on = (e) => { if (e.data && e.data.__habeasExt === 'res' && e.data.id === id) { removeEventListener('message', on); res(e.data.response); } };
    addEventListener('message', on); setTimeout(() => res('no answer'), 8000);
    postMessage({ __habeasExt: 'req', id, api, payload }, location.origin);
  }), [api, payload]);
  const opened = async (go) => {
    const next = ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    const res = await go(); const page = await next;
    if (page) { await page.waitForLoadState(); await page.waitForTimeout(900); }
    return { res, page };
  };
  const shown = JSON.stringify({ ok: true, status: 'shown' }), denied = JSON.stringify({ ok: false, status: 'denied' });
  const msg = (k) => seed.evaluate((k) => chrome.i18n.getMessage(k), k);

  const w = await opened(() => ask('show-document', { source: 'wallet:', internalId: 'w1' }));
  const wt = w.page ? await w.page.innerText('body') : '';
  check('an entry with no document is shown', JSON.stringify(w.res) === shown && !!w.page, JSON.stringify(w.res));
  check('the card carries what is stored', ['Librería Ficticia', 'dos libros', 'Libro de prueba', '9'].every((x) => wt.includes(x)), wt.replace(/\s+/g, ' ').slice(0, 200));
  check('and says it has no document', !!(await msg('entry_no_document')) && wt.includes(await msg('entry_no_document')));
  check('record text is never markup', !!w.page && (await w.page.locator('img').count()) === 0 && wt.includes('<img') && !/PWNED/.test(await w.page.title()));
  check('the shop link is offered', !!w.page && (await w.page.locator('a[href="https://www.wallet.example/t/w1"]').count()) === 1);
  if (w.page) { if (process.env.SHOTS) await w.page.screenshot({ path: process.env.SHOTS + '/card.png' }); await w.page.close(); }

  const s = await opened(() => ask('show-document', { source: 'shop:', internalId: 's1' }));
  const st = s.page ? await s.page.innerText('body') : '';
  check('with no destination to read from, the record is shown', JSON.stringify(s.res) === shown && st.includes('Tienda del Barrio'), JSON.stringify(s.res));
  check('it says the document could not be retrieved, not that there is none', !!(await msg('entry_unreadable')) && st.includes(await msg('entry_unreadable')) && !st.includes(await msg('entry_no_document')));
  check('a javascript: address is not a link', !!s.page && (await s.page.locator('a').count()) === 0);
  if (s.page) await s.page.close();

  await seed.evaluate(async (origin) => {
    const c = globalThis.browser ?? globalThis.chrome, k = 'habeas:config', cfg = (await c.storage.local.get(k))[k];
    cfg.sinks.push({ id: 'dav', type: 'webdav', url: origin + '/dav' }); await c.storage.local.set({ [k]: cfg });
  }, origin);
  const f = await opened(() => ask('show-document', { source: 'shop:', internalId: 's1' }));
  const fr = f.page && f.page.frames().find((x) => x !== f.page.mainFrame());
  check('a document that can be read back still opens itself', !!fr && (await fr.innerText('body')).includes('DOCUMENTO DE PRUEBA'), f.page ? (await f.page.innerText('body')).slice(0, 160) : '');
  if (f.page) await f.page.close();
  stored = false;
  const g = await opened(() => ask('show-document', { source: 'shop:', internalId: 's1' }));
  const gt = g.page ? await g.page.innerText('body') : '';
  check('one that is no longer there gives the card, with where it looked', gt.includes('Tienda del Barrio') && gt.includes(await msg('entry_unreadable')) && /s1\.pdf/.test(await g.page.locator('details pre').textContent().catch(() => '')));
  if (g.page) await g.page.close();

  const before = ctx.pages().length, no = [];
  for (const [source, internalId] of [['shop:', 's2'], ['shop:', 'nope'], ['ghost:', 'x'], ['shop:', 'constructor']]) no.push(JSON.stringify(await ask('show-document', { source, internalId })));
  await app.waitForTimeout(500);
  check('not handed over and non-existent are the same refusal, and open nothing', no.every((x) => x === denied) && ctx.pages().length === before, no.join(' '));

  const p = await opened(() => ask('query', { ref: 'm1', query: { amount: -9.99, amountTolerance: 0.01, dateFrom: '2026-05-01', dateTo: '2026-05-31' } }));
  check('the page learns only that something was shown', JSON.stringify(p.res) === shown, JSON.stringify(p.res));
  if (p.page) {
    const rows = await p.page.locator('.cand').allInnerTexts(); const none = await msg('entry_tag_no_document');
    check('the useful entries come first and survive the cut', rows.length === 60 && rows.slice(0, 2).some((x) => x.includes('Librería Ficticia')) && rows.slice(0, 2).some((x) => x.includes('Tienda del Barrio')), `${rows.length} rows`);
    const wr = rows.find((x) => x.includes('Librería Ficticia')) || '', sr = rows.find((x) => x.includes('Tienda del Barrio')) || '';
    check('description and the no-document mark, only where known', !!none && wr.includes('dos libros') && wr.includes(none) && !sr.includes(none));
    check('picker text is never markup', (await p.page.locator('.cand img').count()) === 0);
    if (process.env.SHOTS) await p.page.screenshot({ path: process.env.SHOTS + '/picker.png' });
    await p.page.close();
  } else check('the picker opened', false);

  // The same archive, now on a slow server with one source down.
  const items = (...rs) => ({ meta: {}, items: Object.fromEntries(rs.map((x) => [x.internalId, { record: x, at: '2026-06-01T00:00:00Z' }])) });
  store.wallet = items({ internalId: 'w1', date: '2026-05-04', amount: -9.99, currency: 'EUR', counterparty: 'Librería Ficticia' });
  store.shop = items({ internalId: 's1', date: '2026-05-03', total: 9.99, currency: 'EUR', store: { name: 'Tienda del Barrio' } }, { internalId: 's9', date: '2026-02-01', total: 77.5, currency: 'EUR', store: { name: 'Tienda del Barrio' }, number: 'T-9' });
  store.bank = items({ internalId: 'b1', date: '2026-05-05', amount: -9.99, currency: 'EUR', description: 'COMPRA TARJETA' });
  Object.assign(wait, { wallet: 300, shop: 600, bank: 4000, down: -200 });
  await seed.evaluate(async (origin) => {
    const c = globalThis.browser ?? globalThis.chrome, get = async (k) => (await c.storage.local.get(k))[k];
    const cfg = await get('habeas:config'), src = await get('habeas:sources');
    cfg.datasources.push({ id: 'down', adapter: 'down', enabled: true, options: {} });
    src.push({ ...src.find((x) => x.id === 'shop'), id: 'down', service: 'down', name: 'Fuente Caída', match: ['https://www.down.example/*'], domain: 'down.example', api: { ...src.find((x) => x.id === 'shop').api, host: 'https://www.down.example' } });
    await c.storage.local.set({ 'habeas:config': cfg, 'habeas:sources': src, 'habeas:store': { backend: 'http', url: origin + '/store' } });
    const { markPointed } = await import(c.runtime.getURL('src/lib/state.js'));
    await markPointed('bank', cfg.sinks.find((x) => x.type === 'http').id, ['b1', 'b-gone']);
  }, origin);
  const query = { amount: -9.99, amountTolerance: 0.01, currency: 'EUR', dateFrom: '2026-05-01', dateTo: '2026-05-31' };
  const picker = async () => { const next = ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null); const res = await ask('query', { ref: 'm2', query }); const page = await next; if (page) page.setDefaultTimeout(6000); return { res, page }; };
  const vis = (pg, sel) => pg.locator(sel).isVisible();

  const c1 = await picker();
  await c1.page.waitForSelector('#f-amount');
  check('cancel works while it is still searching', await vis(c1.page, '#spin') && await Promise.all([c1.page.waitForEvent('close', { timeout: 3000 }), c1.page.click('#cancel')]).then(() => true, () => false));

  const { page: q } = await picker();
  await q.waitForSelector('#f-source option:nth-child(5)', { state: 'attached' });
  const val = (id) => q.locator(id).inputValue();
  check('what is searched and where, from the first moment', await vis(q, '#spin') && await val('#f-amount') === '9.99' && await val('#f-tol') === '0.01' && await val('#f-from') === '2026-05-01' && await val('#f-to') === '2026-05-31' && await val('#f-source') === '');
  check('progress is announced', (await q.locator('#progress').getAttribute('role')) === 'status' && /\d+ \S+ 4/.test(await q.innerText('#progress')), await q.innerText('#progress'));
  await q.waitForFunction(() => document.querySelectorAll('.cand').length === 2);
  check('results come while it goes on searching', await vis(q, '#spin') && (await q.innerText('#progress')).includes('Banco Inventado'), await q.innerText('#progress'));
  await q.locator('.cand', { hasText: 'Tienda del Barrio' }).locator('input').check();
  if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/searching.png' });
  await q.waitForFunction(() => document.querySelectorAll('.cand').length === 3);
  await q.waitForSelector('#spin', { state: 'hidden' });
  check('a tick survives later results, and the source that failed is named', await q.locator('.cand', { hasText: 'Tienda del Barrio' }).locator('input').isChecked() && (await q.innerText('#failed')).includes('Fuente Caída'));
  if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/done.png' });

  await q.fill('#f-amount', '12345'); await q.selectOption('#f-source', 'shop'); await q.click('#search');
  await q.waitForSelector('#empty', { state: 'visible' });
  check('a new search drops what was ticked, and says what found nothing', await q.locator('#route').isDisabled() && /12\D?345/.test(await q.innerText('#empty')) && (await q.innerText('#empty')).includes('Tienda Inventada') && await q.locator('.cand').count() === 0, await q.innerText('#empty'));
  await q.selectOption('#f-source', 'down'); await q.click('#search');
  await q.waitForFunction(() => document.querySelector('#failed').textContent.includes('Fuente Caída') && document.querySelector('#spin').hidden);
  check('"nothing found" is not claimed over what could not be read', !(await vis(q, '#empty')));

  await q.selectOption('#f-source', 'bank'); await q.click('#search'); // slow, and replaced before it answers
  await q.fill('#f-amount', ''); await q.fill('#f-from', ''); await q.fill('#f-text', 't-9'); await q.selectOption('#f-source', ''); wait.bank = 100; await q.click('#search');
  await q.waitForSelector('#spin', { state: 'hidden' }); await q.waitForTimeout(4200);
  const wide = await q.locator('.cand').allInnerTexts();
  check('widened without going back, and the replaced search does not slip in', wide.length === 1 && wide[0].includes('T-9'), wide.join(' / '));
  await q.fill('#f-from', '2026-06-30'); await q.click('#search'); await q.waitForTimeout(200);
  check('dates the wrong way round are not searched', await q.locator('.cand').count() === 1);
  await q.locator('.cand input').check(); await q.click('#route');
  await q.waitForEvent('close', { timeout: 6000 }).catch(() => {});
  check('only what was ticked is linked, with the original reference', posted.length === 1 && /"ref": ?"m2"/.test(posted[0]) && /"internalId": ?"s9"/.test(posted[0]) && !/"w1"|"b1"|"s1"|77\.5|12345/.test(posted[0]), posted.join().slice(0, 300));

  wait.bank = 4000; const t0 = Date.now(); let took;
  const v = await opened(async () => { const x = await ask('show-document', { source: 'bank:', internalId: 'b1' }); took = Date.now() - t0; return x; });
  check('a slow archive does not hold the answer to «show»', JSON.stringify(v.res) === shown && took < 2000, took + ' ms');
  check('it says it is loading meanwhile', !!v.page && await v.page.locator('[role=status] .spinner').isVisible());
  if (process.env.SHOTS) await v.page.screenshot({ path: process.env.SHOTS + '/loading.png' });
  await v.page.waitForSelector('.entry', { timeout: 20000 }).catch(() => {});
  check('and then the entry', (await v.page.innerText('body')).includes('COMPRA TARJETA') && await v.page.locator('.spinner').count() === 0);
  await v.page.close(); wait.bank = 0;
  const x = await opened(() => ask('show-document', { source: 'bank:', internalId: 'b-gone' }));
  check('one that has left the archive is explained by Habeas itself', JSON.stringify(x.res) === shown && (await x.page.innerText('body')).includes(await msg('entry_not_found')));
} finally { await close(); server.close(); }

console.log(`\nentry-card: ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.length >= 28 && results.every(Boolean) ? 0 : 1);
