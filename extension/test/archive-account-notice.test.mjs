// The Archive's notice for a new account the selection leaves out: one line per account, with the two answers.
// Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accNoticeHtml } from '../src/ui/accnotice.js';

const t = (k, subs) => `${k}(${(subs || []).join('|')})`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

test('no pending account → no notice', () => {
  assert.equal(accNoticeHtml({}, 'Acme', t, esc), '');
  assert.equal(accNoticeHtml({ groupsPending: [] }, 'Acme', t, esc), '');
});

test('each pending account gets a line with include / leave-out buttons carrying its label', () => {
  const html = accNoticeHtml({ groupsPending: [{ id: 'x', label: 'Acme Platinum 4444' }, { id: 'y', label: 'Acme <Gold> 5555' }] }, 'Acme', t, esc);
  assert.match(html, /archive_acc_new_banner\(Acme\|Acme Platinum 4444\)/);
  assert.match(html, /data-accinc="Acme Platinum 4444"/);
  assert.match(html, /data-accout="Acme Platinum 4444"/);
  assert.ok(!html.includes('<Gold>'), 'labels are escaped');
});

test('after a listing: what account continuity did, in one line (empty when nothing)', async () => {
  const { accountNoticeText } = await import('../src/ui/accnotice.js');
  assert.equal(accountNoticeText(undefined, 'Acme', t), '');
  assert.equal(accountNoticeText({ successors: [], newGroups: [] }, 'Acme', t), '');
  assert.equal(accountNoticeText({ successors: [{ from: 'Acme Classic 1111', to: 'Acme Classic 2222' }], newGroups: [] }, 'Acme', t),
    'notify_card_successor(Acme|Acme Classic 2222|Acme Classic 1111)');
  assert.equal(accountNoticeText({ successors: [], newGroups: [{ label: 'A 1' }, { label: 'B 2' }] }, 'Acme', t), 'notify_account_new(Acme|A 1, B 2)');
});
