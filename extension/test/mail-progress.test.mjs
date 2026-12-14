// What the Mailboxes screen says while a search runs, from the progress the background reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressMessage } from '../src/lib/mailprogress.js';

const t = (key, subs) => key + (subs ? '(' + subs.join('|') + ')' : '');

test('each phase reads as a message, with its figures', () => {
  assert.equal(progressMessage({ phase: 'session' }, t), 'mail_progress_session');
  assert.equal(progressMessage({ phase: 'search', found: 120, since: '2026-03-15' }, t, 'es'), 'mail_progress_search(120|marzo de 2026)');
  assert.equal(progressMessage({ phase: 'read', done: 3, total: 40 }, t), 'mail_progress_read(3|40)');
  assert.equal(progressMessage({ phase: 'sort' }, t), 'mail_progress_sort');
  assert.equal(progressMessage(null, t), '');
  assert.equal(progressMessage({ phase: 'unknown' }, t), '');
});
