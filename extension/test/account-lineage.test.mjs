import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productOf, familyFn, reconcileGroups, isGroupVisible, supersededAcrossLineage, hiddenAfterPick } from '../src/lib/accountlineage.js';

// Synthetic accounts. A card re-issued under a new number keeps its product name and changes its id and its
// last four digits — the label the archive files records under changes with it.
const OLD = { id: 'id-aaa', label: 'Acme Classic 1111' };
const NEW = { id: 'id-bbb', label: 'Acme Classic 2222' };
const GOLD = { id: 'id-ccc', label: 'Acme Gold 3333' };

test('productOf strips the trailing four digits, and only those', () => {
  assert.equal(productOf('Acme Classic 1111'), 'Acme Classic');
  assert.equal(productOf('Acme Classic'), 'Acme Classic');
  assert.equal(productOf(''), '');
});

test('a family maps every predecessor to the live card, through chains', () => {
  const fam = familyFn({ 'A 0001': 'A 0002', 'A 0002': 'A 0003' });
  assert.equal(fam('A 0001'), 'A 0003');
  assert.equal(fam('A 0002'), 'A 0003');
  assert.equal(fam('A 0003'), 'A 0003');
  assert.equal(fam('B 0009'), 'B 0009');
  const loop = familyFn({ x: 'y', y: 'x' }); // a corrupt map must not hang
  assert.ok(['x', 'y'].includes(loop('x')));
});

test('a selected card replaced by a new number is followed: included, linked, announced once', () => {
  const r = reconcileGroups({ live: [NEW, GOLD], allowIds: [OLD.id, GOLD.id], allowLabels: [OLD.label, GOLD.label], seen: [OLD, GOLD], lineage: {} });
  assert.deepEqual(r.include.map((g) => g.id).sort(), [NEW.id, GOLD.id].sort());
  assert.deepEqual(r.successors, [{ from: OLD.label, to: NEW.label, toId: NEW.id }]);
  assert.deepEqual(r.newGroups, []);
  assert.equal(r.patch.groupLineage[OLD.label], NEW.label);
  assert.ok(r.patch.groups.includes(NEW.id) && r.patch.groupLabels.includes(NEW.label));
  assert.equal(r.changed, true);
  // run again with the patched datasource: nothing new to say
  const again = reconcileGroups({ live: [NEW, GOLD], allowIds: r.patch.groups, allowLabels: r.patch.groupLabels, seen: r.patch.groupsSeen, lineage: r.patch.groupLineage });
  assert.deepEqual(again.successors, []);
  assert.equal(again.changed, false);
});

test('a retired card known only from the archive is still linked to its successor', () => {
  // The user already re-picked the new card by hand; nothing remembered the old one except stored records.
  const r = reconcileGroups({ live: [NEW, GOLD], allowIds: [NEW.id, GOLD.id], allowLabels: [NEW.label, GOLD.label], seen: undefined, storedLabels: [OLD.label, NEW.label, GOLD.label], lineage: {} });
  assert.equal(r.patch.groupLineage[OLD.label], NEW.label);
  assert.deepEqual(r.successors, [{ from: OLD.label, to: NEW.label, toId: NEW.id }]);
});

test('an unknown account that is no successor is NOT included silently: it is reported as new', () => {
  const OTHER = { id: 'id-ddd', label: 'Acme Platinum 4444' };
  const r = reconcileGroups({ live: [OLD, OTHER], allowIds: [OLD.id], allowLabels: [OLD.label], seen: [OLD], lineage: {} });
  assert.deepEqual(r.include.map((g) => g.id), [OLD.id]);
  assert.deepEqual(r.newGroups, [{ id: OTHER.id, label: OTHER.label }]);
  assert.deepEqual(r.patch.groupsPending, [{ id: OTHER.id, label: OTHER.label }]);
  // already pending → not announced again
  const again = reconcileGroups({ live: [OLD, OTHER], allowIds: [OLD.id], allowLabels: [OLD.label], seen: r.patch.groupsSeen, lineage: {}, pending: r.patch.groupsPending });
  assert.deepEqual(again.newGroups, []);
});

test('an account the user deliberately left out is neither included nor announced', () => {
  const r = reconcileGroups({ live: [OLD, GOLD], allowIds: [OLD.id], allowLabels: [OLD.label], seen: [OLD, GOLD], hidden: [GOLD.label], lineage: {} });
  assert.deepEqual(r.include.map((g) => g.id), [OLD.id]);
  assert.deepEqual(r.newGroups, []);
});

test('two live cards of the same product are ambiguous: no automatic succession', () => {
  const NEW2 = { id: 'id-eee', label: 'Acme Classic 5555' };
  const r = reconcileGroups({ live: [NEW, NEW2], allowIds: [OLD.id], allowLabels: [OLD.label], seen: [OLD], lineage: {} });
  assert.deepEqual(r.successors, []);
  assert.deepEqual(r.include, []);
  assert.equal(r.newGroups.length, 2);
});

test('a card whose id changed but whose label did not stays selected', () => {
  const moved = { id: 'id-zzz', label: OLD.label };
  const r = reconcileGroups({ live: [moved], allowIds: [OLD.id], allowLabels: [OLD.label], seen: [OLD], lineage: {} });
  assert.deepEqual(r.include.map((g) => g.id), ['id-zzz']);
  assert.deepEqual(r.newGroups, []);
});

test('without a saved selection everything is listed, but succession is still learned', () => {
  const r = reconcileGroups({ live: [NEW], allowIds: null, allowLabels: null, seen: [OLD], lineage: {} });
  assert.equal(r.include, null);
  assert.equal(r.patch.groupLineage[OLD.label], NEW.label);
  assert.deepEqual(r.newGroups, []);
});

test('visibility: a retired card stays visible when its successor is selected', () => {
  const ds = { groupLabels: [NEW.label], groupLineage: { [OLD.label]: NEW.label } };
  assert.equal(isGroupVisible(ds, OLD.label), true);
  assert.equal(isGroupVisible(ds, NEW.label), true);
  assert.equal(isGroupVisible(ds, GOLD.label), false);         // legacy allow-list still hides what was not picked
  assert.equal(isGroupVisible(ds, ''), true);                  // ungrouped output
  assert.equal(isGroupVisible({}, GOLD.label), true);          // no filter at all
});

test('visibility: once the picker records what was unchecked, only that is hidden', () => {
  const ds = { groupLabels: [NEW.label], groupsHidden: [GOLD.label] };
  assert.equal(isGroupVisible(ds, OLD.label), true);           // vanished from the site: never hidden
  assert.equal(isGroupVisible(ds, GOLD.label), false);
});

test('hiddenAfterPick: unchecked offered accounts are hidden; earlier choices about absent ones are kept', () => {
  const offered = [OLD, GOLD];
  assert.deepEqual(hiddenAfterPick(offered, [OLD], ['Acme Gone 9999']).sort(), ['Acme Gold 3333', 'Acme Gone 9999'].sort());
  assert.deepEqual(hiddenAfterPick(offered, [OLD, GOLD], [GOLD.label]), []);
});

test('the same movement stored under the old and the new card is resolved in favour of the old one', () => {
  const fields = ['group', 'date', 'amount', 'currency', 'description'];
  const fam = familyFn({ [OLD.label]: NEW.label });
  const mk = (id, group, date, amount, description) => ({ internalId: id, group, date, amount, currency: 'EUR', description });
  const stored = [
    mk('old-1', OLD.label, '2025-01-10', -12.5, 'SHOP'),
    mk('new-1', NEW.label, '2025-01-10', -12.5, 'SHOP'),     // duplicate of old-1
    mk('old-2', OLD.label, '2025-01-11', -3, 'TOLL'),
    mk('old-3', OLD.label, '2025-01-11', -3, 'TOLL'),        // two identical tolls…
    mk('new-2', NEW.label, '2025-01-11', -3, 'TOLL'),
    mk('new-3', NEW.label, '2025-01-11', -3, 'TOLL'),        // …listed again under the new card
    mk('new-4', NEW.label, '2025-02-01', -40, 'FUEL'),       // only on the new card: kept
    mk('gold-1', GOLD.label, '2025-01-10', -12.5, 'SHOP'),   // another account entirely: kept
    { ...mk('old-4', OLD.label, '2025-01-12', -1, 'X'), gone: true },
    mk('new-5', NEW.label, '2025-01-12', -1, 'X'),           // its twin is gone: kept
  ];
  assert.deepEqual(supersededAcrossLineage(stored, fields, fam).sort(), ['new-1', 'new-2', 'new-3']);
  assert.deepEqual(supersededAcrossLineage(stored, fields, familyFn({})), []);
  assert.deepEqual(supersededAcrossLineage(stored, null, fam), []);
});

test('a movement listed under the successor card inherits the id it already has under the old card', async () => {
  const { adoptStoredIdentities, adoptForDelivery } = await import('../src/lib/identity.js');
  const fields = ['group', 'date', 'amount', 'currency', 'description'];
  const stored = [{ internalId: 'old-1', group: OLD.label, date: '2025-01-10', amount: -12.5, currency: 'EUR', description: 'SHOP' }];
  const listed = () => [{ internalId: 'new-1', record: { internalId: 'new-1', group: NEW.label, date: '2025-01-10', amount: -12.5, currency: 'EUR', description: 'SHOP' } }];
  const a = listed();
  assert.equal(adoptStoredIdentities(a, stored, fields), 0, 'without lineage the cards are different accounts');
  const b = listed();
  assert.equal(adoptStoredIdentities(b, stored, fields, familyFn({ [OLD.label]: NEW.label })), 1);
  assert.equal(b[0].internalId, 'old-1');
  assert.equal(b[0].record.group, NEW.label, 'the record still says which card it was listed under');
  const c = listed();
  await adoptForDelivery(c, () => false, async () => stored, fields, familyFn({ [OLD.label]: NEW.label }));
  assert.equal(c[0].internalId, 'old-1');
});

test('legacy rule kept: while a saved id exists, a mismatched saved label does not widen the selection', () => {
  const r = reconcileGroups({ live: [OLD, GOLD], allowIds: [OLD.id], allowLabels: [GOLD.label], seen: [OLD, GOLD], lineage: {} });
  assert.deepEqual(r.include.map((g) => g.id), [OLD.id]);
});

// Seam: the lister, end to end, over a grouped source whose card was re-issued. Every value is invented.
test('seam: listing after a card re-issue follows the new card, keeps one copy of each movement, remembers the lineage', async () => {
  const { listSourceInto } = await import('../src/runtime/lister.js');
  const { setBackend, getRecords } = await import('../src/lib/store.js');
  const db = {};
  setBackend({ db, async loadSource(id) { return db[id] || null; }, async saveSource(id, d) { db[id] = d; }, async listSources() { return Object.keys(db); } });
  const ADP = {
    id: 'demo-card', service: 'demo', schema: 'transaction@1',
    api: {
      host: 'https://api.example.com',
      groups: { path: '/me/cards', itemsPath: 'cards', fields: { id: 'id', name: 'cardName', mask: 'number' } },
      list: { path: '/me/cards/{group.id}/movements', itemsPath: 'items', paging: 'none', idOverride: { template: '{group.id}|{date}|{amount}|{name}' } },
    },
    fields: { date: 'date', amount: 'amount', description: 'name', currency: 'cur' },
  };
  const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  const mov = (date, amount, name) => ({ date, amount, name, cur: 'EUR' });
  let cards = { cards: [{ id: 'card-old', cardName: 'Demo Classic', number: '**** 7001' }] };
  let moves = { 'card-old': [mov('2025-05-01', -10, 'BAKERY'), mov('2025-05-02', -20, 'FUEL')] };
  const net = async (url) => json(url.endsWith('/me/cards') ? cards : { items: moves[url.split('/')[url.split('/').length - 2]] || [] });
  const ds = { id: 'demo-card', adapter: 'demo-card', groups: ['card-old'], groupLabels: ['Demo Classic 7001'] };
  const patches = [];
  const persistDs = async (patch) => { patches.push(patch); Object.assign(ds, patch); };
  await listSourceInto(ADP, { auth: { byPath: {}, merged: {} }, net, ds, persistDs });

  // The card is re-issued: new id, new number; the site moves the recent history over to it.
  cards = { cards: [{ id: 'card-new', cardName: 'Demo Classic', number: '**** 7002' }] };
  moves = { 'card-new': [mov('2025-05-02', -20, 'FUEL'), mov('2025-06-01', -5, 'COFFEE')] };
  const r = await listSourceInto(ADP, { auth: { byPath: {}, merged: {} }, net, ds, persistDs });

  const recs = (await getRecords('demo-card')).filter((x) => !x.gone);
  assert.deepEqual(recs.map((x) => x.description).sort(), ['BAKERY', 'COFFEE', 'FUEL'], 'each movement once, the new one included');
  assert.equal(r.new, 1, 'only the genuinely new movement is new');
  assert.equal(ds.groupLineage['Demo Classic 7001'], 'Demo Classic 7002');
  assert.ok(ds.groups.includes('card-new'), 'the successor joins the selection');
  assert.ok(isGroupVisible(ds, 'Demo Classic 7001'), 'the old card stays visible');
  assert.ok(r.accounts && r.accounts.successors.length === 1, 'the caller is told, so it can say so');
});

test('seam: duplicates stored before the lineage was known are retired on the next listing', async () => {
  const { listSourceInto } = await import('../src/runtime/lister.js');
  const { setBackend, getRecords, putItems } = await import('../src/lib/store.js');
  const db = {};
  setBackend({ db, async loadSource(id) { return db[id] || null; }, async saveSource(id, d) { db[id] = d; }, async listSources() { return Object.keys(db); } });
  const rec = (id, group, date, amount, description) => ({ internalId: id, record: { internalId: id, group, date, amount, currency: 'EUR', description } });
  await putItems('demo-card', [rec('o1', 'Demo Classic 7001', '2025-05-02', -20, 'FUEL'), rec('n1', 'Demo Classic 7002', '2025-05-02', -20, 'FUEL'), rec('n2', 'Demo Classic 7002', '2025-06-01', -5, 'COFFEE')], { source: 'demo-card', schema: 'transaction@1' });
  const ADP = {
    id: 'demo-card', service: 'demo', schema: 'transaction@1',
    api: { host: 'https://api.example.com', groups: { path: '/me/cards', itemsPath: 'cards', fields: { id: 'id', name: 'cardName', mask: 'number' } },
      list: { path: '/me/cards/{group.id}/movements', itemsPath: 'items', paging: 'none' } },
    fields: { internalId: 'id', date: 'date', amount: 'amount', description: 'name', currency: 'cur' },
  };
  const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  const net = async (url) => json(url.endsWith('/me/cards') ? { cards: [{ id: 'card-new', cardName: 'Demo Classic', number: '**** 7002' }] } : { items: [] });
  const ds = { id: 'demo-card', adapter: 'demo-card', groups: ['card-new'], groupLabels: ['Demo Classic 7002'] };
  await listSourceInto(ADP, { auth: { byPath: {}, merged: {} }, net, ds, persistDs: async (p) => Object.assign(ds, p) });
  const live = (await getRecords('demo-card')).filter((x) => !x.gone).map((x) => x.internalId).sort();
  assert.deepEqual(live, ['n2', 'o1']);
});

test('saving the picker records the selection, what was left out, and settles pending accounts', async () => {
  const { applyPick } = await import('../src/lib/accountlineage.js');
  const OTHER = { id: 'id-ddd', label: 'Acme Platinum 4444' };
  const d = { groups: [OLD.id], groupLabels: [OLD.label], groupsHidden: ['Acme Gone 9999'], groupsPending: [OTHER] };
  applyPick(d, [NEW, GOLD, OTHER], [NEW, OTHER]);
  assert.deepEqual(d.groups, [NEW.id, OTHER.id]);
  assert.deepEqual(d.groupLabels, [NEW.label, OTHER.label]);
  assert.deepEqual(d.groupsHidden.sort(), [GOLD.label, 'Acme Gone 9999'].sort());
  assert.deepEqual(d.groupsPending, []);
});

test('including or leaving out an announced account from the Archive banner', async () => {
  const { decidePending } = await import('../src/lib/accountlineage.js');
  const OTHER = { id: 'id-ddd', label: 'Acme Platinum 4444' };
  const a = { groups: [OLD.id], groupLabels: [OLD.label], groupsPending: [OTHER] };
  decidePending(a, OTHER.label, true);
  assert.deepEqual(a.groups, [OLD.id, OTHER.id]);
  assert.deepEqual(a.groupLabels, [OLD.label, OTHER.label]);
  assert.deepEqual(a.groupsPending, []);
  const b = { groups: [OLD.id], groupLabels: [OLD.label], groupsPending: [OTHER] };
  decidePending(b, OTHER.label, false);
  assert.deepEqual(b.groups, [OLD.id]);
  assert.deepEqual(b.groupsHidden, [OTHER.label]);
  assert.deepEqual(b.groupsPending, []);
});
