// A three-year mailbox index alone takes megabytes; storage.local's default 10 MB quota made the save fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const m = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
test('the extension asks for unlimited local storage', () => {
  assert.ok(m.permissions.includes('unlimitedStorage'));
});
