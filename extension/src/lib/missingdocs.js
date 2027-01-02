// "Download the missing documents": the entries whose data is saved but whose document (a PDF, an Excel…) is not, and
// when to stop asking a site for them. Pure.
import { sinkAcceptsArtifact } from '../sinks/format.js';
import { documentFailed } from './docguard.js';
import { isMailRecord } from './mailfetch.js';

const ASK_AGAIN_MS = 90 * 86400000; // what the site said it does not have is asked for again after this long

// The destination a document is owed to: the first that already holds the entry and takes documents.
// An entry found in a mailbox has its file there, not on a website.
export const owedTo = (r) => (isMailRecord(r.record) ? [] : r.delivered || []).find((s) => (r._expects || []).some((ext) => sinkAcceptsArtifact(s, { kind: 'document', ext }))) || null;
// rows = the Archive's documents: _expects = the document formats its source gives, _scanned = its destination was
// checked, formats = the ones found there, _noDoc = when the site said it has none. One format is enough: a statement
// saved as Excel only may well be what the user chose.
export const missingDocs = (rows, now = Date.now()) => rows.filter((r) => r._scanned && !(r.formats || []).length && owedTo(r)
  && !(r._noDoc && now - Date.parse(r._noDoc) < ASK_AGAIN_MS));
export const yearOf = (r) => (/^\d{4}/.exec(String((r.record && r.record.date) || '')) || [''])[0];
export function missingByYear(rows) {
  const by = new Map();
  for (const r of rows) by.set(yearOf(r), (by.get(yearOf(r)) || 0) + 1);
  return [...by].map(([year, n]) => ({ year, n })).sort((a, b) => (a.year < b.year ? 1 : a.year > b.year ? -1 : 0));
}

// The site answered, and there is no such document.
export const documentAbsent = (e) => !(e && e.timeout) && !documentFailed(e);
// The site asks for a rest (429/503) or no longer answers: twice in a row and the rest are left for another time.
export function makeRefusalGuard({ max = 2 } = {}) {
  let n = 0;
  return {
    answered() { n = 0; },
    failed(e) { n = (e && e.timeout) || /^[a-z ]+ (429|503)\b/i.test((e && e.message) || String(e)) ? n + 1 : 0; },
    get stalled() { return n >= max; },
  };
}
// A login page also answers without a document. So an absence is believed only when a document arrives after it.
export function makeAbsentLog() {
  let waiting = []; const sure = [];
  return { absent(id) { waiting.push(id); }, arrived() { sure.push(...waiting); waiting = []; }, proven: () => sure.slice() };
}
