// Phase 7 of EMAIL-SOURCE.md: derived sources travel through the catalog like any source, and every regular
// expression a source ships as data is checked for catastrophic backtracking. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { validateAdapter } from '../src/adapters/validate.js';
import { validateAdapter as catalogValidate } from '../../sources-repo/scripts/validate.js';
import { derivedSource } from '../src/lib/derived.js';

const require = createRequire(import.meta.url);
let Ajv = require('ajv'); Ajv = Ajv.default || Ajv;
const schema = JSON.parse(readFileSync(new URL('../../sources-repo/schema/adapter.schema.json', import.meta.url), 'utf8'));
delete schema.$schema;
const ajvValidate = new Ajv({ allErrors: true, strict: false }).compile(schema);
const SRC = new URL('../../sources-repo/sources/', import.meta.url);
const published = readdirSync(SRC).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => JSON.parse(readFileSync(new URL(f, SRC), 'utf8')));

const derived = () => derivedSource({ id: 'mail-example-energy', name: 'Example Energy', service: 'energy.example', rule: { senders: ['energy.example'], subjects: ['^your invoice .+ is ready$'] }, categories: ['energy'] });

test('every published source still validates once shipped regexes are checked', () => {
  for (const a of published) { const v = validateAdapter(a); assert.ok(v.ok, a.id + ': ' + v.errors.join('; ')); }
});

test('an unsafe shipped regex is refused', () => {
  const a = structuredClone(published.find((x) => (x.streams || []).some((st) => st.normalize && st.normalize.counterparty) || (x.normalize && x.normalize.counterparty)));
  const n = (a.normalize && a.normalize.counterparty) ? a.normalize : a.streams.find((st) => st.normalize && st.normalize.counterparty).normalize;
  n.counterparty.re = ['^(\\w+\\s?)+$'];
  const v = validateAdapter(a);
  assert.equal(v.ok, false);
  assert.match(v.errors.join('; '), /normalize counterparty regex.*nested/);
});

test('a derived source passes the catalog gate: its validator and the JSON schema', () => {
  const a = derived();
  const v = catalogValidate(a);
  assert.ok(v.ok, v.errors.join('; '));
  assert.ok(ajvValidate(a), JSON.stringify(ajvValidate.errors));
  const bad = { ...a, rule: { senders: ['energy.example'], subjects: ['^(a+)+$'] } };
  assert.equal(catalogValidate(bad).ok, false, 'the catalog refuses an unsafe subject template');
  const sneaky = { ...a, crossDomainHosts: ['evil.example.com'] };
  assert.equal(catalogValidate(sneaky).ok, false, 'a derived source cannot name a site');
});

test('the JSON schema still requires a website source to name its site', () => {
  const a = structuredClone(published[0]);
  delete a.match;
  assert.equal(ajvValidate(a), false);
});
