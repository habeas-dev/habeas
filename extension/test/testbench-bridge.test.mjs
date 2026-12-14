// The page side of the testbench rides the external-hooks bridge, which runs on every https page and on
// localhost. Its test messages must be relayed from localhost ONLY; anywhere else they are ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';

const SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/content/extbridge.js'), 'utf8');

function loadBridge(origin, answer = () => ({ ok: true, pong: 1 })) {
  const listeners = [], posted = [], sent = [];
  const win = { addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); }, postMessage: (m) => posted.push(m) };
  const u = new URL(origin);
  const runtime = { sendMessage: (m) => { sent.push(m); return Promise.resolve(answer(m)); } };
  const g = { browser: { runtime }, window: win, location: { origin, hostname: u.hostname } };
  g.globalThis = g;
  runInNewContext(SRC, { globalThis: g, browser: g.browser, window: win, location: g.location });
  const send = (msg) => listeners.forEach((fn) => fn({ source: win, data: msg }));
  return { send, posted, sent };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('a test command from localhost reaches the background and its answer comes back', async () => {
  const { send, posted, sent } = loadBridge('http://localhost:8765');
  send({ __habeasTest: 'req', id: 't1', cmd: 'ping', args: { a: 1 } });
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ type: 'habeas:testbench', cmd: 'ping', args: { a: 1 } }]);
  const res = posted.find((m) => m.__habeasTest === 'res' && m.id === 't1');
  assert.deepEqual(JSON.parse(JSON.stringify(res.response)), { ok: true, pong: 1 });
});

test('the same message from a real site is ignored', async () => {
  const { send, posted, sent } = loadBridge('https://shop.example');
  send({ __habeasTest: 'req', id: 't2', cmd: 'ping', args: {} });
  await tick();
  assert.equal(sent.length, 0); assert.ok(!posted.some((m) => m.__habeasTest === 'res'));
});

test('a lookalike host is not localhost', async () => {
  const { send, sent } = loadBridge('https://localhost.evil.example');
  send({ __habeasTest: 'req', id: 't3', cmd: 'ping', args: {} });
  await tick();
  assert.equal(sent.length, 0);
});
