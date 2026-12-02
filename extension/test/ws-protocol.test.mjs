// api.ws — the WebSocket exchange is GENERIC: the engine opens the socket, subscribes, pages and enriches,
// but the WIRE PROTOCOL (what a connect / subscribe / unsubscribe frame looks like, how an incoming frame
// is split into subscription id, kind and body, which kinds are data or errors, when the server is ready,
// and which answers are only status noise) is described by the SOURCE in `api.ws.protocol`. Two unrelated
// protocols run through the same code below; nothing about either is known to the engine.
// Every value is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wsSession } from '../src/lib/pagefetch.js';

// A protocol shaped like Trade Republic's: text frames `<id> <CODE> <json>`.
const TEXT_PROTO = {
  connect: 'connect {connectVersion} {connect}', // any scalar of the ws config can be templated
  ready: { firstFrame: true },
  subscribe: 'sub {id} {payload}',
  unsubscribe: 'unsub {id}',
  frame: { re: '^(\\d+) ([A-Z])(?: ([\\s\\S]*))?$', id: 1, kind: 2, body: 3 },
  kinds: { data: ['A'], error: ['E'] },
  skip: { has: ['status'], lacks: ['items', 'sections', 'cursors'] },
};
// A completely different one: JSON envelopes, ready on open, no unsubscribe.
const JSON_PROTO = {
  subscribe: '{"op":"subscribe","ref":{id},"args":{payload}}',
  frame: { json: true, id: 'ref', kind: 'kind', body: 'data' },
  kinds: { data: ['result'], error: ['fail'] },
};

function fakeServer(respond) {
  const sockets = [];
  class FakeWS {
    constructor(url) { this.url = url; this.sent = []; sockets.push(this); setTimeout(() => this.onopen && this.onopen(), 0); }
    send(s) { this.sent.push(s); for (const out of respond(s) || []) setTimeout(() => this.onmessage && this.onmessage({ data: out }), 0); }
    close() {}
  }
  globalThis.WebSocket = FakeWS;
  return sockets;
}

test('text protocol: connect template, wait for the first frame, page by cursor, skip status noise, unsubscribe, enrich', async () => {
  const sockets = fakeServer((s) => {
    if (s.startsWith('connect ')) return ['connected'];
    const m = s.match(/^sub (\d+) (.*)$/);
    if (!m) return [];
    const id = m[1], p = JSON.parse(m[2]);
    if (p.type === 'list' && !p.after) return [id + ' A {"status":"active"}', id + ' A {"items":[{"id":"a"}],"cursors":{"after":"c2"}}'];
    if (p.type === 'list' && p.after === 'c2') return [id + ' A {"items":[{"id":"b"}],"cursors":{}}'];
    if (p.type === 'detail' && p.id === 'a') return [id + ' A {"sections":[{"title":"A detail"}]}'];
    if (p.type === 'detail') return [id + ' E {"errors":[]}'];
    return [];
  });
  const out = await wsSession({
    url: 'wss://x.test', protocol: TEXT_PROTO, connectVersion: 99, connect: { locale: 'en' },
    sub: { type: 'list' }, itemsPath: 'items', cursorPath: 'cursors.after', cursorParam: 'after',
    detail: { subType: 'detail', idField: 'id', idParam: 'id', attachAs: 'detail' },
  });
  assert.equal(out.error, undefined);
  assert.deepEqual(out.items.map((i) => i.id), ['a', 'b']);
  assert.deepEqual(out.items[0].detail, { sections: [{ title: 'A detail' }] });
  assert.equal(out.items[1].detail, undefined, 'an error answer leaves the item as it was');
  const sent = sockets[0].sent;
  assert.equal(sent[0], 'connect 99 {"locale":"en"}');
  assert.ok(sent.includes('unsub 2'), 'each answered subscription is closed');
});

test('JSON protocol: ready on open, JSON envelopes, no unsubscribe frame', async () => {
  const sockets = fakeServer((s) => {
    const m = JSON.parse(s);
    if (m.op !== 'subscribe') return [];
    if (m.args.type === 'list') return [JSON.stringify({ ref: m.ref, kind: 'result', data: { rows: [{ id: 'x1' }, { id: 'x2' }] } })];
    return [JSON.stringify({ ref: m.ref, kind: 'fail', data: {} })];
  });
  const out = await wsSession({ url: 'wss://y.test', protocol: JSON_PROTO, sub: { type: 'list' }, itemsPath: 'rows' });
  assert.deepEqual(out.items.map((i) => i.id), ['x1', 'x2']);
  assert.deepEqual(JSON.parse(sockets[0].sent[0]), { op: 'subscribe', ref: 2, args: { type: 'list' } });
  assert.equal(sockets[0].sent.length, 1, 'nothing sent that the protocol does not describe');
});

test('a source that does not describe its protocol gets a clear error, not a guessed protocol', async () => {
  const sockets = fakeServer(() => []);
  const out = await wsSession({ url: 'wss://z.test', sub: { type: 'list' }, itemsPath: 'items', timeoutMs: 200 });
  assert.match(String(out.error), /api\.ws\.protocol/);
  assert.equal(sockets.length, 0, 'no socket is opened on a guess');
});

test('Trade Republic\'s source describes exactly the exchange the engine used to hard-code', async () => {
  // The frames below are what the engine sent and accepted before the protocol moved into the source:
  // `connect <ver> <json>` → any first frame; `sub <n> <json>` → `<n> A <json>` (a {status} only answer is
  // a heartbeat) or `<n> E …`; every answered subscription is followed by `unsub <n>`.
  const { readFileSync } = await import('node:fs');
  const tr = JSON.parse(readFileSync(new URL('../../sources-repo/sources/traderepublic.json', import.meta.url), 'utf8'));
  const ws = tr.streams.find((s) => s.api && s.api.ws).api.ws;
  const sockets = fakeServer((s) => {
    if (s.startsWith('connect ')) return ['connected'];
    const m = s.match(/^sub (\d+) (.*)$/); if (!m) return [];
    const p = JSON.parse(m[2]);
    if (p.type === ws.sub.type) return [m[1] + ' A {"status":"x"}', m[1] + ' A {"items":[{"id":"t1"}],"cursors":{}}'];
    return [m[1] + ' A {"sections":[]}'];
  });
  const out = await wsSession({ ...ws, timeoutMs: 2000 });
  assert.deepEqual(out.items.map((i) => i.id), ['t1']);
  assert.deepEqual(out.items[0].detail, { sections: [] });
  const sent = sockets[0].sent;
  assert.equal(sent[0], 'connect ' + ws.connectVersion + ' ' + JSON.stringify(ws.connect));
  assert.deepEqual(sent.slice(1), ['sub 2 {"type":"' + ws.sub.type + '"}', 'unsub 2', 'sub 3 {"type":"' + ws.detail.subType + '","id":"t1"}', 'unsub 3']);
});

test('validation: a described protocol must be complete; an undescribed one still loads (and says so when run)', async () => {
  const { validateAdapter } = await import('../src/adapters/validate.js');
  const base = { id: 'demo-ws', name: 'Demo', service: 'demo', match: ['https://app.example.com/*'], categories: ['investment'], schema: 'transaction@1',
    fields: { internalId: 'id', date: 'date' }, auth: { mode: 'cookie', replayHeaders: [] }, api: { host: 'https://api.example.com' } };
  const v = (ws) => validateAdapter({ ...base, api: { ...base.api, ws: { url: 'wss://api.example.com', sub: { type: 'list' }, itemsPath: 'items', ...ws } } });
  assert.ok(v({}).ok, 'no protocol: still valid, so an installed source never vanishes');
  assert.ok(v({ protocol: TEXT_PROTO }).ok);
  assert.ok(v({ protocol: JSON_PROTO }).ok);
  assert.equal(v({ protocol: { ...TEXT_PROTO, subscribe: 'sub {payload}' } }).ok, false);
  assert.equal(v({ protocol: { ...TEXT_PROTO, frame: { re: '([' } } }).ok, false);
  assert.equal(v({ protocol: { ...TEXT_PROTO, kinds: { data: [] } } }).ok, false);
});
