// Opening a document that lives in a mailbox (EMAIL-SOURCE.md §6). The index holds only the standard
// Message-ID and the attachment's position, so at open time the webmail is asked again — one search by
// Message-ID in the user's own signed-in tab — and the file is downloaded straight from it. Nothing is cached.
// Dependencies are injected (background/pages supply the real ones; tests a fake webmail).
import { collectionDef } from './mailbox.js';
import { messagesFromDocs, resolveAccount, downloadAttachment, isPdf, withSessionHost, hasSession } from './collection.js';
import { normalizeMessageId } from './mailid.js';
import { listInventory } from '../runtime/inventory.js';

export const isMailRecord = (record) => !!(record && record.extra && record.extra.mailbox && record.extra.messageId);

export class MailboxError extends Error { constructor(code) { super('mailbox:' + code); this.code = code; } }

// Find the record's message again in the open webmail tab, by its Message-ID.
// deps: resolveNet(def), getTab(tabId), loadAuth(def), list? (listInventory)
async function findMessage(record, deps) {
  if (!isMailRecord(record)) throw new MailboxError('notmail');
  const x = record.extra;
  const baseDef = collectionDef(x.mailbox.provider);
  if (!baseDef) throw new MailboxError('unknown');
  if (x.messageIdKind === 'computed' || !normalizeMessageId(x.messageId)) throw new MailboxError('noid');
  const net = await deps.resolveNet(baseDef);
  if (!net) throw new MailboxError('notab');
  const auth = await deps.loadAuth(baseDef);
  if (!hasSession(baseDef, auth)) throw new MailboxError('nosession'); // reload the webmail tab, then retry
  const acct = await resolveAccount(baseDef, (await deps.getTab(net.tabId)) || {}, net, auth);
  if (!acct) throw new MailboxError('noaccount');
  const def = withSessionHost(baseDef, acct.ctx);
  if (x.mailbox.account && acct.account !== x.mailbox.account) throw new MailboxError('otheraccount');
  // What a search can use to find it again: the Message-ID itself, or — for a webmail that cannot search by
  // Message-ID (Yahoo) — the sender and a few days around its date, the Message-ID then confirming the match.
  const t = Date.parse((record.date || '').slice(0, 10) + 'T00:00:00Z');
  const vals = { messageId: x.messageId, messageIdBare: x.messageId.slice(1, -1), from: x.from || '',
    dayFrom: Number.isFinite(t) ? String(Math.floor(t / 1000) - 2 * 86400) : '0', dayTo: Number.isFinite(t) ? String(Math.floor(t / 1000) + 3 * 86400) : String(Math.floor(Date.now() / 1000)) };
  const fill = (str) => String(str || '').replace(/\{(messageIdBare|messageId|from|dayFrom|dayTo)\}/g, (m, k) => vals[k]);
  const r = def.resolve || {};
  const list = { ...def.api.list, paging: 'none', windows: undefined };
  if (r.body) { list.body = r.body; list.vars = { ...vals }; }
  else if (r.param) list.params = { ...(def.api.list.params || {}), [r.param]: fill(r.q) };
  else list.vars = { ...(def.api.list.vars || {}), ...vals, q: fill(r.q) };
  const eff = { ...def, api: { ...def.api, list } };
  const ctxAuth = { ...(auth || {}), __ctx: { ...((auth && (auth.__ctx || auth.ctx)) || {}), ...(acct.ctx || {}), u: acct.u } };
  let docs;
  try { docs = await (deps.list || listInventory)(eff, ctxAuth, net, {}); }
  catch (e) {
    // The webmail refusing the search (400/401/403) means the captured session is stale: same remedy as none.
    if (/\b(400|401|403)\b/.test(String((e && e.message) || ''))) throw new MailboxError('nosession');
    throw e;
  }
  const m = messagesFromDocs(def, docs).find((mm) => normalizeMessageId(mm.messageId) === x.messageId);
  if (!m) throw new MailboxError('gone');
  return { def, net, auth: ctxAuth, acct, m, x };
}

// findMessage, getting a fresh session once when there is none or it is stale (deps.refreshSession: opens the
// webmail in a background tab until new headers are captured — lib/sessionrefresh.js).
async function findFresh(record, deps) {
  try { return await findMessage(record, deps); }
  catch (e) {
    if (!(e instanceof MailboxError) || e.code !== 'nosession' || !deps.refreshSession) throw e;
    if (!(await deps.refreshSession(collectionDef(record.extra.mailbox.provider)))) throw e;
    return findMessage(record, deps);
  }
}

export async function fetchFromMailbox(record, deps) {
  if (isMailRecord(record) && !record.extra.attachment) throw new MailboxError('noattachment');
  const { def, net, auth, acct, m, x } = await findFresh(record, deps);
  const a = (m.attachments || []).filter(isPdf)[(x.attachment.position || 1) - 1];
  if (!a) throw new MailboxError('gone');
  let bytes;
  try { bytes = await downloadAttachment(def, net, auth, { account: acct.account, thread: m.thread, part: a.part, ref: m.ref, u: acct.u, url: a.url }, deps.extFetch, { via: deps.via }); }
  catch (e) { const err = new MailboxError('download'); err.detail = String((e && e.message) || e) + (e && e.cause ? ' — ' + e.cause : ''); throw err; } // keep the cause: the code alone cannot tell CORS from a 404
  return { blob: new Blob([bytes], { type: 'application/pdf' }), ext: 'pdf', name: a.name };
}

// The webmail link to the message. Stored when the webmail can be searched by Message-ID in its URL (Gmail);
// otherwise resolved now from the webmail's own id, which is never stored (Outlook).
export async function messageUrlAtClick(record, deps) {
  if (isMailRecord(record) && record.extra.messageUrl) return record.extra.messageUrl;
  const { def, acct, m } = await findFresh(record, deps);
  const t = def.open && def.open.messageById;
  if (!t) return null;
  return t.split('{u}').join(encodeURIComponent(acct.u)).split('{thread}').join(encodeURIComponent(m.thread)).split('{account}').join(encodeURIComponent(acct.account));
}
