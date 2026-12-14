// What the Mailboxes screen says while a mailbox is searched, from the progress the background reports
// (lib/mailbox.js#runCollection → storage.local 'habeas:mail-progress'). Pure: `t` is the i18n lookup.
export const PROGRESS_KEY = 'habeas:mail-progress';

function monthOf(day, locale) {
  try { return new Date(day + 'T00:00:00Z').toLocaleDateString(locale || undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  catch (e) { return String(day || '').slice(0, 7); }
}

export function progressMessage(p, t, locale) {
  if (!p) return '';
  switch (p.phase) {
    case 'session': return t('mail_progress_session');
    case 'search': return t('mail_progress_search', [String(p.found || 0), p.since ? monthOf(p.since, locale) : '…']);
    case 'read': return t('mail_progress_read', [String(p.done || 0), String(p.total || 0)]);
    case 'sort': return t('mail_progress_sort');
    default: return '';
  }
}

// What to tell the user when a search ends: nothing when it went well, else why (a status such as `nosession`,
// or the error itself, so a failure never looks like a mailbox that was never searched).
export function searchOutcome(r, t) {
  if (r && r.ok !== false && (!r.status || r.status === 'ok')) return null;
  if (r && r.status && r.status !== 'error' && r.ok !== false) return t('mail_status_' + r.status);
  return t('mail_status_error', [String((r && r.error) || '—')]);
}
