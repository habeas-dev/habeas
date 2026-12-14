// Opening a document that lives in a mailbox (EMAIL-SOURCE.md §6). The index holds only the standard
// Message-ID and the attachment's position, so at open time the webmail is asked again — one search by
// Message-ID in the user's own signed-in tab — and the file is downloaded straight from it. Nothing is cached.
// Dependencies are injected (background/pages supply the real ones; tests a fake webmail).
import { collectionDef } from './mailbox.js';
import { messagesFromDocs, attachmentUrl, accountOfTab, isPdf } from './collection.js';
import { normalizeMessageId } from './mailid.js';
import { listInventory } from '../runtime/inventory.js';

export const isMailRecord = (record) => !!(record && record.extra && record.extra.mailbox && record.extra.messageId);

export class MailboxError extends Error { constructor(code) { super('mailbox:' + code); this.code = code; } }

// deps: resolveNet(def), getTab(tabId), loadAuth(def), list? (listInventory)
export async function fetchFromMailbox(record, deps) {
  if (!isMailRecord(record)) throw new MailboxError('notmail');
  const x = record.extra;
  const def = collectionDef(x.mailbox.provider);
  if (!def) throw new MailboxError('unknown');
  if (x.messageIdKind === 'computed' || !normalizeMessageId(x.messageId)) throw new MailboxError('noid');
  if (!x.attachment) throw new MailboxError('noattachment');
  const net = await deps.resolveNet(def);
  if (!net) throw new MailboxError('notab');
  const acct = accountOfTab(def, (await deps.getTab(net.tabId)) || {});
  if (!acct) throw new MailboxError('noaccount');
  if (x.mailbox.account && acct.account !== x.mailbox.account) throw new MailboxError('otheraccount');
  const auth = await deps.loadAuth(def);
  const q = String(def.resolve.q).split('{messageIdBare}').join(x.messageId.slice(1, -1)).split('{messageId}').join(x.messageId);
  const eff = { ...def, api: { ...def.api, list: { ...def.api.list, paging: 'none', windows: undefined, vars: { ...(def.api.list.vars || {}), q } } } };
  const docs = await (deps.list || listInventory)(eff, { ...(auth || {}), __ctx: { ...((auth && (auth.__ctx || auth.ctx)) || {}), u: acct.u } }, net, {});
  const m = messagesFromDocs(def, docs).find((mm) => normalizeMessageId(mm.messageId) === x.messageId);
  if (!m) throw new MailboxError('gone');
  const a = (m.attachments || []).filter(isPdf)[(x.attachment.position || 1) - 1];
  if (!a) throw new MailboxError('gone');
  const res = await net(attachmentUrl(def, { account: acct.account, thread: m.thread, part: a.part }), { method: 'GET', credentials: 'include' });
  if (!res || !res.ok) throw new MailboxError('download');
  const blob = await res.blob();
  return { blob: new Blob([blob], { type: 'application/pdf' }), ext: 'pdf', name: a.name };
}
