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

import { isGroupVisible, decidePending, reconcileGroups } from '../src/lib/accountlineage.js';
import { groupLabelOf } from '../src/sinks/format.js';

test('a new contract found in the email: hidden until included, then its invoices show', () => {
  const contracts = [{ id: 'OLD0001', label: 'Casa' }, { id: 'LINE0002222', label: 'Línea LINE0002222' }];
  const live = contracts.map((c) => ({ id: c.id, label: groupLabelOf({ id: c.id, name: c.label, label: c.label }) }));
  const make = () => {
    const d = { contracts, groups: ['OLD0001'], groupLabels: ['Casa'], groupsSeen: [{ id: 'OLD0001', label: 'Casa' }] };
    return Object.assign(d, reconcileGroups({ live, allowIds: d.groups, allowLabels: d.groupLabels, seen: d.groupsSeen }).patch);
  };
  const yes = make(); const pending = yes.groupsPending.find((g) => g.id === 'LINE0002222').label;
  assert.equal(isGroupVisible(yes, 'Línea LINE0002222'), false, 'announced, not shown yet');
  assert.equal(isGroupVisible(yes, 'Casa'), true);
  decidePending(yes, pending, true);
  assert.equal(isGroupVisible(yes, 'Línea LINE0002222'), true, 'the invoice keeps the plain name');
  const no = make(); decidePending(no, pending, false);
  assert.equal(isGroupVisible(no, 'Línea LINE0002222'), false, 'left out stays out');
  assert.equal(isGroupVisible(no, 'Casa'), true);
});

test('an invoice stored before its contract was renamed stays visible', () => {
  const d = { contracts: [{ id: 'SUP0004401', label: 'Piso', aliases: ['SUP0004401'] }], groups: ['SUP0004401'], groupLabels: ['Piso'] };
  assert.equal(isGroupVisible(d, 'SUP0004401'), true);
});
