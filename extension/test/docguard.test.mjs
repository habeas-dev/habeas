// A service whose document endpoint stops answering must not hold a whole run hostage. Seen live on 2026-12-28:
// the listing came back in a second, every per-item detail hung until the 90 s deadline, and 291 items would have
// taken seven hours — with nothing saved until the 25th, and the ones that timed out marked as delivered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDocGuard, notArchived } from '../src/lib/docguard.js';
import { timedFetch } from '../src/lib/timeout.js';
import { fetchArtifact } from '../src/runtime/inventory.js';

const timeout = Object.assign(new Error('x timed out after 90s'), { timeout: true });

test('two timeouts in a row trip the guard; an answer in between resets it', () => {
  const g = makeDocGuard();
  g.failed(timeout); assert.equal(g.stalled, false);
  g.answered(); g.failed(timeout); assert.equal(g.stalled, false);
  g.failed(timeout); assert.equal(g.stalled, true);
});

test('an error the service did answer is not a stall', () => {
  const g = makeDocGuard();
  for (let i = 0; i < 5; i++) g.failed(new Error('detail 406'));
  assert.equal(g.stalled, false);
  g.failed(timeout); g.failed(new Error('detail 500')); g.failed(timeout);
  assert.equal(g.stalled, false, 'an HTTP error is an answer');
});

test('a detail that never answers reaches the guard as a timeout, through the real fetch path', async () => {
  const adapter = { id: 'shop', timeoutMs: 20, auth: { mode: 'cookie', replayHeaders: [] }, api: { host: 'https://www.shop.example', detail: { path: '/d/{internalId}' } } };
  const g = makeDocGuard();
  for (const id of ['a', 'b']) {
    try { await fetchArtifact(adapter, { byPath: {}, merged: {} }, { internalId: id }, () => new Promise(() => {}), null, 'data'); assert.fail('must time out'); }
    catch (e) { g.failed(e); }
  }
  assert.equal(g.stalled, true);
  assert.equal(typeof timedFetch, 'function');
});

const src = readFileSync(new URL('../src/background.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('async function runRoute('), src.indexOf('// ---- Download planner'));

test('runRoute: a timed-out document stays owed, and a stalled service ends the loop with the records archived', () => {
  assert.match(body, /const guard = makeDocGuard\(\)/);
  assert.match(body, /if \(guard\.stalled\) \{ owed\.push\(d\); continue; \}/, 'once stalled, the rest are owed without asking');
  assert.match(body, /if \(timedOut\) \{ owed\.push\(d\); continue; \}/, 'a timed-out document never enters the delivery batch');
  const store = body.indexOf('recordDelivered(sk, notArchived(owed, await archivedIds(sk), Object.keys(delivered).length > 0)');
  assert.ok(store > body.indexOf('await flushChunk(); // final partial chunk'), 'owed records reach the archive after the flush');
  assert.match(body, /if \(stalledDocs\)/, 'the run says so instead of ending as if complete');
});

// The archive keeps the LATEST write of a record, whole. An owed document only has its listing data, so writing it
// over an entry archived earlier with its details would lose them.
test('only owed records the archive does not hold are added; an archive that could not be read is left alone', () => {
  const owed = [{ internalId: 'a' }, { internalId: 'b' }, { internalId: 3 }];
  assert.deepEqual(notArchived(owed, new Set(['a', '3'])).map((d) => d.internalId), ['b']);
  assert.equal(notArchived(owed, new Set()).length, 3);
  assert.deepEqual(notArchived(owed, null), []);
  assert.deepEqual(notArchived(owed, new Set(), true), [], 'an empty archive after deliveries is a failed read');
});
