// The e2e harness has to find a window Habeas opens even though it is announced before its URL is known.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { waitForPage } from './e2e/wait-page.mjs';

const isAuthorize = (p) => p.url().includes('/authorize.html');

// The part of a Playwright context that matters here: 'page' is announced once, and its predicate looks once.
function fakeContext() {
  const bus = new EventEmitter();
  const pages = [];
  return {
    pages: () => [...pages],
    waitForEvent: (name, { predicate, timeout }) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), timeout);
      bus.on(name, (p) => { if (predicate(p)) { clearTimeout(t); resolve(p); } });
    }),
    open(url, loadsAfter) {
      const page = { current: 'about:blank', url() { return this.current; } };
      pages.push(page);
      if (!loadsAfter) page.current = url;
      else setTimeout(() => { page.current = url; }, loadsAfter);
      bus.emit('page', page);
      return page;
    },
  };
}

test('finds a window announced as about:blank that gets its address later', async () => {
  const ctx = fakeContext();
  const waiting = waitForPage(ctx, isAuthorize, { timeout: 1000 });
  const page = ctx.open('chrome-extension://x/authorize.html', 30);
  assert.equal(await waiting, page);
});

test('finds a window that was already open but still blank', async () => {
  const ctx = fakeContext();
  const page = ctx.open('chrome-extension://x/authorize.html', 30);
  assert.equal(await waitForPage(ctx, isAuthorize, { timeout: 1000 }), page);
});

test('gives up, saying so, when only other pages open', async () => {
  const ctx = fakeContext();
  ctx.open('https://example.test/', 0);
  await assert.rejects(waitForPage(ctx, isAuthorize, { timeout: 80 }), /no matching page/i);
});
