// Edge refuses a new submission while another is under review, and nothing tried again: a release could stay uploaded
// but never submitted. The scheduled retry submits it once the queue clears, and stops when the store serves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run, liveVersion } from '../../scripts/edge-publish.mjs';

const env = { EDGE_PRODUCT_ID: 'p', EDGE_CLIENT_ID: 'c', EDGE_API_KEY: 'k' };
const reply = (status, body, location) => ({ status, ok: status < 300, headers: { get: () => location || null }, text: async () => String(body ?? ''), json: async () => { if (typeof body !== 'object') throw new Error('not json'); return body; } });
// A stand-in for the store: what it serves, and how each operation ends.
function store({ live, upload = { status: 'Succeeded' }, publish = { status: 'Succeeded' } }) {
  const calls = [];
  const fetch = async (url, o = {}) => {
    const m = o.method || 'GET';
    if (url.includes('getproductdetailsbycrxid')) { calls.push('live'); return typeof live === 'function' ? live() : reply(200, { version: live }); }
    if (m === 'POST') { const up = url.endsWith('/package'); calls.push(up ? 'upload' : 'submit'); return reply(202, '', up ? 'u1' : 's1'); }
    return reply(200, url.includes('/package/') ? upload : publish);
  };
  return { calls, go: (version) => run({ zip: 'x.zip', version, env, fetch, read: () => 'bytes', sleep: async () => {}, log: () => {} }) };
}
const sent = (s) => s.calls.filter((c) => c !== 'live');

test('the store already serves the release → nothing is sent', async () => {
  const s = store({ live: '9.9.9' });
  assert.equal(await s.go('9.9.9'), 0); assert.deepEqual(sent(s), []);
});

test('the store is behind → uploaded and submitted', async () => {
  const s = store({ live: '9.9.8' });
  assert.equal(await s.go('9.9.9'), 0); assert.deepEqual(sent(s), ['upload', 'submit']);
});

test('the package was uploaded on release day and never submitted → it is submitted now', async () => {
  const s = store({ live: '9.9.8', upload: { status: 'Failed', errorCode: 'NoModulesUpdated' } });
  assert.equal(await s.go('9.9.9'), 0); assert.deepEqual(sent(s), ['upload', 'submit']);
});

test('still under review → not a failure, the next run tries again', async () => {
  assert.equal(await store({ live: '9.9.8', publish: { status: 'Failed', errorCode: 'InProgressSubmission' } }).go('9.9.9'), 0);
});

test('a real refusal is reported as a failure', async () => {
  assert.equal(await store({ live: '9.9.8', publish: { status: 'Failed', errorCode: 'Whatever' } }).go('9.9.9'), 1);
});

test('on release day no version is given: it does not ask, it submits', async () => {
  const s = store({ live: '9.9.9' });
  assert.equal(await s.go(undefined), 0); assert.deepEqual(s.calls, ['upload', 'submit']);
});

test('that endpoint sometimes answers 200 with nothing: asked again, and if it never answers the release is still tried', async () => {
  let n = 0;
  assert.equal(await liveVersion(async () => (++n < 3 ? reply(200, '') : reply(200, { version: '9.9.9' })), async () => {}), '9.9.9');
  const s = store({ live: () => reply(200, '') });
  assert.equal(await s.go('9.9.9'), 0); assert.deepEqual(sent(s), ['upload', 'submit']);
});

test('the scheduled workflow runs it with the Edge package and the version of the release', () => {
  const job = readFileSync(new URL('../../.github/workflows/store-retry.yml', import.meta.url), 'utf8').split(/^  edge-retry:$/m)[1] || '';
  assert.match(job, /--pattern 'habeas-edge-\*\.zip'/);
  assert.match(job, /node scripts\/edge-publish\.mjs "\$zip" \.github\/edge-certification-notes\.txt "\$\{tag#v\}"/);
  assert.doesNotMatch(job, /continue-on-error/, 'a real failure must be seen');
  assert.match(job, /set -o pipefail[\s\S]*\| tee/, 'nor may the pipe swallow it: Actions runs bash without pipefail');
});
