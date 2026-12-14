// The testbench page runs scenarios — data, a list of commands with what each must return — and reports
// each step green or red. The runner is pure: it is handed the function that talks to Habeas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, getPath } from '../../testbench/runner.js';
import { SCENARIOS } from '../../testbench/scenarios.js';

test('getPath reads dotted paths with array indexes', () => {
  assert.equal(getPath({ a: { b: [{ c: 3 }] } }, 'a.b.0.c'), 3);
  assert.equal(getPath({ a: 1 }, 'a.x.y'), undefined);
});

test('a scenario passes step by step, carrying values from one step to the next', async () => {
  const seen = [];
  const call = async (cmd, args) => { seen.push([cmd, args]); return cmd === 'records' ? { ok: true, records: [{ id: 'r9' }] } : { ok: true, pdf: true }; };
  const sc = { id: 's', steps: [
    { cmd: 'records', args: { datasource: 'd' }, expect: { ok: true }, save: { rec: 'records.0.id' } },
    { cmd: 'open-mail-pdf', args: { datasource: 'd', id: '$rec' }, expect: { ok: true, pdf: true } },
  ] };
  const r = await runScenario(sc, call);
  assert.equal(r.ok, true);
  assert.deepEqual(seen[1], ['open-mail-pdf', { datasource: 'd', id: 'r9' }]);
  assert.equal(r.steps.length, 2); assert.ok(r.steps.every((s) => s.ok));
});

test('the first failed expectation stops the scenario and says what differed', async () => {
  const call = async () => ({ ok: false, code: 'nosession' });
  const r = await runScenario({ id: 's', steps: [{ cmd: 'a', expect: { ok: true } }, { cmd: 'b' }] }, call);
  assert.equal(r.ok, false); assert.equal(r.steps.length, 1);
  assert.match(r.steps[0].why, /ok: expected true, got false/);
});

test('expectations can test presence and minimums', async () => {
  const call = async () => ({ ok: true, list: [1, 2], n: 3 });
  const r = await runScenario({ id: 's', steps: [{ cmd: 'a', expect: { 'list.0': { exists: true }, n: { min: 2 } } }] }, call);
  assert.equal(r.ok, true);
  const r2 = await runScenario({ id: 's', steps: [{ cmd: 'a', expect: { n: { min: 5 } } }] }, call);
  assert.equal(r2.ok, false);
});

test('a missing saved value fails the step that needs it', async () => {
  const call = async () => ({ ok: true, records: [] });
  const r = await runScenario({ id: 's', steps: [{ cmd: 'records', save: { rec: 'records.0.id' } }, { cmd: 'x', args: { id: '$rec' } }] }, call);
  assert.equal(r.ok, false); assert.match(r.steps[0].why, /rec/);
});

test('a scenario may take inputs, which fill $names like saved values', async () => {
  const seen = [];
  const r = await runScenario({ id: 's', inputs: ['datasource'], steps: [{ cmd: 'records', args: { datasource: '$datasource' } }] }, async (c, a) => { seen.push(a); return { ok: true }; }, { datasource: 'ds7' });
  assert.equal(r.ok, true); assert.deepEqual(seen[0], { datasource: 'ds7' });
});

test('the shipped scenarios are well formed', () => {
  assert.ok(SCENARIOS.length >= 2);
  for (const s of SCENARIOS) {
    assert.ok(s.id && s.title && Array.isArray(s.steps) && s.steps.length, s.id);
    for (const st of s.steps) assert.equal(typeof st.cmd, 'string', s.id);
  }
  assert.ok(SCENARIOS.some((s) => s.id === 'gmail-stale-session'));
});
