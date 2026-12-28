// Decides when a service has stopped answering for its documents, so a run stops waiting for each one.
//
// Every request is already bounded (lib/timeout.js), but bounded is not enough for a per-item request: a service
// that hangs on its detail endpoint costs a full deadline PER ITEM, and a few hundred items turn into hours of a
// run that looks busy and delivers nothing. Two unanswered requests in a row settle it. An HTTP error does not
// count: a service that says 406 or 500 is answering.
export function makeDocGuard({ max = 2 } = {}) {
  let silent = 0;
  return {
    answered() { silent = 0; },
    failed(e) { silent = e && e.timeout ? silent + 1 : 0; },
    get stalled() { return silent >= max; },
  };
}

// The owed documents whose record the archive does not hold yet (`ids` = lib/store.js#archivedIds). The archive
// keeps the latest write whole, so a bare listing record must never land on one archived with its details; and
// when the archive could not be read (null), nothing can be called missing. Nor when it looks empty for a source that
// has already delivered: a cloud archive whose folder listing fails reads exactly like an empty one.
export function notArchived(owed, ids, hasDelivered = false) {
  return ids && (ids.size || !hasDelivered) ? owed.filter((d) => !ids.has(String(d.internalId))) : [];
}
