// A release carries two packages, and by name the one for Edge comes first. The scheduled retry took "the first zip",
// so it would have sent Chrome the Edge package. Runs the very line of the workflow over a folder like the release's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const yml = readFileSync(new URL('../../.github/workflows/store-retry.yml', import.meta.url), 'utf8');
const line = (/^\s*(zip=\$\(.*\))\s*$/m.exec(yml) || [])[1];

function picked(...names) {
  const dir = mkdtempSync(join(tmpdir(), 'habeas-retry-'));
  try {
    mkdirSync(join(dir, 'dist')); for (const n of names) writeFileSync(join(dir, 'dist', n), '');
    return execFileSync('bash', ['-e', '-o', 'pipefail', '-c', `${line}\necho "$zip"`], { cwd: dir, encoding: 'utf8' }).trim();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the Chrome retry sends the Chrome package, whatever it is called', () => {
  assert.ok(line, 'the line that picks the package');
  assert.equal(picked('habeas-edge-9.9.9.zip', 'habeas_export_receipts_invoices-9.9.9.zip'), 'dist/habeas_export_receipts_invoices-9.9.9.zip');
  assert.equal(picked('habeas-edge-9.9.9.zip', 'habeas-9.9.9.zip'), 'dist/habeas-9.9.9.zip');
});

test('with only the Edge package there, it sends nothing', () => {
  assert.equal(picked('habeas-edge-9.9.9.zip'), '');
});
