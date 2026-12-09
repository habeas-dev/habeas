// habeas.dev conversion events, named like every other project's site so one Umami view reads them all:
//   - `store` {store, item}: a click towards an extension store. Sent ALONGSIDE the existing `install`
//     event, not instead of it: the per-guide funnel is keyed on `install`, and renaming it would cut that
//     series in two.
//   - `outbound` {domain}: any link that leaves the site and is not already measured by its own event.
//     Replaces the one-off `github` event, which only covered one button.
// Umami's data attributes can fire ONE event per click, so a tiny shared script, docs/track.js, adds these.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCS = join(REPO, 'docs');
const SRC = readFileSync(join(DOCS, 'track.js'), 'utf8');

function load({ umami = true } = {}) {
  const handlers = {};
  const sent = [];
  const win = {
    location: { host: 'habeas.dev', href: 'https://habeas.dev/es/descargar/' },
    umami: umami ? { track: (name, data) => sent.push([name, JSON.parse(JSON.stringify(data))]) } : undefined, // copied out of the VM realm
  };
  const document = { addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); } };
  vm.runInNewContext(SRC, { window: win, document, URL });
  const click = (href, attrs = {}, extra = {}) => {
    const a = { href: new URL(href, win.location.href).href, getAttribute: (k) => (k in attrs ? attrs[k] : null), hasAttribute: (k) => k in attrs };
    const ev = { type: 'click', button: 0, target: { closest: (sel) => (sel === 'a[href]' ? a : null) }, ...extra };
    for (const fn of handlers[ev.type] || []) fn(ev);
  };
  return { sent, click, handlers };
}

test('a store button also sends `store` with the store and the item', () => {
  const { sent, click } = load();
  click('https://chromewebstore.google.com/detail/habeas/x', { 'data-umami-event': 'install', 'data-umami-event-store': 'chrome' });
  assert.deepEqual(sent, [['store', { store: 'chrome', item: 'habeas' }]]);
});

test('a link off the site sends `outbound` with only its domain', () => {
  const { sent, click } = load();
  click('https://github.com/habeas-dev/habeas/blob/main/LICENSE');
  assert.deepEqual(sent, [['outbound', { domain: 'github.com' }]]);
});

test('internal links, and external links with their own event, send nothing extra', () => {
  const { sent, click } = load();
  click('/es/guias/');
  click('https://habeas.dev/privacy.html');
  click('#top');
  click('https://habeas-dev.github.io/sources/x.json', { 'data-umami-event': 'source-view' });
  assert.deepEqual(sent, []);
});

test('a middle click counts too; a right click does not', () => {
  const { sent, handlers } = load();
  const a = { href: 'https://gitlab.com/x', getAttribute: () => null, hasAttribute: () => false };
  const target = { closest: () => a };
  for (const fn of handlers.auxclick || []) { fn({ type: 'auxclick', button: 1, target }); fn({ type: 'auxclick', button: 2, target }); }
  assert.deepEqual(sent, [['outbound', { domain: 'gitlab.com' }]]);
});

test('with Umami blocked or not yet loaded, a click does not throw', () => {
  const { click } = load({ umami: false });
  assert.doesNotThrow(() => click('https://github.com/x'));
});

function htmlFiles(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'incidencias') out.push(...htmlFiles(p)); } else if (n.endsWith('.html')) out.push(p);
  }
  return out;
}

test('every page that loads Umami also loads track.js, and so do the page generators', () => {
  const missing = htmlFiles(DOCS).filter((p) => { const h = readFileSync(p, 'utf8'); return h.includes('analytics.habeas.dev/script.js') && !h.includes('<script defer src="/track.js"></script>'); });
  assert.deepEqual(missing.map((p) => p.slice(DOCS.length)), []);
  const gen = readFileSync(join(DOCS, 'tools', 'build-source-pages.mjs'), 'utf8');
  assert.equal(gen.split('analytics.habeas.dev/script.js').length, gen.split('<script defer src="/track.js"></script>').length);
});

test('the one-off `github` event is gone: GitHub is measured as `outbound` like any other site', () => {
  for (const p of htmlFiles(DOCS)) assert.doesNotMatch(readFileSync(p, 'utf8'), /data-umami-event="github"/, p);
});
