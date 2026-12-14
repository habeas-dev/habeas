// The testbench server serves the page's own folder on the loopback interface — nothing above it, nobody else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createTestbenchServer } from '../../scripts/testbench-server.mjs';

function get(port, path) {
  return new Promise((resolve, reject) => {
    // A raw path, so "../" reaches the server as typed instead of being normalized by a URL parser.
    const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    });
    req.on('error', reject); req.end();
  });
}

test('serves the page and its modules, and nothing outside its folder', async () => {
  const srv = createTestbenchServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port, address } = srv.address();
  try {
    assert.equal(address, '127.0.0.1');
    const index = await get(port, '/');
    assert.equal(index.status, 200); assert.match(index.type, /text\/html/); assert.match(index.body, /Habeas testbench/);
    const js = await get(port, '/runner.js');
    assert.equal(js.status, 200); assert.match(js.type, /javascript/);
    assert.equal((await get(port, '/../extension/manifest.json')).status, 404);
    assert.equal((await get(port, '/%2e%2e/extension/manifest.json')).status, 404);
    assert.equal((await get(port, '/nope.js')).status, 404);
  } finally { srv.close(); }
});
