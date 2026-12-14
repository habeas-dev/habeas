// Yahoo Mail as a mail COLLECTION (EMAIL-SOURCE.md §3.4) — data, not code. Read with the user's own session in its
// open tab: no OAuth scope, no stored credential, nothing leaves the browser.
// Verified 2026-12-14 against a real signed-in session (read-only; a new mailbox with a few forwarded invoices):
//   session     cookies + a `wssid` query parameter, and the mailbox id in every API path — both captured from the
//               webmail's own requests (context values, like any source's)
//   search      GET /ws/v3/mailboxes/@.id==<mailbox>/messages/@.select==q?q=… — the query language takes
//               `date:[<epoch s> TO <epoch s>]`, `from:<address>`, `count:N offset:N` (paging lives INSIDE q).
//               The LIST carries headers.subject/from/to/date (epoch seconds)/messageIdRfc822 and the attachments
//               with their type and their own download link. There is no search by Message-ID (every syntax tried
//               was refused), so a message is found again by sender and date and confirmed by its Message-ID.
//   body        GET …/messages/@.id==<id>/content/simplebody/full → result.simpleBody.html, one per message
//   attachment  each attachment's downloadUrl, on apis.mail.yahoo.com — which refuses the page's origin, so the
//               extension fetches it itself (host permission for that host, same registrable domain)
// Limits: the search cannot pre-filter by attachment type, so every message of a window is LISTED (headers only)
// and only likely invoices are opened (a PDF attached, or an invoice word in the subject).
const WORDS = 'factura|invoice|receipt|recibo|rechnung|facture|fattura|fatura|quittung|order confirmation|confirmaci[oó]n de pedido';

export default {
  id: 'yahoo',
  kind: 'mailbox',
  name: 'Yahoo Mail',
  service: 'mail.yahoo.com',
  version: '2026-12-14',
  match: ['https://mail.yahoo.com/*'],
  hosts: ['https://apis.mail.yahoo.com'],
  auth: {
    mode: 'cookie', replayHeaders: [], capturePaths: ['/ws/', '/psearch/', '/xobni/'],
    context: [{ name: 'wssid', match: '[?&]wssid=([^&]+)' }, { name: 'mailbox', match: 'mailboxes/@\\.id==([^/?&]+)' }],
  },
  accountFrom: { title: '([^\\s]+@[^\\s]+)\\s+-\\s+Yahoo Mail\\s*$' },
  schema: 'receipt@1',
  api: {
    host: 'https://mail.yahoo.com',
    list: {
      path: '/ws/v3/mailboxes/@.id=={ctx.mailbox}/messages/@.select==q',
      params: { q: 'acctId:1 date:[{windowFrom} TO {windowTo}] count:200 offset:0', wssid: '{ctx.wssid}', appId: 'YMailNovation' },
      paging: 'windows', windows: { span: '30d', max: '3y', fullAt: 200, format: 'epoch' },
      itemsPath: 'result.messages',
      detail: {
        perItem: true, method: 'GET', as: '_detail',
        path: '/ws/v3/mailboxes/@.id=={ctx.mailbox}/messages/@.id=={id}/content/simplebody/full?wssid={ctx.wssid}&appId=YMailNovation',
        onlyIf: [{ path: 'attachments', re: '"subtype":"pdf"' }, { path: 'headers.subject', re: WORDS }],
      },
    },
  },
  fields: { internalId: 'id', date: 'headers.date' },
  // The listed item IS the message.
  message: {
    list: '.', thread: 'id',
    messageId: 'headers.messageIdRfc822', from: 'headers.from.0.email', fromName: 'headers.from.0.name', to: 'headers.to.0.email',
    subject: 'headers.subject', date: 'headers.date', html: '_detail.result.simpleBody.html',
    attachments: 'attachments', attachment: { part: 'partId', name: 'filename', mime: 'subtype', size: 'size', url: 'downloadUrl' },
  },
  resolve: { param: 'q', q: 'acctId:1 from:"{from}" date:[{dayFrom} TO {dayTo}] count:50 offset:0' },
  open: { attachmentFromField: true, attachmentVia: 'extension' },
};
