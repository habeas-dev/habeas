// Gmail as a mail COLLECTION (EMAIL-SOURCE.md §3.3) — data, not code. Read with the user's own Gmail session in
// its open tab, exactly like any source: no OAuth scope, no stored credential, nothing leaves the browser.
// Verified 2026-12-14 against a real signed-in session (read-only):
//   search  POST /sync/u/N/i/bv  body [[79, pageSize, null, query]]  → threads at [2]; at most ~250 per call
//   detail  POST /sync/u/N/i/fd  body [[[threadId, 1], …], 2]        → threads at [1], messages at thread[2]
//   both need the captured x-gmail-btai + x-framework-xsrf-token headers (cookies alone → 400/500)
//   message m = [msgId, d]: d[10][16] = From address · d[3][0] = [1, reply-to, name] (absent in most mail)
//     · d[0][0] = [1, to, name] · d[4] subject · d[7] Message-ID
//     · d[16] epoch ms · d[5][1][k][2][1] HTML parts · d[13][k][0] = [1, part, 1, [0, url, name, mime, size]]
//   attachment GET /mail/?authuser=<email>&ui=2&view=att&th=<MESSAGE id in hex>&attid=<part> (no session key, no
//     expiry) → redirect to mail-attachment.googleusercontent.com, CORS-open. th=thread-f:… fails (re-verified
//     2026-12-14); the hex of msg-f:<decimal> works, and names the message even in a multi-message thread
//   the sender's display name is only in the SEARCH list: thread[0][4] = [[msgId, [1, from, name]], …]
//   `rfc822msgid:<Message-ID>` as the search text finds exactly that message
//   (2026-12-14, one real year: 1041 messages, 1040 with a Message-ID; d[3] was missing in 3 of 4 messages)
// Gmail's private formats change without notice: when they do, this file is what needs updating.
export default {
  id: 'gmail',
  kind: 'mailbox',
  name: 'Gmail',
  service: 'mail.google.com',
  version: '2026-12-14',
  match: ['https://mail.google.com/*'],
  auth: { mode: 'cookie', replayHeaders: ['x-gmail-btai', 'x-framework-xsrf-token'], capturePaths: ['/sync/u/'] },
  // Loading Gmail sends no /sync/ request (the first page comes embedded in the HTML), so a background tab opened
  // to renew the session captures nothing until it searches: these fragments make it search (verified 2026-12-14).
  session: { nudge: ['#search/has%3Aattachment', '#search/in%3Ainbox'] },
  // Which signed-in account a tab is, and its /u/N/ index: from the tab (title "… - me@example.com - Gmail").
  accountFrom: { title: '([^\\s]+@[^\\s]+)\\s+-\\s+Gmail\\s*$', urlIndex: '/mail/u/(\\d+)/' },
  // Messages worth indexing: a PDF attached, or an invoice word in the SUBJECT (a short, extendable multilingual
  // list), plus the senders of confirmed rules. Measured on a real mailbox (2026-12-14): `has:attachment` or the
  // same words anywhere in the body matched ~3,900 threads a year (marketing mail); this matches ~840.
  prefilter: 'filename:pdf OR subject:(factura OR facturas OR invoice OR receipt OR recibo OR rechnung OR facture OR fattura OR fatura OR quittung OR "order confirmation" OR "confirmación de pedido")',
  schema: 'receipt@1',
  api: {
    host: 'https://mail.google.com',
    list: {
      path: '/sync/u/{ctx.u}/i/bv', method: 'POST', params: { hl: 'en', rt: 'r', pt: 'ji' },
      paging: 'windows', windows: { span: '60d', max: '3y', fullAt: 250, format: 'YYYY/MM/DD' },
      vars: { q: '({filter}) -from:me after:{windowFrom} before:{windowTo}' }, // never the account's own sent mail
      body: [[79, 250, null, '{q}']],
      itemsPath: '2',
      detail: {
        path: '/sync/u/{ctx.u}/i/fd?hl=en&rt=r&pt=ji', method: 'POST', batchSize: 20,
        body: ['{batch}', 2], batchItem: ['{0.3}', 1],
        itemsPath: '1', matchPath: '0', idPath: '0.3', as: '_detail',
      },
    },
  },
  fields: { internalId: '0.3', date: '0.2' },
  // Per message, relative to one element of the thread detail's message list (_detail.2[]).
  message: {
    list: '_detail.2', ref: '0', // ref: the message's own id (msg-f:<decimal>), for the attachment link
    messageId: '1.7', from: '1.10.16', fromName: '1.3.0.2', to: '1.0.0.1', subject: '1.4', date: '1.16',
    html: '1.5.1[].2.1',
    attachments: '1.13', attachment: { part: '0.1', name: '0.3.2', mime: '0.3.3', size: '0.3.4' },
    // Fields only the search list carries, joined by message id (the detail's '0' = the list entry's '0').
    fromList: { list: '0.4', id: '0', key: '0', fields: { from: '1.1', fromName: '1.2' } },
  },
  // Resolve a Message-ID back to Gmail's own ids at open time (one search), then build the links.
  resolve: { q: 'rfc822msgid:{messageIdBare}' },
  open: {
    message: 'https://mail.google.com/mail/?authuser={account}#search/rfc822msgid%3A{messageId}',
    attachment: 'https://mail.google.com/mail/?authuser={account}&ui=2&view=att&th={ref:hex}&attid={part}',
    // Fetched by the extension: the link redirects to another Google host the page cannot read from (status 0),
    // while the extension gets the file (checked on a real mailbox: a 372 KB PDF in about two seconds).
    attachmentVia: 'extension',
  },
};
