// e2e: two computers with the same archive. What the first one set up in Mailboxes is there when the second opens it.
// Two real browsers with the real extension, a shared WebDAV archive, invented data.
import { createServer } from 'node:http';
import { launchExtension, getStore, waitStore } from './setup.mjs';

const results = [];
const check = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? ' — ' + d : ''}`); };
const disk = {}; let down = false;
const server = createServer(async (q, r) => {
  const path = decodeURIComponent(q.url.split('?')[0]).replace(/\/+$/, '');
  let b = ''; for await (const c of q) b += c;
  const end = (code, body = '') => { r.statusCode = code; r.end(body); };
  if (down) return end(503);
  if (q.method === 'PUT') { disk[path] = b; return end(201); }
  if (q.method === 'MKCOL') return end(201);
  if (q.method === 'DELETE') { delete disk[path]; return end(204); }
  if (q.method === 'PROPFIND') {
    const kids = new Set(Object.keys(disk).filter((p) => p.startsWith(path + '/')).map((p) => { const rest = p.slice(path.length + 1); return rest.includes('/') ? rest.split('/')[0] + '/' : rest; }));
    if (!kids.size) return end(404);
    return end(207, `<d:multistatus xmlns:d="DAV:">${[...kids].map((k) => `<d:response><d:href>${path}/${k}</d:href></d:response>`).join('')}</d:multistatus>`);
  }
  return disk[path] ? end(200, disk[path]) : end(404);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const sink = { id: 'nube', type: 'webdav', url: `http://localhost:${server.address().port}/dav` };
const mailFile = () => Object.entries(disk).find(([p]) => p.includes('/_mail/'));
const until = async (f) => { for (let i = 0; i < 60 && !f(); i++) await new Promise((r) => setTimeout(r, 250)); return f(); };

const [A, B] = await Promise.all([launchExtension(), launchExtension()]);
const errors = []; for (const x of [A, B]) x.page.on('pageerror', (e) => errors.push(e.message));
const D1 = '2026-01-10T10:00:00.000Z';
try {
  await A.page.evaluate(async ([sink, D1]) => {
    const { derivedSource } = await import(chrome.runtime.getURL('src/lib/derived.js'));
    const entry = (id, from, subject, over) => ({ id, messageId: id, messageIdKind: 'header', from, subject, date: '2026-01-0' + id.slice(-1), attachment: { position: 1, name: 'f.pdf', mime: 'application/pdf' }, ...over });
    const idx = {};
    for (const n of [1, 2, 3]) idx['m' + n] = entry('m' + n, 'facturas@luz.example', 'Tu factura de la luz', { contract: 'C1' });
    for (const n of [4, 5, 6]) idx['m' + n] = entry('m' + n, 'facturas@gas.example', 'Tu factura del gas');
    idx.n7 = entry('n7', 'boletin@otra.example', 'ASUNTO AJENO', { attachment: null });
    await chrome.storage.local.set({
      'habeas:store': { backend: 'webdav', sinkId: 'nube' },
      'habeas:sources': [derivedSource({ id: 'mail-luz', name: 'Luz Inventada', service: 'facturas@luz.example', rule: { senders: ['facturas@luz.example'], subjects: ['^tu factura de la luz$'] } })],
      'habeas:collection:gmail-a': idx,
      'habeas:config': { version: 1, sinks: [sink], routes: [], datasources: [{ id: 'mail-luz', adapter: 'mail-luz', enabled: true, contracts: [{ id: 'C1', label: 'Casa del pueblo', aliases: ['C1'] }], groups: ['C1'], groupLabels: ['Casa del pueblo'] }],
        collections: [{ id: 'gmail-a', def: 'gmail', account: 'ana@example.test', enabled: true, lastScan: D1, entries: 6 }] },
    });
  }, [sink, D1]);
  check('the first computer leaves its mail setup and its index in the archive on its own', await until(() => mailFile() && Object.entries(disk).some(([p, v]) => p.includes('/_config/') && v.includes('ana@example.test'))), Object.keys(disk).join());

  // Updating to the version that shares the index: it is already there and nothing changes it, only the start-up.
  await new Promise((r) => setTimeout(r, 1500));
  await A.page.evaluate(() => chrome.storage.local.remove('habeas:mail-index-synced')); delete disk[mailFile()[0]];
  const cdp = await A.context.newCDPSession(A.page); await cdp.send('ServiceWorker.enable'); await cdp.send('ServiceWorker.stopAllWorkers');
  await A.page.evaluate(() => { chrome.runtime.sendMessage({ type: 'habeas:wake-up' }).catch(() => {}); }); // any message starts it again
  check('an index found before this version is shared on start-up, without searching again', await until(mailFile));

  check('mail that is not an invoice does not go to the archive', !JSON.stringify(disk).includes('ASUNTO AJENO') && Object.keys(JSON.parse(mailFile()[1]).index).length === 6);
  await B.page.evaluate((sink) => chrome.storage.local.set({ 'habeas:store': { backend: 'webdav', sinkId: 'nube' }, 'habeas:config': { version: 1, datasources: [], sinks: [sink], routes: [] } }), sink);
  const p = B.page; p.setDefaultTimeout(10000);
  await p.reload(); await p.click('.onav [data-nav="mail"]');
  await p.waitForSelector('[data-mail-activate]');
  await p.waitForFunction(() => document.querySelectorAll('.mprop').length === 1);
  const text = await p.innerText('#mailboxes');
  check('the second one shows the mailbox with its address', text.includes('ana@example.test'), text);
  check('the source and the name given to its contract', text.includes('Luz Inventada') && (await p.inputValue('[data-ctr="C1"]')) === 'Casa del pueblo', text);
  check('and proposes only what was still pending', (await p.innerText('.mprop')).includes('gas.example'), text);
  const [c] = (await getStore(p, 'local', 'habeas:config')).collections;
  check('with the date of the last search', c.lastScan === D1 && c.entries === 6, JSON.stringify(c));

  await p.evaluate(() => { chrome.permissions.request = async () => true; }); // the browser's own prompt, the only thing skipped
  await p.click('[data-mail-activate]'); await p.waitForSelector('[data-mail-index]');
  check('activating it leaves one mailbox, ready to search', (await p.locator('.mbox').count()) === 1 && (await getStore(p, 'local', 'habeas:config')).collections[0].enabled === true);

  await p.click('[data-prop-dismiss]'); await p.waitForFunction(() => !document.querySelector('.mprop'));
  await until(() => Object.entries(disk).some(([f, v]) => f.includes('/_config/') && v.includes('gas.example')));
  await A.page.reload(); await A.page.click('.onav [data-nav="mail"]');
  const dis = await waitStore(A.page, 'local', 'habeas:config', (v) => (v.mailDismissed || []).length === 1);
  check('a sender ignored on the second is ignored on the first', (dis.mailDismissed || []).join() === 'gas.example', JSON.stringify(dis.mailDismissed));

  const before = mailFile()[1]; down = true;
  await p.evaluate(async () => { const k = 'habeas:collection:' + (await chrome.storage.local.get('habeas:config'))['habeas:config'].collections[0].id; await chrome.storage.local.set({ [k]: { z9: { id: 'z9', subject: 'Nueva', from: 'x@y.example', date: '2026-01-09', attachment: { position: 1, name: 'z.pdf' } } } }); });
  await p.waitForTimeout(6500); down = false;
  check('with the archive unreachable nothing in it is lost', mailFile()[1] === before);
  await p.reload(); await p.click('.onav [data-nav="mail"]');
  check('and afterwards both parts are together', await until(() => { const i = JSON.parse(mailFile()[1]).index; return i.z9 && i.m1; }));
  check('no page errors', !errors.length, errors.join(' | '));
} catch (e) { check('the run finishes', false, String(e.stack || e)); }
await Promise.all([A.close(), B.close()]); server.close();
console.log(`\nE2E (mail between computers): ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
