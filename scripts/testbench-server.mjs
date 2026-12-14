#!/usr/bin/env node
// Serves testbench/ on the loopback interface (default http://localhost:8765) — `npm run testbench`.
// Only that folder, only 127.0.0.1. The page talks to an unpacked Habeas through its localhost-only bridge.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, sep } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'testbench');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css' };

export function createTestbenchServer(root = ROOT) {
  return createServer(async (req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { path = null; }
    if (path === '/') path = '/index.html';
    const file = path && normalize(join(root, path));
    const ext = file && file.slice(file.lastIndexOf('.'));
    if (!file || !file.startsWith(root + sep) || req.url.includes('..') || !TYPES[ext]) { res.writeHead(404).end('not found'); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[ext], 'cache-control': 'no-store' }).end(body);
    } catch (e) { res.writeHead(404).end('not found'); }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.TESTBENCH_PORT) || 8765;
  createTestbenchServer().listen(port, '127.0.0.1', () => console.log(`Habeas testbench: http://localhost:${port}/`));
}
