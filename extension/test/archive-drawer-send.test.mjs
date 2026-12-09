// Sending ONE document to ONE destination from its detail panel. The selection bar already sends picked
// documents, but from inside a document there was no way to send it anywhere, and no way to tell which
// destinations already hold it. The panel now lists every destination that accepts this source, says for each
// whether it already has the document (from the delivery ledger), and offers "Send" or "Send again".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docSinkStatus } from '../src/ui/docsinks.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('one row per compatible destination, in its configured order, marked by whether it has the document', () => {
  const sinks = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const rows = docSinkStatus(sinks, [{ id: 'c' }, { id: 'a' }]);
  assert.deepEqual(rows.map((x) => [x.sink.id, x.has]), [['a', true], ['b', false], ['c', true]]);
});

test('nothing delivered → every destination is "not sent"; no destinations → no rows', () => {
  assert.deepEqual(docSinkStatus([{ id: 'a' }], []).map((x) => x.has), [false]);
  assert.deepEqual(docSinkStatus([], [{ id: 'a' }]), []);
  assert.deepEqual(docSinkStatus(undefined, undefined), []);
});

test('the drawer renders the send block and wires it to the shared send path', () => {
  const js = read('src/ui/archive.js');
  assert.match(js, /import \{ docSinkStatus \} from '\.\/docsinks\.js'/);
  assert.match(js, /docSinkStatus\(compatibleSinks\(r\.adapter\), r\.delivered\)/);
  assert.match(js, /data-dwsend="/);
  assert.match(js, /async function sendDocs\(sinkId, rows, opts = \{\}\)/, 'one send path for the bar and the panel');
  assert.match(js, /sendDocs\(sinkId, CURDOCS\.filter\(\(r\) => PICKED\.has\(r\.internalId\)\), opts\)/);
  assert.match(js, /sendDocs\(el\.dataset\.dwsend, \[r\]\)/);
});

test('the send block has its styles', () => {
  const html = read('src/ui/archive.html');
  assert.match(html, /\.dwsinks\{/);
  assert.match(html, /\.dwsink \.has\{/);
});

test('locale keys exist in both languages', () => {
  for (const l of ['en', 'es']) {
    const m = JSON.parse(read(`_locales/${l}/messages.json`));
    for (const k of ['archive_dw_send_head', 'archive_dw_has', 'archive_dw_missing', 'archive_dw_send', 'archive_dw_resend']) {
      assert.ok(m[k] && m[k].message, `${l}: ${k}`);
    }
  }
});
