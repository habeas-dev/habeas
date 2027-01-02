// A site that answers 503 now and then (Amazon, seen live: the same request fails and works seconds later) is asked
// again after a growing wait, for every source. Bounded, and never when the answer is a check meant for a person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { netFetch } from '../src/runtime/inventory.js';
import { pacing } from '../src/lib/pacing.js';
import { makeDocGuard, siteBusy } from '../src/lib/docguard.js';

pacing.default = null; pacing.busy = { max: 4, baseMs: 10 };
const answer = (status, body = '') => ({ ok: status === 200, status, text: async () => body });
function site(...list) { const at = []; const net = async () => { at.push(Date.now()); const a = list[Math.min(at.length, list.length) - 1]; return typeof a === 'number' ? answer(a) : a; }; return { at, net }; }
const ask = (net, adapter = { id: 's' }, init) => netFetch(net, adapter)('https://s.example/x', init);

test('a busy answer is asked again, waiting longer each time', async () => {
  const { at, net } = site(503, 429, 503, 200);
  assert.equal((await ask(net)).status, 200); assert.equal(at.length, 4);
  const g = at.slice(1).map((t, i) => t - at[i]); assert.ok(g[0] >= 9 && g[1] >= 18 && g[2] >= 36, g.join());
});
test('bounded: a site that stays busy is left alone', async () => {
  const { at, net } = site(503); assert.equal((await ask(net)).status, 503); assert.equal(at.length, 5);
});
test('only a busy answer, only for reading, and never a check meant for a person', async () => {
  for (const s of [500, 404, 401, 403]) { const { at, net } = site(s, 200); await ask(net); assert.equal(at.length, 1, String(s)); }
  const p = site(503, 200); await ask(p.net, { id: 's' }, { method: 'POST' }); assert.equal(p.at.length, 1);
  const c = site(answer(503, '<form action="/errors/validateCaptcha">'), 200); await ask(c.net); assert.equal(c.at.length, 1);
});
test('a source that says how to retry a busy answer decides; its other retries stay', async () => {
  const a = site(503); await ask(a.net, { id: 's', retry: { status: [503], max: 1, delayMs: 1 } }); assert.equal(a.at.length, 2);
  const b = site(401, 503, 200); assert.equal((await ask(b.net, { id: 's', retry: { status: [401], max: 3, delayMs: 1 } })).status, 200);
});
test('in a run, a document the site was too busy for stays owed, and two in a row end the asking', () => {
  assert.equal(siteBusy(new Error('resolve 503 x')), true); assert.equal(siteBusy(new Error('pdf 500 x')), false);
  const g = makeDocGuard(); g.failed(new Error('pdf 503 ')); assert.equal(g.stalled, false); g.failed(new Error('resolve 429 ')); assert.equal(g.stalled, true);
  const src = readFileSync(new URL('../src/background.js', import.meta.url), 'utf8');
  const run = src.slice(src.indexOf('async function runRoute('), src.indexOf('// ---- Download planner'));
  assert.match(run, /timedOut = !!\(e && e\.timeout\) \|\| siteBusy\(e\);/);
  assert.match(run, /if \(k\.kind === 'document' && !timedOut && documentFailed\(e\)\) failedDocs\+\+;/);
});
