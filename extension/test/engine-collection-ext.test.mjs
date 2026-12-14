// Generic engine extensions needed by webmail collections (EMAIL-SOURCE.md §3.2), useful beyond mail:
//  - positional (array) responses read with numeric path segments
//  - a POST body given as a JSON template (object/array), filled leaf by leaf, keeping value types
//  - `list.vars`: template variables substituted into params/body but never sent as query parameters
//  - `paging: "windows"`: page a search by date windows, bisecting a window that comes back full
//  - `list.detail`: a batched per-item detail call merged into each item before mapping
// All data below is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listInventory } from '../src/runtime/inventory.js';

const AUTH = { byPath: {}, merged: {} };
const DAY = 24 * 3600 * 1000;

// A positional "thread" the way some webmails answer: [subject, snippet, epochMs, threadId, messages]
const thread = (n, ts) => [[`Subject ${n}`, `snippet ${n}`, ts, `thread-t:${n}`, [[`msg-m:${n}`, [1, `billing@shop${n}.example`]]]], 0];
const reply = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

test('positional responses: numeric path segments address array elements', async () => {
  const net = async () => reply([0, null, [thread(1, Date.UTC(2026, 10, 3)), thread(2, Date.UTC(2026, 10, 1))]]);
  const adapter = {
    id: 'pos', schema: 'receipt@1',
    api: { host: 'https://mail.example', list: { path: '/s', paging: 'none', itemsPath: '2' } },
    fields: { internalId: '0.3', date: '0.2', vendor: '0.4.0.1.1' },
  };
  const docs = await listInventory(adapter, AUTH, net, {});
  assert.deepEqual(docs.map((d) => d.internalId).sort(), ['thread-t:1', 'thread-t:2']);
  assert.equal(docs.find((d) => d.internalId === 'thread-t:1').vendor, 'billing@shop1.example');
});

test('a JSON-template body is filled leaf by leaf: types kept, strings JSON-safe, vars never in the URL', async () => {
  const seen = [];
  const net = async (url, init) => { seen.push({ url, init }); return reply([0, null, []]); };
  const adapter = {
    id: 'jb', schema: 'receipt@1',
    api: {
      host: 'https://mail.example',
      list: {
        path: '/s', method: 'POST', paging: 'none', itemsPath: '2',
        params: { rt: 'r' },
        vars: { q: 'from:"Shop One" has:attachment', size: 50 },
        body: [[79, '{size}', null, '{q}', [null, 1]], 'label:{q}'],
      },
    },
    fields: { internalId: '0.3' },
  };
  await listInventory(adapter, AUTH, net, {});
  assert.equal(seen.length, 1);
  const { url, init } = seen[0];
  assert.equal(url, 'https://mail.example/s?rt=r', 'vars are not query parameters');
  assert.equal(init.headers['content-type'], 'application/json');
  const body = JSON.parse(init.body);
  assert.equal(body[0][1], 50, 'a whole-leaf placeholder keeps the value type');
  assert.equal(body[0][3], 'from:"Shop One" has:attachment', 'quotes survive: the body is still valid JSON');
  assert.deepEqual(body[0][4], [null, 1], 'non-template leaves are untouched');
  assert.equal(body[1], 'label:from:"Shop One" has:attachment', 'a placeholder inside a longer string is substituted');
});

test('paging "windows": one request per date window, back to the max, ids deduplicated', async () => {
  const queries = [];
  const now = Date.now();
  const net = async (url, init) => {
    const q = JSON.parse(init.body)[3];
    queries.push(q);
    // the same thread is returned by two windows: it must appear once
    return reply([0, null, [thread(queries.length, now - queries.length * DAY), thread(99, now - 5 * DAY)]]);
  };
  const adapter = {
    id: 'win', schema: 'receipt@1',
    api: {
      host: 'https://mail.example',
      list: {
        path: '/s', method: 'POST', paging: 'windows', itemsPath: '2',
        windows: { span: '30d', max: '90d', format: 'YYYY/MM/DD' },
        vars: { q: 'invoice after:{windowFrom} before:{windowTo}' },
        body: [0, 1, 2, '{q}'],
      },
    },
    fields: { internalId: '0.3' },
  };
  const docs = await listInventory(adapter, AUTH, net, {});
  assert.equal(queries.length, 3, '90 days in 30-day windows');
  const ranges = queries.map((q) => q.match(/after:(\S+) before:(\S+)/).slice(1));
  for (const [a, b] of ranges) assert.match(a + ' ' + b, /^\d{4}\/\d{2}\/\d{2} \d{4}\/\d{2}\/\d{2}$/);
  assert.equal(ranges[0][0], ranges[1][1], 'windows are contiguous, newest first');
  assert.equal(ranges[1][0], ranges[2][1]);
  assert.equal(docs.filter((d) => d.internalId === 'thread-t:99').length, 1, 'deduplicated across windows');
  assert.equal(docs.length, 4);
});

test('paging "windows": a window that comes back full is bisected so nothing is cut off', async () => {
  const queries = [];
  const net = async (url, init) => {
    const q = JSON.parse(init.body)[3];
    queries.push(q);
    // the first (full 30-day) window answers with exactly fullAt items; halves answer with one distinct item
    const n = queries.length;
    if (n === 1) return reply([0, null, [thread(101, Date.now()), thread(102, Date.now())]]);
    return reply([0, null, [thread(200 + n, Date.now())]]);
  };
  const adapter = {
    id: 'bis', schema: 'receipt@1',
    api: {
      host: 'https://mail.example',
      list: {
        path: '/s', method: 'POST', paging: 'windows', itemsPath: '2',
        windows: { span: '30d', max: '30d', format: 'YYYY/MM/DD', fullAt: 2 },
        vars: { q: 'after:{windowFrom} before:{windowTo}' },
        body: [0, 1, 2, '{q}'],
      },
    },
    fields: { internalId: '0.3' },
  };
  const docs = await listInventory(adapter, AUTH, net, {});
  assert.equal(queries.length, 3, 'the full window, then its two halves');
  const [, h1, h2] = queries.map((q) => q.match(/after:(\S+) before:(\S+)/).slice(1));
  assert.equal(h1[0], h2[1], 'the halves meet, newest first like the windows themselves');
  assert.equal(docs.length, 4, 'items of the full window are kept, plus both halves');
});

test('list.detail: items are enriched by a batched detail call before mapping', async () => {
  const calls = [];
  const net = async (url, init) => {
    if (url.includes('/detail')) {
      const batch = JSON.parse(init.body)[0];
      calls.push(batch.map((b) => b[0]));
      // the detail answer lists threads in another order, each with its message header block
      return reply([0, batch.map(([tid]) => [tid, null, [[`msg-of-${tid}`, [null, null, null, null, null, null, null, `<${tid}@mx.example>`]]]]).reverse()]);
    }
    return reply([0, null, [thread(1, Date.now()), thread(2, Date.now()), thread(3, Date.now())]]);
  };
  const adapter = {
    id: 'det', schema: 'receipt@1',
    api: {
      host: 'https://mail.example',
      list: {
        path: '/s', method: 'POST', paging: 'none', itemsPath: '2', body: [0],
        detail: {
          path: '/detail', method: 'POST', batchSize: 2,
          body: ['{batch}', 2], batchItem: ['{0.3}', 1],
          itemsPath: '1', matchPath: '0', idPath: '0.3', as: '_detail',
        },
      },
    },
    fields: { internalId: '0.3', messageId: '_detail.2.0.1.7' },
  };
  const docs = await listInventory(adapter, AUTH, net, {});
  assert.deepEqual(calls, [['thread-t:1', 'thread-t:2'], ['thread-t:3']], 'batched by batchSize');
  for (const d of docs) assert.equal(d.messageId, `<${d.internalId}@mx.example>`, 'each item got its own detail');
});

// The validator must accept the new shapes, and refuse incomplete ones with a message that says what is missing.
import { validateAdapter } from '../src/adapters/validate.js';
const mailLike = (list) => ({
  id: 'mail-like', name: 'Mail-like', service: 'mail.example', match: ['https://mail.example/*'], categories: ['other'], schema: 'receipt@1',
  auth: { mode: 'cookie', replayHeaders: [] },
  api: { host: 'https://mail.example', list: { path: '/s', method: 'POST', itemsPath: '2', body: [0, '{q}'], vars: { q: 'after:{windowFrom}' }, ...list } },
  fields: { internalId: '0.3', date: '0.2' },
});

test('validator: windows paging and a batched detail validate', () => {
  const v = validateAdapter(mailLike({
    paging: 'windows', windows: { span: '30d', max: '3y', fullAt: 100, format: 'YYYY/MM/DD' },
    detail: { path: '/d', body: ['{batch}', 2], batchItem: ['{0.3}', 1], itemsPath: '1', matchPath: '0', idPath: '0.3' },
  }));
  assert.ok(v.ok, v.errors.join('; '));
});

test('validator: incomplete windows / detail are refused with a clear reason', () => {
  const a = validateAdapter(mailLike({ paging: 'windows', windows: { span: 'soon' } }));
  assert.equal(a.ok, false);
  assert.match(a.errors.join('; '), /windows\.span/);
  const b = validateAdapter(mailLike({ paging: 'none', detail: { path: '/d', itemsPath: '1' } }));
  assert.equal(b.ok, false);
  assert.match(b.errors.join('; '), /detail.*(matchPath|idPath)/);
});

test('paging "windows" reports, per window, how far back the search has gone', async () => {
  const now = Date.now();
  const net = async () => reply([0, null, [thread(1, now)]]);
  const adapter = { id: 'win', schema: 'receipt@1', api: { host: 'https://mail.example', list: { path: '/s', method: 'POST', paging: 'windows', itemsPath: '2', windows: { span: '30d', max: '90d', format: 'YYYY/MM/DD' }, vars: { q: 'after:{windowFrom}' }, body: [0, '{q}'] } }, fields: { internalId: '0.3' } };
  const seen = [];
  await listInventory(adapter, AUTH, net, { onProgress: (p) => seen.push({ page: p.page, since: p.since }) });
  assert.equal(seen.length, 3);
  for (const p of seen) assert.match(p.since, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(seen[0].since > seen[2].since, 'newest window first, each further back');
});
