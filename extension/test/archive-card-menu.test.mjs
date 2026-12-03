// A document's options menu ("⋯") in the Archive. Sending documents to one destination used to be reachable only
// by entering selection mode (a long-press or the "Select" button), and both were easy to miss: the maintainer
// himself had forgotten the feature existed. Every card now carries a visible "⋯" whose menu gathers what can be
// done with THAT document — view its file in each destination that holds it, send it to each compatible
// destination, start a multi-selection with it (batch actions), see its details. The same menu, trimmed to what
// makes sense there, sits in the document's detail panel and in the file preview, so sending is reachable from
// wherever the document is being looked at. Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardClickAction, docMenuItems } from '../src/ui/cardclick.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const sinks = [{ id: 'demo-books' }, { id: 'demo-folder' }];
const files = [{ sink: 'demo-folder', ext: 'pdf' }, { sink: 'demo-folder', ext: 'xls' }];

test('outside selection: the ⋯ button opens the menu, the rest of the card opens the details', () => {
  assert.equal(cardClickAction({ selecting: false, onMenu: true }), 'menu');
  assert.equal(cardClickAction({ selecting: false, onMenu: false }), 'open');
});

test('while selecting: a click anywhere on the card toggles it (the ⋯ button included)', () => {
  assert.equal(cardClickAction({ selecting: true, onMenu: false }), 'toggle');
  assert.equal(cardClickAction({ selecting: true, onMenu: true }), 'toggle');
});

test('card menu: view each held file, send to each destination, select several, details — in that order', () => {
  assert.deepEqual(docMenuItems({ sinks, files, where: 'card' }), [
    { act: 'view', sink: 'demo-folder', ext: 'pdf' },
    { act: 'view', sink: 'demo-folder', ext: 'xls' },
    { act: 'send', sink: 'demo-books' },
    { act: 'send', sink: 'demo-folder' },
    { act: 'select' },
    { act: 'open' },
  ]);
});

test('a movement with no file and no destination still offers selection and details', () => {
  assert.deepEqual(docMenuItems({ sinks: [], files: [], where: 'card' }), [{ act: 'select' }, { act: 'open' }]);
  assert.deepEqual(docMenuItems(), [{ act: 'select' }, { act: 'open' }]);
});

test('inside the detail panel: no "details" (already open) and no batch selection; sending is there', () => {
  assert.deepEqual(docMenuItems({ sinks, files, where: 'drawer' }), [
    { act: 'view', sink: 'demo-folder', ext: 'pdf' },
    { act: 'view', sink: 'demo-folder', ext: 'xls' },
    { act: 'send', sink: 'demo-books' },
    { act: 'send', sink: 'demo-folder' },
  ]);
});

test('inside the file preview: only sending (the file is already on screen)', () => {
  assert.deepEqual(docMenuItems({ sinks, files, where: 'preview' }), [
    { act: 'send', sink: 'demo-books' },
    { act: 'send', sink: 'demo-folder' },
  ]);
});

test('every card renders a labelled ⋯ button that opens a menu; it is hidden while selecting', () => {
  const js = read('src/ui/archive.js');
  assert.match(js, /<span class="kebab" role="button" tabindex="0" aria-haspopup="menu" aria-label="\$\{esc\(t\('archive_doc_options'\)\)\}"/);
  const html = read('src/ui/archive.html');
  assert.match(html, /\.selecting \.dcard \.kebab\{display:none\}/);
});

test('the detail panel and the preview carry the same ⋯ menu', () => {
  const html = read('src/ui/archive.html');
  assert.match(html, /<button class="x kebabbtn" id="dw-more" aria-haspopup="menu" data-i18n-aria-label="archive_doc_options"/);
  assert.match(html, /<button id="pv-more" class="kebabbtn" aria-haspopup="menu" data-i18n-aria-label="archive_doc_options"/);
  const js = read('src/ui/archive.js');
  assert.match(js, /openDocMenu\(\$\('#dw-more'\), r, 'drawer'\)/);
  assert.match(js, /openDocMenu\(\$\('#pv-more'\), PV_CTX\.r, 'preview'\)/);
});

test('the archive wires the decision and the menu', () => {
  const js = read('src/ui/archive.js');
  assert.match(js, /import \{ cardClickAction, docMenuItems \} from '\.\/cardclick\.js'/);
  assert.match(js, /cardClickAction\(\{ selecting: SELECTING, onMenu: !!ev\.target\.closest\('\.kebab'\) \}\)/);
  assert.match(js, /docMenuItems\(\{ sinks: compatibleSinks\(r\.adapter\), files: heldFiles\(r\), where \}\)/);
  // "Send to" from the menu sends exactly that one document through the same path as a multi-selection.
  assert.match(js, /sendDocs\(it\.sink, \[r\]\)/);
});

test('locale keys exist in both languages', () => {
  for (const l of ['en', 'es']) {
    const m = JSON.parse(read(`_locales/${l}/messages.json`));
    for (const k of ['archive_doc_options', 'archive_select_several', 'archive_details']) assert.ok(m[k] && m[k].message, `${l}:${k}`);
  }
});

test('applyI18n fills aria-label from data-i18n-aria-label (and the title, so the icon-only button has a tooltip)', async () => {
  globalThis.chrome = { i18n: { getMessage: (k) => (k === 'demo_key' ? 'Demo label' : ''), getUILanguage: () => 'en' } };
  const { applyI18n } = await import('../src/lib/i18n.js');
  const el = { dataset: { i18nAriaLabel: 'demo_key' }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, title: '' };
  const root = { querySelectorAll: (sel) => (sel === '[data-i18n-aria-label]' ? [el] : []) };
  globalThis.document = { documentElement: {} };
  applyI18n(root);
  assert.equal(el.attrs['aria-label'], 'Demo label');
  assert.equal(el.title, 'Demo label');
});
