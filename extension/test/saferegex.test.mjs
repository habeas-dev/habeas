// Subject templates travel as data (and through the catalog): only a backtracking-safe subset is accepted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsafeReason, isSafeTemplate } from '../src/lib/saferegex.js';

test('generated-style templates pass', () => {
  for (const t of ['^your invoice .+ is ready$', '^factura \\d+ de (luz|gas)$', '^aviso [a-z]+ \\d{1,2} .*$', '^(?:re: )?invoice$'])
    assert.equal(unsafeReason(t), null, t);
});

test('dangerous or sloppy templates are refused, each with a reason', () => {
  assert.match(unsafeReason('^(a+)+$'), /nested/);
  assert.match(unsafeReason('^(\\w*\\s?)*x$'), /nested/);
  assert.match(unsafeReason('^(a|b)\\1$'), /backreference/);
  assert.match(unsafeReason('invoice'), /anchored/);
  assert.match(unsafeReason('^invoice'), /anchored/);
  assert.match(unsafeReason('^[$'), /valid/);
  assert.match(unsafeReason('^' + 'a'.repeat(400) + '$'), /longer/);
  assert.equal(isSafeTemplate(''), false);
});
