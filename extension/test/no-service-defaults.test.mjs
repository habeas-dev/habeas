// No service's own constants as engine defaults. Several generic mechanisms used to fall back to the literal
// values of the one service they were first written for — Amazon's `timeFilter=year-{y}`, Revolut's
// `state = READY` / `url`, Trade Republic's `jobId` / `status = COMPLETED`, a 90-day window, `https://www.` in
// front of a brand domain. A source now states them; when it does not, validation says so instead of the
// engine silently speaking another service's dialect. Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateAdapter } from '../src/adapters/validate.js';
import { withBrandHost, siteBaseUrl } from '../src/lib/pagefetch.js';

const base = { id: 'demo', name: 'Demo', service: 'demo', match: ['https://www.example.com/*'], categories: ['retail'], schema: 'receipt@1',
  fields: { internalId: 'id', date: 'date' }, auth: { mode: 'cookie', replayHeaders: [] }, api: { host: 'https://www.example.com' } };
const errs = (api) => { const v = validateAdapter({ ...base, api: { ...base.api, ...api } }); return v.ok ? [] : v.errors; };

test('years paging: the parameter and its value format must be declared', () => {
  assert.ok(errs({ list: { path: '/o', itemsPath: 'x', paging: 'years', years: { param: 'period', format: 'y{y}', back: 3 } } }).length === 0);
  assert.ok(errs({ list: { path: '/o', itemsPath: 'x', paging: 'years', years: { back: 3 } } }).some((e) => /years\.param/.test(e)));
});

test('synthetic periods: the window (maxAgeDays) must be declared', () => {
  const pdf = { path: '/st?d={date}' };
  assert.equal(errs({ list: { paging: 'synthetic', synthetic: { each: 'months' }, maxAgeDays: 120 }, pdf }).length, 0);
  assert.ok(errs({ list: { paging: 'synthetic', synthetic: { each: 'months' } }, pdf }).some((e) => /maxAgeDays/.test(e)));
});

test('pdf.poll and pdf.job: where the state is, what "ready" reads, and where the result is — declared', () => {
  const ok = { path: '/p', statePath: 'st', readyValue: 'done', urlField: 'href' };
  assert.equal(errs({ list: { path: '/l', itemsPath: 'x' }, pdf: { poll: ok } }).length, 0);
  assert.ok(errs({ list: { path: '/l', itemsPath: 'x' }, pdf: { poll: { path: '/p' } } }).some((e) => /pdf\.poll/.test(e)));
  const job = { start: { path: '/s', idField: 'ticket' }, status: { path: '/q?t={jobId}', statePath: 's', readyValue: 'ok' }, download: { path: '/d?t={jobId}' } };
  assert.equal(errs({ list: { path: '/l', itemsPath: 'x' }, pdf: { job } }).length, 0);
  assert.ok(errs({ list: { path: '/l', itemsPath: 'x' }, pdf: { job: { ...job, start: { path: '/s' } } } }).some((e) => /pdf\.job/.test(e)));
});

test('brand (multi-domain) source: a country\'s host follows the shape of the source\'s own api.host, not an assumed www.', () => {
  const shop = { domains: ['example.com', 'example.de'], api: { host: 'https://shop.example.com' }, match: ['https://shop.example.com/*'] };
  assert.equal(withBrandHost(shop, null, { brandDomain: 'example.de' }).api.host, 'https://shop.example.de');
  assert.equal(siteBaseUrl(shop, { brandDomain: 'example.de' }), 'https://shop.example.de/');
  const www = { domains: ['example.com', 'example.es'], api: { host: 'https://www.example.com' } };
  assert.equal(withBrandHost(www, null, { brandDomain: 'example.es' }).api.host, 'https://www.example.es');
  const apex = { domains: ['example.com', 'example.fr'], api: { host: 'https://example.com' } };
  assert.equal(withBrandHost(apex, null, { brandDomain: 'example.fr' }).api.host, 'https://example.fr');
});
