// Outlook.com (outlook.live.com) as a mail COLLECTION (EMAIL-SOURCE.md §3.4) — data, not code. Read with the
// user's own session in its open tab: no OAuth scope, no stored credential, nothing leaves the browser.
// Verified 2026-12-14 against a real signed-in session (read-only):
//   every call  POST /owa/N/service.svc?action=<A>&app=Mail, header `action: <A>`, JSON body (Exchange JSON)
//               only the captured `authorization: MSAuth1.0 …` header is needed (without it: 401)
//   account     action GetOwaUserConfiguration → SessionSettings.UserEmailAddress (not in the tab title)
//   search      action FindItem on the inbox with a Restriction (dates, HasAttachments, Subject contains,
//               InternetMessageId equals). The free-text QueryString returns nothing here (Outlook's search box
//               uses a separate service from a worker), so the prefilter is a Restriction. The LIST already
//               carries InternetMessageId, Subject, From and DateTimeReceived.
//   detail      action GetItem (batched ItemIds) → Body (HTML), Attachments [{AttachmentId, Name, ContentType, Size}]
//   attachment  action GetAttachment → Attachments[0].Content, base64
//   link        /mail/N/deeplink/read/<ItemId> opens the message; the ItemId is internal, so it is resolved by
//               Message-ID at click time, never stored
// Limits: the inbox folder only (Exchange cannot search every folder deeply from FindItem), and outlook.office.com
// (work and school accounts) is a different host, not covered by this definition.
const P = (u) => ({ __type: 'PropertyUri:#Exchange', FieldURI: u });
const K = (v) => ({ __type: 'FieldURIOrConstantType:#Exchange', Item: { __type: 'Constant:#Exchange', Value: v } });
const HDR = { __type: 'JsonRequestHeaders:#Exchange', RequestServerVersion: 'V2018_01_08' };
const contains = (word) => ({ __type: 'Contains:#Exchange', Item: P('Subject'), Constant: { __type: 'Constant:#Exchange', Value: word }, ContainmentMode: 'Substring', ContainmentComparison: 'IgnoreCase' });
const WORDS = ['factura', 'invoice', 'receipt', 'recibo', 'rechnung', 'facture', 'fattura', 'fatura', 'quittung', 'order confirmation', 'confirmación de pedido'];
const findItem = (restriction, max) => ({
  __type: 'FindItemJsonRequest:#Exchange', Header: HDR,
  Body: {
    __type: 'FindItemRequest:#Exchange',
    ItemShape: { __type: 'ItemResponseShape:#Exchange', BaseShape: 'IdOnly', AdditionalProperties: [P('Subject'), P('DateTimeReceived'), P('From'), P('HasAttachments'), P('InternetMessageId')] },
    ParentFolderIds: [{ __type: 'DistinguishedFolderId:#Exchange', Id: 'inbox' }],
    Traversal: 'Shallow',
    Paging: { __type: 'IndexedPageView:#Exchange', BasePoint: 'Beginning', Offset: 0, MaxEntriesReturned: max },
    Restriction: { __type: 'RestrictionType:#Exchange', Item: restriction },
  },
});

export default {
  id: 'outlook',
  kind: 'mailbox',
  name: 'Outlook',
  service: 'outlook.live.com',
  version: '2026-12-14',
  match: ['https://outlook.live.com/*'],
  auth: { mode: 'bearer', tokenMatch: '^MSAuth1\\.0 ', replayHeaders: ['authorization'], capturePaths: ['/owa/'] },
  accountFrom: {
    urlIndex: '/mail/(\\d+)/',
    request: { path: '/owa/{ctx.u}/service.svc?action=GetOwaUserConfiguration&app=Mail', headers: { action: 'GetOwaUserConfiguration' }, body: {}, emailPath: 'SessionSettings.UserEmailAddress' },
  },
  schema: 'receipt@1',
  api: {
    host: 'https://outlook.live.com',
    list: {
      path: '/owa/{ctx.u}/service.svc?action=FindItem&app=Mail', method: 'POST', headers: { action: 'FindItem' },
      paging: 'windows', windows: { span: '60d', max: '3y', fullAt: 250, format: 'YYYY-MM-DDT00:00:00Z' },
      body: findItem({
        __type: 'And:#Exchange',
        Items: [
          { __type: 'IsGreaterThanOrEqualTo:#Exchange', Item: P('DateTimeReceived'), FieldURIOrConstant: K('{windowFrom}') },
          { __type: 'IsLessThan:#Exchange', Item: P('DateTimeReceived'), FieldURIOrConstant: K('{windowTo}') },
          { __type: 'Or:#Exchange', Items: [{ __type: 'IsEqualTo:#Exchange', Item: P('HasAttachments'), FieldURIOrConstant: K('true') }, ...WORDS.map(contains)] },
        ],
      }, 250),
      itemsPath: 'Body.ResponseMessages.Items.0.RootFolder.Items',
      detail: {
        path: '/owa/{ctx.u}/service.svc?action=GetItem&app=Mail', method: 'POST', headers: { action: 'GetItem' }, batchSize: 20,
        body: {
          __type: 'GetItemJsonRequest:#Exchange', Header: HDR,
          Body: { __type: 'GetItemRequest:#Exchange', ItemShape: { __type: 'ItemResponseShape:#Exchange', BaseShape: 'IdOnly', BodyType: 'HTML', AdditionalProperties: [P('Subject'), P('From'), P('DateTimeReceived'), P('InternetMessageId'), P('Body'), P('Attachments'), P('ToRecipients')] }, ItemIds: '{batch}' },
        },
        batchItem: { __type: 'ItemId:#Exchange', Id: '{ItemId.Id}' },
        itemsPath: 'Body.ResponseMessages.Items', matchPath: 'Items.0.ItemId.Id', idPath: 'ItemId.Id', as: '_detail',
      },
    },
  },
  fields: { internalId: 'ItemId.Id', date: 'DateTimeReceived' },
  // One listed item is one message: its detail answer holds it as Items[0].
  message: {
    list: '_detail.Items',
    messageId: 'InternetMessageId', from: 'From.Mailbox.EmailAddress', fromName: 'From.Mailbox.Name', to: 'ToRecipients.0.EmailAddress',
    subject: 'Subject', date: 'DateTimeReceived', html: 'Body.Value',
    attachments: 'Attachments', attachment: { part: 'AttachmentId.Id', name: 'Name', mime: 'ContentType', size: 'Size' },
  },
  // Message-ID → Outlook's own ids at open time: the same FindItem with an equality restriction.
  resolve: { body: findItem({ __type: 'IsEqualTo:#Exchange', Item: P('InternetMessageId'), FieldURIOrConstant: K('{messageId}') }, 5) },
  open: {
    messageById: 'https://outlook.live.com/mail/{u}/deeplink/read/{thread}',
    attachmentRequest: {
      path: '/owa/{ctx.u}/service.svc?action=GetAttachment&app=Mail', headers: { action: 'GetAttachment' },
      body: { __type: 'GetAttachmentJsonRequest:#Exchange', Header: HDR, Body: { __type: 'GetAttachmentRequest:#Exchange', AttachmentIds: [{ __type: 'RequestAttachmentId:#Exchange', Id: '{part}' }] } },
      contentPath: 'Body.ResponseMessages.Items.0.Attachments.0.Content', encoding: 'base64',
    },
  },
};
