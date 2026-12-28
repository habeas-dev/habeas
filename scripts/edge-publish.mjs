#!/usr/bin/env node
// Publish the Edge package to Microsoft Edge Add-ons (Update REST API v1.1).
//
//   node scripts/edge-publish.mjs <package.zip> [notes-file] [version]
//
// With a version it does nothing when the store already serves it (the scheduled retry, store-retry.yml).
//
// Env: EDGE_PRODUCT_ID, EDGE_CLIENT_ID, EDGE_API_KEY.
//
// The API answers everything through an operation poll, and the difference between "still working",
// "already in review" and "genuinely broken" lives only in that payload. Two of its failures are not
// failures at all — NoModulesUpdated (the store already has this build) and InProgressSubmission (the
// previous version is still queued) — and treating them as errors would fail healthy releases the way
// Chrome's ITEM_NOT_UPDATABLE did for days. Everything else is reported loudly, with the validation
// errors verbatim, because a publish path that quietly does nothing is worse than no publish path.
export const BASE = 'https://api.addons.microsoftedge.microsoft.com/v1';

export const headers = (apiKey, clientId) => ({ Authorization: `ApiKey ${apiKey}`, 'X-ClientID': clientId });

/** `{ done, ok, note }` for an operation payload. Pure, so the decisions above are testable. */
export function classifyOperation(op) {
  if (!op || typeof op !== 'object' || !op.status) {
    return { done: true, ok: false, note: 'the API returned no operation status — treating as failed' };
  }
  if (op.status === 'InProgress') return { done: false, ok: true, note: 'in progress' };
  if (op.status === 'Succeeded') return { done: true, ok: true, note: op.message || 'succeeded' };

  // Failed — but two of these mean "nothing to do", not "something broke".
  if (op.errorCode === 'NoModulesUpdated') {
    return { done: true, ok: true, note: 'nothing to publish — the store already has this build' };
  }
  if (op.errorCode === 'InProgressSubmission') {
    return { done: true, ok: true, note: 'a submission is already in review — this build will wait its turn' };
  }
  const errs = Array.isArray(op.errors)
    ? op.errors.map((e) => (typeof e === 'string' ? e : e && e.message)).filter(Boolean).join(' · ')
    : '';
  return { done: true, ok: false, note: [op.errorCode, op.message, errs].filter(Boolean).join(' — ') };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function poll(io, url, h, label, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const res = await io.fetch(url, { headers: h });
    const body = await res.json().catch(() => null);
    const v = classifyOperation(body);
    if (v.done) return v;
    await io.sleep(5000);
  }
  return { done: true, ok: false, note: `${label}: still in progress after 5 minutes` };
}

const LIVE_URL = 'https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/clcjdklighbiegkncdicfbgkeahjmaoa';
/** The version users get today, or '' when the store does not say (it sometimes answers 200 with an empty body). */
export async function liveVersion(fetch, wait = sleep, tries = 4) {
  for (let i = 0; i < tries; i++) {
    if (i) await wait(3000);
    try { const v = (await (await fetch(LIVE_URL)).json()).version; if (v) return String(v); } catch (e) { /* ask again */ }
  }
  return '';
}

/** Upload and submit; returns the exit code. With `version`, first checks whether the store serves it already. */
export async function run({ zip, notesFile, version, env, fetch, read, sleep: wait = sleep, log = console.log }) {
  const { EDGE_PRODUCT_ID: product, EDGE_CLIENT_ID: clientId, EDGE_API_KEY: apiKey } = env;
  if (!product || !clientId || !apiKey) {
    log('EDGE_PRODUCT_ID / EDGE_CLIENT_ID / EDGE_API_KEY not set — refusing to pretend it published');
    return 2;
  }
  if (version) {
    const live = await liveVersion(fetch, wait);
    log(`the store serves ${live || 'an unknown version'}; the latest release is ${version}`);
    if (live === version) return 0;
  }
  const io = { fetch, sleep: wait };
  const h = headers(apiKey, clientId);

  const up = await fetch(`${BASE}/products/${product}/submissions/draft/package`, {
    method: 'POST', headers: { ...h, 'Content-Type': 'application/zip' }, body: read(zip),
  });
  if (up.status !== 202) { log(`upload failed: HTTP ${up.status} ${await up.text()}`); return 1; }
  const upV = await poll(io, `${BASE}/products/${product}/submissions/draft/package/operations/${up.headers.get('location')}`, h, 'upload');
  log('upload: ' + upV.note);
  if (!upV.ok) return 1;

  // Notes for certification are required on EVERY submission; the store flags submissions without them.
  const notes = notesFile ? read(notesFile, 'utf8') : 'Automated release. See the repository for build provenance.';
  const pub = await fetch(`${BASE}/products/${product}/submissions`, {
    method: 'POST', headers: { ...h, 'Content-Type': 'text/plain' }, body: notes,
  });
  if (pub.status !== 202) { log(`publish failed: HTTP ${pub.status} ${await pub.text()}`); return 1; }
  const pubV = await poll(io, `${BASE}/products/${product}/submissions/operations/${pub.headers.get('location')}`, h, 'publish');
  log('publish: ' + pubV.note);
  return pubV.ok ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [zip, notesFile, version] = process.argv.slice(2);
  if (!zip) { console.error('usage: edge-publish.mjs <package.zip> [notes-file] [version]'); process.exit(2); }
  const { readFileSync } = await import('node:fs');
  process.exit(await run({ zip, notesFile, version, env: process.env, fetch: globalThis.fetch, read: readFileSync }));
}
