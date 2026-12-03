// The Archive's selection checkboxes, always on show. Selecting documents (to send them to one destination, or to
// act on several at once) used to be reachable only through a long-press or the "Select" button, and both were
// easy to miss: the maintainer himself had forgotten the feature existed. Every card and every group header now
// shows its checkbox all the time; ticking one starts the selection with it, while a click anywhere else on a
// card still opens its details, as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardClickAction } from '../src/ui/cardclick.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('outside selection: the checkbox toggles that card (starting the selection), the rest opens the details', () => {
  assert.equal(cardClickAction({ selecting: false, onCheckbox: true }), 'toggle');
  assert.equal(cardClickAction({ selecting: false, onCheckbox: false }), 'open');
});

test('while selecting: a click anywhere on the card toggles it', () => {
  assert.equal(cardClickAction({ selecting: true, onCheckbox: true }), 'toggle');
  assert.equal(cardClickAction({ selecting: true, onCheckbox: false }), 'toggle');
});

test('card and group checkboxes are visible outside selection mode', () => {
  const html = read('src/ui/archive.html');
  const card = html.match(/\.dcard \.chk\{[^}]*\}/);
  const group = html.match(/\.mhead \.gchk\{[^}]*\}/);
  assert.ok(card && group, 'checkbox rules present');
  assert.doesNotMatch(card[0], /display:none/);
  assert.doesNotMatch(group[0], /display:none/);
});

test('the card checkbox is announced as a checkbox with its state', () => {
  const js = read('src/ui/archive.js');
  assert.match(js, /<span class="chk" role="checkbox" aria-checked="\$\{PICKED\.has\(r\.internalId\) \? 'true' : 'false'\}" aria-label="\$\{esc\(t\('archive_select_doc'\)\)\}"/);
});

test('the archive click handler uses the decision, and the group checkbox works outside selection mode', () => {
  const js = read('src/ui/archive.js');
  assert.match(js, /import \{ cardClickAction \} from '\.\/cardclick\.js'/);
  assert.match(js, /cardClickAction\(\{ selecting: SELECTING, onCheckbox: !!ev\.target\.closest\('\.chk'\) \}\)/);
  assert.doesNotMatch(js, /const gchk = ev\.target\.closest\('\[data-gchk\]'\); if \(gchk && SELECTING\)/);
  assert.doesNotMatch(js, /kebab|openDocMenu|cardmenu/, 'the "⋯" menu is gone');
});

test('locale key exists in both languages', () => {
  for (const l of ['en', 'es']) {
    const m = JSON.parse(read(`_locales/${l}/messages.json`));
    assert.ok(m.archive_select_doc && m.archive_select_doc.message, l);
  }
});
