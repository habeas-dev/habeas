// Derived sources (EMAIL-SOURCE.md §8): a provider found in a mail collection becomes an ORDINARY source
// definition — data, validated like any other, shareable through the catalog — whose only difference is its
// transport (`via: "collection"`): it lists the collection index (lib/collection.js#collectionNet) instead of
// a website, so it never needs a host, a captured session or a host permission.
// What is learned locally (the user's contracts, their labels) is NOT part of the definition.
export const COLLECTION_HOST = 'collection:';

export function derivedSource({ id, name, service, rule, grouped = true, groupNoun = 'contract', categories = ['utility'], version } = {}) {
  const list = { path: grouped ? '/entries?contract={group.id}' : '/entries', paging: 'none', itemsPath: 'entries' };
  const api = { host: COLLECTION_HOST, list };
  if (grouped) api.groups = { path: '/contracts', itemsPath: 'contracts', fields: { id: 'id', name: 'label' } };
  return {
    id, name, service, version: version || new Date().toISOString().slice(0, 10),
    via: 'collection', trust: 'community', categories, schema: 'invoice@2', keepRaw: true,
    groupNoun,
    rule: { senders: [...(rule && rule.senders || [])], subjects: [...(rule && rule.subjects || [])], ...(rule && rule.rejected && rule.rejected.length ? { rejected: [...rule.rejected] } : {}) },
    ...(rule && rule.contractKey ? { contractKey: rule.contractKey } : {}),
    match: [], auth: { mode: 'cookie', replayHeaders: [] },
    api,
    fields: { internalId: 'id', date: 'date', total: 'amount', currency: 'currency', number: 'invoiceNumber', issuerName: { const: name } },
  };
}

export const isDerived = (adapter) => !!adapter && adapter.via === 'collection';
