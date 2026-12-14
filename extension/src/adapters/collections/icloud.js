// iCloud Mail as a mail COLLECTION (EMAIL-SOURCE.md §3.4) — data, not code. Read with the user's own session in
// an open icloud.com tab: no app-specific password, no stored credential, nothing leaves the browser.
// Verified 2026-12-14 against a real signed-in session (read-only, apart from one message opened in the web UI to
// observe it, which that UI marked as read):
//   start-up    POST setup.icloud.com/setup/ws/1/validate → dsInfo.dsid, the iCloud address, and the account's own
//               mail server (webservices.mccgateway.url, "pNN-mccgateway.icloud.com" — it differs per account)
//   every call  on that server, `?dsid=<dsid>` + the session cookies; nothing else is needed
//   folders     POST mailws2/v1/geqs/query {domain:"mailbox"} → [{identifier, name}] (31 → INBOX…)
//   search      POST mailws2/v1/message/list {domain:"email", predicate, properties, limit, orderby}: a predicate on
//               stateInternalDate (milliseconds) or messageId (exact); the list carries messageId, From, Subject
//               (header fields), the folder (mboxRef) and the MIME parts. hasAttachment cannot be a predicate.
//   body        POST mailws2/v1/message/get {uid, parts:[html part], dontMarkAsRead:true, sessionHeaders:{folder:<NAME>}}
//               → parts[0].content and the message guid
//   attachment  message/get returns binary parts mangled into JSON text, so the PDF is taken from the original
//               message: GET mailws2/v1/message/download?guid=<guid> (.eml), read with the MIME reader
const HDR = (name, alias) => ({ type: 'fieldOf', property: 'rfc822HeaderBytes', value: name, alias, decoder: 'encodedWords' });
const NOT_DELETED = { type: 'eq', expression: { type: 'fieldOf', property: 'flags', value: 'DELETED' }, value: false };
const listBody = (predicate, limit) => ({
  domain: 'email',
  properties: ['uid', 'identifier', 'stateInternalDate', 'hasAttachment', 'messageId', 'mboxRef', 'parts', HDR('From', 'from'), HDR('To', 'to'), HDR('Subject', 'subject')],
  limit, predicate,
  orderby: { expressions: [{ property: 'stateInternalDate', type: 'property' }], ascending: false },
});
const WORDS = 'factura|invoice|receipt|recibo|rechnung|facture|fattura|fatura|quittung|order confirmation|confirmaci[oó]n de pedido';

export default {
  id: 'icloud',
  kind: 'mailbox',
  name: 'iCloud Mail',
  service: 'icloud.com',
  version: '2026-12-14',
  match: ['https://www.icloud.com/*'],
  hosts: ['https://*.icloud.com'],
  auth: { mode: 'cookie', replayHeaders: [] },
  // The start-up call names the account and gives the per-account values every other call needs.
  accountFrom: {
    session: {
      host: 'https://setup.icloud.com', path: '/setup/ws/1/validate', method: 'POST', rawBody: '', contentType: 'text/plain',
      emailPath: ['dsInfo.iCloudAppleIdAlias', 'dsInfo.primaryEmail'],
      ctx: { dsid: 'dsInfo.dsid', gateway: 'webservices.mccgateway.url' },
    },
  },
  schema: 'receipt@1',
  api: {
    host: 'https://www.icloud.com', hostFromCtx: 'gateway',
    list: {
      path: '/mailws2/v1/message/list?dsid={ctx.dsid}', method: 'POST', contentType: 'text/plain',
      paging: 'windows', windows: { span: '30d', max: '3y', fullAt: 200, format: 'epochMs' },
      body: listBody({ type: 'gt', expression: { property: 'stateInternalDate' }, value: '{windowFrom}', and: [{ type: 'lt', expression: { property: 'stateInternalDate' }, value: '{windowTo}' }, NOT_DELETED] }, 200),
      itemsPath: 'domainObjects',
      // message/get needs the folder NAME; the list only has its number.
      lookups: [{ as: '_folder', path: '/mailws2/v1/geqs/query?dsid={ctx.dsid}', method: 'POST', contentType: 'text/plain', body: { domain: 'mailbox', properties: ['identifier', 'name'] }, itemsPath: 'domainObjects', key: 'identifier', value: 'name', itemKey: 'mboxRef.id' }],
      detail: {
        perItem: true, method: 'POST', contentType: 'application/json', as: '_detail',
        path: '/mailws2/v1/message/get?dsid={ctx.dsid}',
        body: { uid: '{uid}', parts: ['{parts[contentType=text/html].partId}'], dontMarkAsRead: true, sessionHeaders: { folder: '{_folder}', condstore: 1, qresync: 1, threadmode: 1 } },
        onlyIf: [{ path: 'hasAttachment', re: '^true$' }, { path: 'subject', re: WORDS }],
      },
    },
  },
  fields: { internalId: 'identifier', date: 'stateInternalDate' },
  message: {
    list: '.', thread: '_detail.guid',
    messageId: 'messageId', from: 'from', subject: 'subject', to: 'to', date: 'stateInternalDate', html: '_detail.parts.0.content',
    attachments: 'parts', attachment: { part: 'partId', mime: 'contentType', size: 'size' },
  },
  resolve: { body: listBody({ type: 'eq', expression: { property: 'messageId' }, value: '{messageId}', and: [NOT_DELETED] }, 5) },
  open: { attachmentEml: { path: '/mailws2/v1/message/download?dsid={ctx.dsid}&guid={thread}&filename=message.eml' } },
};
