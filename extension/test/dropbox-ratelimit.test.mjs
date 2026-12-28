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
const store = () => dropboxStore({ id: 'd', type: 'dropbox' });
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers });
const month = { items: { a: { record: { internalId: 'a', date: '2026-05-02' }, at: '1' } } };
// `answer(n, url)` may return a Response to use instead of the good one, for the n-th request.
function dropbox(answer = () => null) {
  const s = { n: 0, now: 0, top: 0, at: [] };
  globalThis.fetch = async (url, init) => {
    s.at.push(Date.now()); s.top = Math.max(s.top, ++s.now); const n = ++s.n;
    await new Promise((r) => setTimeout(r, 3)); s.now--;
    const odd = answer(n, String(url)); if (odd) return odd;
    if (String(url).includes('list_folder')) return json({ entries: [{ '.tag': 'file', name: '2026-05.json' }] });
    return JSON.parse(init.headers['Dropbox-API-Arg']).path.endsWith('2026-05.json') ? json(month) : json({}, 409);
  };
  return s;
}
const range = { from: '2026-05-01', to: '2026-05-31' };

test('told to wait, it waits what it is told and asks again', async () => {
  const s = dropbox((n) => (n === 1 ? json({}, 429, { 'Retry-After': '1' }) : null)), t = Date.now();
  const d = await store().loadRange('x', range);
  assert.deepEqual(Object.keys(d.items), ['a']); assert.ok(!d.__partial);
  assert.ok(Date.now() - t >= 950, 'waited'); assert.ok(s.at.slice(2).every((x) => x - s.at[0] >= 950), 'and so did every other request, not just the one refused');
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
