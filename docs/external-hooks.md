# External hooks — integrate your web app with Habeas

Any website can ask a user's Habeas extension to (A) **propose a workflow** (a `source → your-own
sink` route) and, once the user approves it in Habeas, (B) **request collection**. Two rules make
this safe, and they are non-negotiable:

- **Origin-bound sink** — the sink URL host **must equal your own origin's host**. Habeas will only
  ever send the user's data back to *you*, never to a third party. A proposal for any other host is
  rejected outright.
- **Explicit consent** — nothing is registered or run until the user clicks **Allow** on Habeas's
  own consent screen. `collect` on an already-granted route does not re-prompt, but can never widen
  scope (different source, different sink, extra categories) without a fresh proposal.

There is **no allowlist**: any origin may *propose*. Security comes from the two rules above, plus
the fact that collection always runs in a **dedicated tab** (foregrounded only when the user must
log in — Habeas never handles credentials), and is rate-limited and logged.

## Talking to the extension

Habeas injects a small bridge on every https page (and on `http://localhost` / `http://127.0.0.1` for local
development). You communicate with `window.postMessage`; the bridge relays to the extension and posts the reply
back to your page (same-origin only). Sinks must be **https** — except **loopback** hosts (`localhost`,
`*.localhost`, `127.x.x.x`), which may be plain `http://` (the browsers' *potentially trustworthy origin*
rule: the traffic never leaves the machine), so the whole flow works against a plain-http local dev server.
Origin-binding still applies: only a page served on localhost can propose a localhost sink.

```js
function habeas(api, payload) {
  return new Promise((resolve) => {
    const id = 'h' + Math.random().toString(36).slice(2);
    function onMsg(ev) {
      const d = ev.data;
      if (ev.source !== window || !d || d.__habeasExt !== 'res' || d.id !== id) return;
      window.removeEventListener('message', onMsg);
      resolve(d.response);
    }
    window.addEventListener('message', onMsg);
    window.postMessage({ __habeasExt: 'req', id, api, payload }, location.origin);
  });
}
```

All replies are `{ ok, status, ... }` — the call never throws across the boundary. If Habeas isn't
installed, no reply arrives (time out how you like).

## A. Propose a workflow

```js
const res = await habeas('propose-workflow', {
  source: 'carrefour-es',                        // a source in the user's Habeas library
  sink:   { type: 'http', url: 'https://tiquetera.app/ingest',   // MUST be your own origin's host
            headers: { 'x-pair-token': '…' } },  // optional; sent with every delivery
  filter: { categories: ['grocery'] },           // optional; scope the data
});
// → { ok:true, status:'pending', requestId } — Habeas opened its consent screen.
// → { ok:false, status:'denied', error:'origin-bound: …' } if the sink host ≠ your origin.
```

`status:'pending'` means the consent screen is open. Poll **status** to learn the outcome:

```js
const { grants, routes, sink } = await habeas('status');
// grants: [{ grantId, source, sinkOrigin }]  — the routes YOU established via propose/consent.
//         These are ACTIONABLE: each grantId feeds `collect` / `list-groups` / `revoke-grant`.
//         (the list-sources capability grant is not listed.)
// routes: [{ source, name, service, categories, trust, mode, enabled }]  — the full delivery config
//         pointed at your sink, INCLUDING routes the user wired by hand in Habeas's Settings (which
//         have no grant). mode: 'external' (via propose/consent) | 'auto' | 'manual'. Origin-bound
//         and PUBLIC metadata only — never accounts, documents or data. Use it to show the user
//         everything currently routed to you, not just what you set up through the consent flow.
// sink:   { registered, name? } — whether your origin is registered as a DESTINATION at all (via
//         register-sink OR a past proposal), even before any source is routed to it.
```

`grants` and `routes` answer different questions — "what can I trigger" vs "what is configured to reach
me". A source you connected appears in both; a source the user routed to you by hand appears only in
`routes` (no grantId, so you cannot `collect` it — the user drives it from Habeas).

## A′. Register as a destination (no source, no grant)

Sometimes you want to pair as a **destination first** and let the user choose sources afterwards, from
Habeas — instead of proposing a specific source. `register-sink` does exactly that: it registers your
origin-bound sink (with your delivery credential) and **grants you nothing** — no source, no pull
capability.

```js
const res = await habeas('register-sink', {
  sink: { type: 'http', url: 'https://tiquetera.app/ingest',   // MUST be your own origin's host
          headers: { 'x-pair-token': '…' } },                  // optional; sent with every delivery
});
// → { ok:true, status:'pending', requestId } — Habeas opened its consent screen ("be a destination?").
// → { ok:false, status:'denied', error:'origin-bound: …' } if the sink host ≠ your origin.
```

After the user approves, `status.sink.registered` becomes `true`. You cannot `collect` anything — you
only **receive** what the user routes to you (they wire sources → your sink in Habeas's Settings; those
appear in `status.routes` with no grant). Re-registering rotates the credential the same way a
re-proposal does (omit `headers` to keep the paired token). This is the push counterpart to `propose`:
`propose` = "let me fetch this source"; `register-sink` = "let me be a destination you send to".

**Connecting a second source?** Omit `sink.headers` in the new proposal: your origin's sink keeps the
pairing credential it already stores (you only ever saw the token once, so absence means "don't change
it"). Send `headers` again only to rotate the credential.

## A″. Records without files, and showing one on demand

Open to **any** consumer, not to a particular one. A ledger app, a spreadsheet, an accountant's portal —
anything that reconciles against records rather than storing documents.

The shape is always the same: you want the **list** of invoices, not the invoices. Something matching a
card charge needs Amazon's records and emphatically does not want five thousand PDFs — but when the user
asks *what was this charge?*, something has to be able to show the document.

Declare an **empty** artifact list on your sink and you receive records and no files:

```js
await habeas('register-sink', {
  sink: { type: 'http', url: 'https://cuentamo.app/ingest',
          accepts: { artifacts: [] } },   // [] = "these kinds, and there are none" → records only
});
```

Then, when the user wants to see one, ask Habeas to display it:

```js
await habeas('show-document', { source: 'amazon:', internalId: '405-1234567-1234567' });
// → { ok:true, status:'shown' }    Habeas opened its own viewer, in its own tab
// → { ok:false, status:'denied' }
```

`source` and `internalId` are the pair you were already given: `source` is the `source` field of the
multipart delivery (the `id:stream` store key), `internalId` is the record's own. `internalId` alone is
NOT a handle — it is unique within its source and stream, not globally.

**The document never crosses.** Nothing comes back but an acknowledgement: Habeas opens the file in its
own tab (or, when the entry has no file or it cannot be read back, a card with what is stored about it: merchant,
date, amount, description, items), and what appears there is between the extension and the person looking at it. That absence of a
return channel is what makes the capability safe to grant at all.

Two rules, both enforced:

- **You may only show what was routed to you.** The record must have been routed to your own sink —
  either delivered to it as content, or handed to you as a pointer by the `query` hook. (These are two
  separate ledgers: a pointer never counts as a content delivery, so being pointed to a document does not
  suppress a later content delivery of it, and vice versa.) A consumer can display something it was given;
  it cannot go fishing through documents the user never sent it.
- **Every refusal is identical.** `denied` covers "not yours", "no such entry" and "you are not a paired
  integration" alike. If they read differently you could walk ids and learn what
  somebody owns without receiving a byte, and the refusal would become the leak.

## B. Request collection

```js
const res = await habeas('collect', { grantId });
// status: 'collecting' (a live session existed → running now)
//       | 'needs-login' (Habeas surfaced the source's login tab; the user authenticates, then it runs)
//       | 'debounced'   (rate-limited; try again shortly)
//       | 'denied'      (no such grant for your origin)
```

**Archive-only sync** — deliver what Habeas has already collected, without contacting the source
(no tab, no session, no login): pass `fromStore: true`. Only documents this route hasn't delivered
yet are sent (per-route dedupe as always); per-item files (PDFs) come along only when a site tab
happens to be open — records always deliver.

```js
await habeas('collect', { grantId, fromStore: true });          // → { ok:true, status:'done', fromStore:true, sent, found, rejected }
await habeas('collect', { grantId, group, fromStore: true });   // one account only
await habeas('collect', { grantId, fromStore: true, force: true }); // re-send the WHOLE archive, ignoring the ledger
// `found` = candidate documents in the archive; `sent` = positively acknowledged by your sink;
// `rejected` = your sink refused them (they stay undelivered and retry). found === 0 → the archive
// holds nothing new (collect from the source first). status:'error' + error on a delivery failure.
// `force` is the recovery path (e.g. records once marked delivered that your side dropped) — safe
// as long as your sink dedupes, which the acknowledgment protocol below assumes anyway.
```

### Per-record acknowledgment (recommended for http consumers)

Delivery marking is **positive-confirmation**: if your sink's JSON reply includes
`accepted: [id…]` (the canonical records' `id`s you actually incorporated — applied, queued for
review, or recognized as an already-known duplicate), Habeas marks ONLY those as delivered; the rest
stay pending and retry on the next sync. Optionally include `rejected: [id…]` for observability. A
reply without `accepted` keeps the old contract: HTTP 2xx confirms the whole batch. Never reply 2xx
while silently dropping records — without `accepted`, that marks them delivered and they will not be
re-sent.

Collection lists the source, delivers only **new** documents (Habeas dedupes per route), and POSTs
to your sink a `multipart/form-data` with: `records` (JSON manifest of normalized records — each
carries a `extra` object with the raw source fields), `files[]` (PDFs when available), `source`
(e.g. `carrefour-es`) and `service`. Re-running only ever sends what's new.

## C. List groups (accounts) — for sources that group their data

Some sources (a **bank** with several accounts, a broker with several portfolios) split their data
into **groups**. Before collecting, ask which groups exist so the user can pick:

```js
const res = await habeas('list-groups', { grantId });
// status: 'ok'           → res.groups: [{ id, name, iban, currency, … }]  (fields per the source; sensitive ones may be masked, e.g. "ES12 **** 3456")
//       | 'needs-login'  (Habeas opened the source's login tab; retry after the user authenticates)
//       | 'denied'       (no such grant for your origin)
// Once a live enumeration has succeeded, its result is CACHED and served on every later call —
// status 'ok' + `cached: true`, no bank contact, no tab. Pass `{ grantId, refresh: true }` to force
// a fresh in-session enumeration (which may surface a login). Each group also carries `label`, the
// exact `record.group` label delivered on records — use it to relate groups to data.
// With no cache and no live session, if the user already picked their accounts in Habeas's own
// "Accounts" picker, you get that saved selection ({ id, name } per group). If the user restricted
// the source to some accounts, cached and live listings are filtered to that selection too —
// excluded accounts are never revealed.
```

Then collect **one group at a time** by passing its `id`:

```js
await habeas('collect', { grantId, group: accountId }); // only that account's items are listed + delivered
```

`list-groups` is grant-gated and origin-bound like everything else; it enumerates **in the source's
own tab** (in-session) and returns **metadata only** — never the items, never to another origin. A
source with no groups returns `groups: []` (use plain `collect`). Omitting `group` in `collect`
delivers **all** groups.

## Revoking your own grant

A consumer may drop a grant it no longer wants (pure scope reduction — no consent screen). Origin-bound
like everything else: you can only revoke grants that belong to your origin. The user's source/sink
config in Habeas stays; only your origin's capability to trigger it goes away.

```js
await habeas('revoke-grant', { grantId });   // → { ok:true, status:'ok' } | { ok:false, status:'denied' }
```

Re-approving a proposal never stacks duplicates: there is at most ONE grant per (origin, source) — a
fresh approval replaces the previous grant.

## D. List enabled sources (discovery)

Ask which sources the user currently has **enabled**, so your app can offer the relevant ones instead
of hardcoding source ids. Consent-gated per origin: the first call opens Habeas's consent screen and
returns `pending`; retry once the user allows it (the approval is remembered, so later calls are silent).

```js
let res = await habeas('list-sources');
// first time   → { ok:true, status:'pending' }   (Habeas opened its consent screen; retry shortly)
// once allowed → { ok:true, status:'ok', sources: [
//   { source:'ing-es', name:'ING España', service:'ing', categories:['banking'], trust:'community' }, … ] }
```

It returns **public metadata only**: id, name, service, categories, and the `first-party` / `community`
trust label. Never accounts, documents, routes, sinks, or your data. The list is not origin-specific;
it is the same set the user sees in Habeas. Revocable anytime under **Settings → Site integrations**.

Full spec (schema, status semantics, polling helper, security model): [`list-sources.md`](list-sources.md).

## E. Search the user's documents and get a pointer to the ones they pick (`query`)

Ask Habeas to **search** the user's own documents (any schema — receipts, invoices, transactions,
investments) for ones matching a filter. The matches are shown in **Habeas's own window**; for the ones
the user picks, you receive **only a pointer** — enough to remember the document exists and to re-open it
later — and, if you ask for them and the user allows it, a few facts about it (`details`, below). There is no channel out to your page: it only ever learns
`{ status:'shown' }` (identical whether zero or many matched, so it can't probe what a user owns), and the
document itself stays in Habeas.

```js
// First call from a new origin opens Habeas's consent screen (and registers your destination if you
// pass one, or reuses the one you already registered). Retry once allowed.
let res = await habeas('query', {
  sink: { type: 'http', url: 'https://yourapp.example/ingest' }, // omit if already registered
  ref: 'txn_abc123',              // opaque; Habeas hands it back with the pointer so you can link the pick
  query: {
    source: 'amazon.es',          // optional — restrict to one source
    sources: ['amazon.es', 'ikea'], // optional, since 0.11.2 — or to several; wins over `source`
    dateFrom: '2026-08-13',       // optional — booked-date range (YYYY-MM-DD)
    dateTo:   '2026-08-25',
    amount: -47.85,               // optional — matched on ABSOLUTE value ± tolerance
    amountTolerance: 0.02,        //            (so your signed charge matches a positive receipt total)
    text: 'amazon',               // optional — free text over counterparty / description / number
    currency: 'EUR',              // the currency of `amount`
    details: true,                // optional, from 0.11.5 — also the basic facts of what is linked, see below
    rates: {                      // optional, since 0.11.2 — to match purchases in other currencies
      base: 'EUR',                //   must be `currency`, or the rates are ignored
      days: { '2026-08-14': { USD: 0.9235 } }, // units of `base` for 1 of the other currency
    },
  },
});
// first time   → { ok:true, status:'pending' }   (Habeas opened its consent screen; retry shortly)
// once allowed → { ok:true, status:'shown' }      (Habeas opened its picker; the user chooses there)
```

**Several sources** (`sources`, since 0.11.2): ids of a source or of its adapter, as in `source`; up to 100. Absent or
empty means all. An id Habeas does not know is no error and is not told apart in the answer; if none is known, nothing
is searched, rather than everything. Bank and card movements that already go to your own destination are left out
unless you name their source, since they are the charge you are asking about; the user sees them listed as such.

**Other currencies** (`rates`, since 0.11.2): an entry in the currency of `amount` matches within `amountTolerance`. One
in another currency is converted at the rate of the entry's own day — or the last one before it, up to 7 days — and
matches within 10 %, the closest first; the user can change that margin. Without a rate it is listed last and marked, never compared by its bare
number. One limit: when a source does not state the currency of a receipt or movement, Habeas stores it as euros, so such
an entry may match a euro amount it should not. Habeas asks no third party for rates. Up to 130 days, 60 currencies a day and 128 KB of JSON; over any of
them the rates are ignored and the search goes on without them. Codes are
three capital letters and values positive numbers.

Earlier versions ignore these fields without saying so. Once the user has allowed `list-sources`, its `ok` answer
carries `queryFeatures: ['sources', 'rates', 'details']` with those this version takes; absent means none.

For each document the user ticks, Habeas POSTs a **pointer** to your origin-bound destination (server to
server, same auth as a collection), shaped:

```json
{ "_schema": "purchase-pointer@1", "ref": "txn_abc123", "source": "amazon.es",
  "merchantName": "Amazon", "externalId": "405-1234567-8901234", "internalId": "…",
  "sourceUrl": "https://…", "date": "2026-08-14", "docType": "order" }
```

Without `details` there is no amount, no line items and no counterparty beyond the merchant name. Match it to your own context by
`ref`. **To re-open the document later**, call `show-document` with its `{ source, internalId }` — Habeas
displays it in its **own** viewer (the contents never cross to you). `shown` means the user is looking at the
entry in Habeas, not that it had a file: with no document, or none that can be read back, Habeas shows the stored
facts and a link to the source. Habeas answers without reading the archive, which can be slow in the cloud; if the
entry turns out to have left it, the viewer says so itself. On `denied`, fall back to opening `sourceUrl`.

**The facts of the entry** (`details: true`, from 0.11.5, not released yet): the pointer also carries `entry`:

```json
"entry": { "title": "Two used books", "counterparty": "Example Bookshop", "amount": -9.99, "currency": "EUR",
           "date": "2026-08-14", "number": "P-77", "type": "PAYMENT" }
```

- Every field is optional and is left out when the source did not state it; `entry` itself is absent when nothing is
  left, or when the user did not allow it. `currency` is never assumed, and `number` is omitted when it equals `internalId`.
- Texts are plain, up to 255 characters. Bank accounts, cards and email addresses are covered (`•••• 9876`). A title
  can still name a person, and the permission tells the user so.
- Do not rely on the sign of `amount`: a movement is signed as its source reports it, and a receipt is positive.
- `merchantName` stays what it was, the name of the source; the shop is `counterparty`.
- Never included: the document, the articles, tax ids, addresses, means of payment, or the source's raw fields.
- It needs a permission that says so. One given without `details` does not cover it: the first request with `details`
  opens Habeas's consent screen and answers `pending`; retry as with the first one. The user is asked **once**. If they
  refuse, later requests work as before and pointers come without `entry`; revoking the permission starts over.
- The user sees the exact text of each entry they tick before linking it.

The picker lists purchases first and bank or card movements last, since those are usually the very charge you are
asking about, and marks the entries known to have no document. Your `query` is only its starting point: the user sees
the amount, dates, text and source, and may change them and search again. None of that is reported to your page.

A pointer you were handed is recorded in a **pointer ledger**
kept separate from content deliveries — it authorizes exactly this re-open and nothing more, and it is
dropped when the user revokes your `query` grant, after which `show-document` for those documents returns
`denied` again. The `query` response is deliberately uniform — `shown` whether
zero or many matched, `denied` whether the origin lacks a grant or the destination is gone. Bounded by the
user in the loop: nothing leaves without an explicit tick. Revocable under **Settings → Site integrations**.

## What Habeas will never do

- Send your users' data anywhere but your own origin.
- Store, transmit, or autofill credentials — login (incl. MFA) is always the user's, in their tab.
- Collect in the background with a stale/persisted session — no live session ⇒ interactive login.

Users can revoke any integration at any time under **Settings → Site integrations**.
