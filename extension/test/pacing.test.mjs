// Every source pauses between requests to the same site, whether or not it says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { netFetch } from '../src/runtime/inventory.js';
import { pacing } from '../src/lib/pacing.js';

const ok = { ok: true, status: 200, text: async () => '', json: async () => ({}) };
const gaps = (at) => at.slice(1).map((t, i) => t - at[i]);
async function run(adapter, host, n, together) {
  const at = []; const NET = netFetch(async () => { at.push(Date.now()); return ok; }, adapter);
  const calls = Array.from({ length: n }, (_, i) => () => NET(`https://${host}/${i}`));
  if (together) await Promise.all(calls.map((c) => c())); else for (const c of calls) await c();
  return gaps(at);
}
pacing.default = { minMs: 60, jitterMs: 0 };

test('the shipped default is a real pause', () => {
  const src = readFileSync(new URL('../src/lib/pacing.js', import.meta.url), 'utf8');
  assert.ok(Number(/default: \{ minMs: (\d+)/.exec(src)[1]) >= 200);
});
test('a source that declares nothing is paced', async () => {
  for (const g of await run({ id: 'a' }, 'a.example', 3)) assert.ok(g >= 55, String(g));
});
test('requests made at once queue up', async () => {
  for (const g of await run({ id: 'b' }, 'b.example', 4, true)) assert.ok(g >= 55, String(g));
});
test('a source sets its own rhythm, or none', async () => {
  for (const g of await run({ id: 'c', throttle: { minMs: 120 } }, 'c.example', 2)) assert.ok(g >= 115, String(g));
  for (const g of await run({ id: 'd', throttle: { minMs: 0 } }, 'd.example', 3)) assert.ok(g < 40, String(g));
});
test('waiting for the turn does not count against the deadline of a request', async () => {
  const NET = netFetch(async () => ok, { id: 'e', timeoutMs: 50, throttle: { minMs: 120 } });
  await NET('https://e.example/1'); assert.equal((await NET('https://e.example/2')).ok, true);
});
