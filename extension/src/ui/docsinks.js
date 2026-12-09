// Which destinations already hold ONE document, for its detail panel. Pure — no DOM, no storage.
// sinks: the destinations that accept this source, in their configured order. delivered: the sinks the
// delivery ledger says received this document. → [{ sink, has }], one row per destination.
export function docSinkStatus(sinks, delivered) {
  const got = new Set((delivered || []).map((s) => s.id));
  return (sinks || []).map((sink) => ({ sink, has: got.has(sink.id) }));
}
