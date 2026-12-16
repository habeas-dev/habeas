import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountName } from '../src/lib/accountlineage.js';

// Synthetic contracts of a source derived from the mailbox, one renamed by the user.
const ds = {
  contracts: [
    { id: 'ZX4401', label: 'Piso centro', aliases: ['ZX4401', 'ES00ZX4401'] },
    { id: 'QK7702', label: 'QK7702', aliases: ['QK7702'] },
  ],
  groups: ['ZX4401', 'QK7702'],
  groupLabels: ['Piso centro', 'QK7702'],
};

test('a document stored under the bare contract number shows the name the user gave it', () => {
  assert.equal(accountName(ds, 'ZX4401'), 'Piso centro');
});

test('the old auto label ("<noun> <number>") and any alias also map to the current name', () => {
  assert.equal(accountName(ds, 'contrato ZX4401'), 'Piso centro');
  assert.equal(accountName(ds, 'ES00ZX4401'), 'Piso centro');
  assert.equal(accountName(ds, 'Piso centro'), 'Piso centro');
});

test('an unnamed contract and an unknown account keep their own text', () => {
  assert.equal(accountName(ds, 'QK7702'), 'QK7702');
  assert.equal(accountName(ds, 'Cuenta 9'), 'Cuenta 9');
  assert.equal(accountName(null, 'Cuenta 9'), 'Cuenta 9');
  assert.equal(accountName(ds, ''), '');
});

test('a source without contracts uses its parallel groups → groupLabels lists', () => {
  assert.equal(accountName({ groups: ['a1'], groupLabels: ['Nómina'] }, 'a1'), 'Nómina');
});
