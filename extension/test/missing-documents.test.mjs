// "Download the missing documents": which ones are missing, and when to stop asking. Invented data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingDocs, missingByYear, makeRefusalGuard, documentAbsent, makeAbsentLog } from '../src/lib/missingdocs.js';

const NOW = Date.parse('2027-01-02T10:00:00Z');
const row = (o) => ({ internalId: 'x', record: { date: '2026-10-03' }, delivered: [{ id: 'dav', type: 'webdav' }], formats: [], _expects: ['pdf'], _scanned: true, ...o });
const ids = (rows) => missingDocs(rows, NOW).map((r) => r.internalId);

test('missing = already saved somewhere, its source gives documents, and none was found there', () => {
  assert.deepEqual(ids([
    row({ internalId: 'missing' }),
    row({ internalId: 'has-it', formats: [{ ext: 'pdf' }] }),
    row({ internalId: 'never-saved', delivered: [] }),
    row({ internalId: 'no-documents-by-design', _expects: [] }),
    row({ internalId: 'not-checked-yet', _scanned: false }),
    row({ internalId: 'one-of-two-formats', _expects: ['pdf', 'xls'], formats: [{ ext: 'xls' }] }),
  ]), ['missing']);
});

test('a destination that does not take documents is not owed any', () => {
  assert.deepEqual(ids([row({ delivered: [{ id: 'd', type: 'webdav', accepts: { artifacts: ['data'] } }] })]), []);
  assert.deepEqual(ids([row({ delivered: [{ id: 'd', type: 'webdav', accepts: { formats: ['json'] } }] })]), []);
});

test('what the site said it does not have is not asked for again for a while', () => {
  assert.deepEqual(ids([row({ _noDoc: '2026-12-20T00:00:00Z' })]), []);
  assert.deepEqual(ids([row({ _noDoc: '2026-08-01T00:00:00Z' })]), ['x'], 'but not never again: an invoice may be issued later');
});

test('counted by year, newest first', () => {
  const rows = [row({}), row({ record: { date: '2024-01-01' } }), row({ record: { date: '2026' } }), row({ record: {} })];
  assert.deepEqual(missingByYear(rows), [{ year: '2026', n: 2 }, { year: '2024', n: 1 }, { year: '', n: 1 }]);
});

test('a site that says stop (or stops answering) twice in a row is not asked again', () => {
  const g = makeRefusalGuard();
  g.failed(new Error('resolve 503 busy')); assert.equal(g.stalled, false);
  g.answered(); g.failed(new Error('pdf 429 ')); assert.equal(g.stalled, false);
  g.failed(new Error('pdf 500 ')); g.failed(new Error('resolve 503 ')); assert.equal(g.stalled, false, 'another error in between breaks the streak');
  g.failed(Object.assign(new Error('timed out'), { timeout: true })); assert.equal(g.stalled, true);
});

test('absent: the site answered and there is none. A failure is not an absence', () => {
  for (const m of ['no document for this item', 'pdf 404 ', 'pdf 406 x']) assert.equal(documentAbsent(new Error(m)), true, m);
  for (const m of ['resolve 503 ', 'document URL host not allowed: x', 'Failed to fetch']) assert.equal(documentAbsent(new Error(m)), false, m);
  assert.equal(documentAbsent(Object.assign(new Error('no document for this item'), { timeout: true })), false);
});

// A login page also answers without an invoice link: an absence only counts once a later document proves the session.
test('an absence is believed only when a document arrives after it', () => {
  const log = makeAbsentLog();
  log.absent('a'); log.absent('b'); assert.deepEqual(log.proven(), []);
  log.arrived(); log.absent('c');
  assert.deepEqual(log.proven(), ['a', 'b']);
});

test('both languages have every text of the button', () => {
  const load = (l) => JSON.parse(readFileSync(new URL(`../_locales/${l}/messages.json`, import.meta.url), 'utf8'));
  for (const k of ['archive_missing', 'archive_missing_hint', 'archive_missing_year', 'archive_missing_undated', 'archive_missing_all', 'archive_missing_none', 'archive_missing_ok', 'archive_missing_absent', 'archive_missing_nothing', 'err_docs_cut']) for (const l of ['en', 'es']) assert.ok(load(l)[k], l + ' ' + k);
});

test('an entry found in a mailbox is not asked of a website', () => {
  assert.deepEqual(ids([row({ record: { date: '2026-10-03', extra: { mailbox: 'gmail', messageId: '<a@b.example>' } } })]), []);
});
