import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupNounOf, nounKey } from '../src/lib/groupnoun.js';

test('groupNoun picks the wording key; accounts stay the default', () => {
  assert.equal(groupNounOf([{}]), 'account');
  assert.equal(groupNounOf([{ groupNoun: 'contract' }]), 'contract');
  assert.equal(groupNounOf([{ groupNoun: 'nonsense' }]), 'account');
  assert.equal(nounKey('accounts_pick_title', [{ groupNoun: 'card' }]), 'accounts_pick_title_card');
  assert.equal(nounKey('accounts_pick_title', [{}]), 'accounts_pick_title');
});

test('every noun variant of the picker texts exists in English and Spanish', () => {
  for (const lang of ['en', 'es']) {
    const m = JSON.parse(readFileSync(new URL(`../_locales/${lang}/messages.json`, import.meta.url), 'utf8'));
    for (const k of ['accounts_pick_title', 'accounts_pick_sub']) for (const n of ['card', 'contract']) assert.ok(m[k + '_' + n], lang + ': ' + k + '_' + n);
  }
});
