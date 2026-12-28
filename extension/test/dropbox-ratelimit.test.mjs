// Searching the archive asks Dropbox for many files at once. Dropbox answers 429 with a Retry-After to whoever goes
// too fast; Habeas took that for a file it could not read, so a search came back with sources "not read in full".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey } from '../src/lib/crypto.js';

const LOCAL = {};
globalThis.chrome = { storage: { local: { get: async (k) => ({ [k]: LOCAL[k] }), set: async (o) => { Object.assign(LOCAL, o); }, remove: async (k) => { delete LOCAL[k]; } } } };
const { _setKeyProvider, encryptString } = await import('../src/lib/secrets.js');
const KEY = await generateSecretKey(); _setKeyProvider(async () => KEY);
const { dropboxStore } = await import('../src/sinks/dropbox.js');
LOCAL['dbx:d'] = { tokenEnc: await encryptString('synthetic-token'), expiresAt: Date.now() + 3600e3 };
let runs = 0; // each mock serves a folder of its own: the archive's listing is remembered for a moment
const store = () => dropboxStore({ id: 'd', type: 'dropbox', rootFolderName: 'r' + runs });
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers });
const month = { items: { a: { record: { internalId: 'a', date: '2026-05-02' }, at: '1' } } };
// `answer(n, url)` may return a Response to use instead of the good one, for the n-th request.
function dropbox(answer = () => null) {
  const s = { id: ++runs, n: 0, now: 0, top: 0, at: [] };
  globalThis.fetch = async (url, init) => {
    s.at.push(Date.now()); s.top = Math.max(s.top, ++s.now); const n = ++s.n;
    await new Promise((r) => setTimeout(r, 3)); s.now--;
    const odd = answer(n, String(url)); if (odd) return odd;
    if (String(url).includes('list_folder')) return json({ entries: ['x', ...Array.from({ length: 30 }, (_, i) => 's' + i)].map((id) => ({ '.tag': 'file', name: '2026-05.json', path_lower: `/r${s.id}/_store/${id}/2026-05.json` })) });
    return JSON.parse(init.headers['Dropbox-API-Arg']).path.endsWith('2026-05.json') ? json(month) : json({}, 409);
  };
  return s;
}
const range = { from: '2026-05-01', to: '2026-05-31' };

test('told to wait, it waits what it is told and asks again', async () => {
  const s = dropbox((n) => (n === 2 ? json({}, 429, { 'Retry-After': '1' }) : null)); // 1 = the listing
  const all = await Promise.all(Array.from({ length: 14 }, (_, i) => store().loadRange('s' + i, range)));
  assert.ok(all.every((d) => d.items.a && !d.__partial)); assert.equal(s.n, 16);
  assert.ok(s.at.slice(-3).every((x) => x - s.at[1] >= 950), 'the refused one waited, and so did those not yet sent');
});

test('it never has more than eight requests in the air, however many sources are read', async () => {
  const s = dropbox();
  const all = await Promise.all(Array.from({ length: 30 }, (_, i) => store().loadRange('s' + i, range)));
  assert.ok(all.every((d) => d.items.a && !d.__partial)); assert.ok(s.top <= 8 && s.top > 3, String(s.top));
});

test('refused time after time, it gives up and says why instead of passing it off as empty', async () => {
  const s = dropbox((n, url) => (url.includes('list_folder') ? null : json({}, 429, { 'Retry-After': '0' })));
  const d = await store().loadRange('x', range);
  assert.equal(d.__partial, true); assert.match(d.__why, /429/); assert.ok(s.n <= 12, `${s.n} requests`);
});

test('any other error is not retried', async () => {
  const s = dropbox(() => json({}, 401));
  await assert.rejects(store().loadRange('x', range), /401/); assert.ok(s.n <= 2);
});

// Two requests per source just to learn which files exist were most of a search. One listing of the whole archive
// says it for all of them.
function archive({ pages = 1, fail = 0 } = {}) {
  const files = { '/_store/a/2026-05.json': month, '/_store/a/2025-01.json': { items: {} }, '/_store/a/_meta.json': { meta: {} }, '/_store/B-Two/2026-05.json': month, '/_store/old.json': month };
  const s = { list: 0, download: [] };
  const entries = Object.keys(files).map((p) => ({ '.tag': 'file', name: p.split('/').pop(), path_lower: p.toLowerCase(), path_display: p }));
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('list_folder')) {
      s.list++; if (fail-- > 0) return json({}, 500);
      const more = u.endsWith('/continue') ? Number(JSON.parse(init.body).cursor) : 0, size = Math.ceil(entries.length / pages);
      if (!more) assert.deepEqual([JSON.parse(init.body).recursive, JSON.parse(init.body).path], [true, '/_store']);
      return json({ entries: entries.slice(more * size, (more + 1) * size), has_more: more + 1 < pages, cursor: String(more + 1) });
    }
    const path = JSON.parse(init.headers['Dropbox-API-Arg']).path; s.download.push(path);
    return files[path] ? json(files[path]) : json({}, 409);
  };
  return s;
}
const fresh = (n) => ({ id: 'd', type: 'dropbox', rootFolderName: n }); // a folder of its own: the listing is remembered for a moment

test('one listing serves every source, and only files that exist are asked for', async () => {
  const s = archive({ pages: 3 }), st = () => dropboxStore({ id: 'd', type: 'dropbox', rootFolderName: '' });
  const [a, b, old, none] = await Promise.all(['a', 'B-Two', 'old', 'none'].map((id) => st().loadRange(id, range)));
  assert.equal(s.list, 3, 'one listing, in its three pages');
  assert.deepEqual(s.download.sort(), ['/_store/B-Two/2026-05.json', '/_store/a/2026-05.json', '/_store/old.json']);
  assert.ok(a.items.a && b.items.a && old.items.a); assert.equal(none, null);
});

test('a listing that fails is an error, not an empty archive, and is asked for again next time', async () => {
  const s = archive({ fail: 1 }); globalThis.fetch = ((f) => (u, i) => f(u, i && i.body && String(u).includes('list_folder') ? { ...i, body: i.body.replace('/X/_store', '/_store') } : i))(globalThis.fetch);
  await assert.rejects(dropboxStore(fresh('X')).loadRange('a', range), /500/);
  await dropboxStore(fresh('X')).loadRange('a', range); assert.equal(s.list, 2);
});

test('opening a source in full does not use the remembered listing', async () => {
  const s = archive(); let asked = 0; const f = globalThis.fetch;
  globalThis.fetch = async (u, i) => (String(u).includes('list_folder') ? (asked++, assert.ok(!JSON.parse(i.body).recursive), json({ entries: [{ '.tag': 'file', name: '2026-05.json' }] })) : f(u, i));
  assert.ok((await dropboxStore({ id: 'd', type: 'dropbox' }).loadSource('a', { interactive: false })).items.a); assert.equal(asked, 1); assert.equal(s.list, 0);
});

// A 409 to the first request means the folder is not there. To a later page it means the cursor is no longer good
// (the archive changed meanwhile): what was listed so far is NOT the whole archive.
function pagedWithReset(resets) {
  const s = { first: 0, next: 0 };
  const file = (id) => ({ '.tag': 'file', name: '2026-05.json', path_lower: `/_store/${id}/2026-05.json` });
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/continue')) { s.next++; return resets-- > 0 ? json({ error: { '.tag': 'reset' } }, 409) : json({ entries: [file('late')], has_more: false }); }
    if (u.includes('list_folder')) { s.first++; return json({ entries: [file('early')], has_more: true, cursor: 'c' }); }
    return json(month);
  };
  return s;
}
const other = (id) => dropboxStore({ id, type: 'dropbox', rootFolderName: '' });

test('a listing cut short by a cursor reset starts again', async () => {
  LOCAL['dbx:r1'] = LOCAL['dbx:d'];
  const s = pagedWithReset(1);
  assert.ok((await other('r1').loadRange('late', range)).items.a);
  assert.deepEqual(s, { first: 2, next: 2 });
});

test('reset again, it is an error and never a short list taken for the whole', async () => {
  LOCAL['dbx:r2'] = LOCAL['dbx:d'];
  const s = pagedWithReset(9);
  await assert.rejects(other('r2').loadRange('late', range), /409/);
  assert.equal(s.first, 2);
});
