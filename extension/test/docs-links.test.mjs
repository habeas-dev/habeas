import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

// Every internal link of the published site leads somewhere. The guide generator once read the catalogue's
// address from the wrong object and wrote href="undefined" into every guide index: a well-formed page, a
// green suite, and a 404 that only Search Console noticed.
const DOCS = join(dirname(fileURLToPath(import.meta.url)), '../../docs');
const ORIGIN = 'https://habeas.dev';

const htmlFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return e.name === 'incidencias' || e.name === 'tools' ? [] : htmlFiles(p);
  return e.name.endsWith('.html') ? [p] : [];
});

const markup = (html) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script>/g, '');

test('every internal link of the site resolves to a published file, and its anchor to an id there', () => {
  const files = htmlFiles(DOCS);
  assert.ok(files.length > 40, `only ${files.length} pages found`);
  const broken = [];
  let checked = 0;
  for (const file of files) {
    const page = relative(DOCS, file);
    for (const [, raw] of markup(readFileSync(file, 'utf8')).matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
      const url = new URL(raw.replace(/&amp;/g, '&'), `${ORIGIN}/${page}`);
      if (url.origin !== ORIGIN) continue;
      checked++;
      let target = join(DOCS, decodeURIComponent(url.pathname));
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
      if (!existsSync(target)) { broken.push(`${page}: ${raw}`); continue; }
      const id = decodeURIComponent(url.hash.slice(1));
      if (id && target.endsWith('.html') && !readFileSync(target, 'utf8').includes(`id="${id}"`)) broken.push(`${page}: ${raw} (no such anchor)`);
    }
  }
  assert.ok(checked > 200, `only ${checked} internal links checked`);
  assert.deepEqual(broken, []);
});
