# The mailbox as a collection, and the sources derived from it — design

> Status: **phases 1–7 implemented on 2026-12-14, and phase 8 for Outlook.com, Yahoo and iCloud (extension
> 0.10.14.5 → 0.10.14.13), not yet released.** See §14 for what was verified
> on a real mailbox and what is still open.

## 1. Why

Many receipts and invoices never reach a service Habeas can read. Subscriptions, small shops, apps,
utilities and self-employed suppliers send them **by email**, often as a PDF attachment. A consumer
such as Cuéntamo asks Habeas "what is this bank movement?" through the `query` hook, and today only
documents from the existing sources can answer. Mail closes that gap.

Mail fits Habeas's thesis. The webmail is read **in the user's own, already signed-in browser
session**, like every other source:

- No credentials are stored.
- No mailbox content leaves the browser.
- No OAuth scope is needed. Gmail's read scope is a Google "restricted" scope with a recurring external
  security audit, which is out of reach for a project like this.

## 2. Principles (decided)

0. **The mailbox is a collection; providers are sources.** Two roles, kept apart:
   - **The mailbox is a collection**: a place that holds documents, like a Dropbox or Drive destination, except that it is read-only
     and the files in it were put there by the senders. Habeas does not download it; it **indexes** it.
   - **Each provider found in the index is a derived source**, and each of its contracts is an
     **account** of that source. Derived does not mean lesser: it is a real Habeas source, with
     everything a source has. That covers the sources list, the account picker, new-account notices
     and succession, auto mode, routes to sinks, the store and ledger keys, `query`'s `source`
     filter, and catalog publishing. What makes it derived is only its transport: it lists and
     fetches through the collection index and the mailbox, never through the provider's website.
1. **Any webmail, not just Gmail.** Gmail, Outlook/Hotmail, Yahoo, iCloud and others.
   - A **common mail layer** is written once: the message index, contract grouping and amount extraction.
   - What differs per webmail is a **data definition** on top of the extended generic engine: how to
     search, how to fetch a message's detail, and how to reach an attachment.
   - Adapters stay data, not code (rule #1).
2. **Index only, never a second copy.**
   - Receipts and invoices stay in the mailbox; Habeas never stores the file.
   - It stores a record of: which message, which attachment, issuer, date, amount, currency, contract
     and the mailbox account.
   - Opening an attachment downloads it straight from the webmail.
3. **Message identity is the standard `Message-ID` header**, never a provider's internal id. A
   **computed fallback** covers the rare message without one (§5).
4. **Provider = source, contract = account.** Each issuer becomes a *derived source* and each of its
   contracts an *account* within it, with the same picker, notices and succession rules as a bank's
   accounts. Contracts are found by **comparing repetitions** across that provider's invoices.
   - This works in any language and country, with no per-country rules and no AI.
   - National identifiers are optional boosters, never the basis.
5. **Digital PDFs only. Never scanned PDFs, never OCR.**
   - If an attachment has no extractable text, the record keeps the reference to the message and
     attachment and simply has no extracted fields.
   - No recognition is attempted.
6. **Automatic detection only proposes; the user confirms once.**
   - A confirmed rule is **sender + subject templates**, not the sender alone, because one sender often
     mails both invoices and other things.
   - Detection suggests the templates.
7. **Derived sources are shareable through the catalog**, like any source. Their definition holds the
   sender set, subject templates and where the contract key sits. The catalog validates regular
   expressions for safety before accepting one.

## 3. Architecture

```
COLLECTION (indexed, read-only)                       DERIVED SOURCES (real Habeas sources)
────────────────────────────                          ─────────────────────────────────────
webmail definition (data)                             one per provider, accounts = contracts
  search ─┐                                            list  = index entries matching its rule
  detail ─┼─► extended engine ─► collection index ──►  fetch = resolve in the mailbox at open time
  attach ─┘   (common mail layer:                      ─► canonical store, routes, query,
               candidates, extraction)                    show-document, catalog
```

### 3.1 Two roles

**The collection.** The mailbox is the only thing that touches the network. Its webmail definition is
captured and replayed like any other source (`auth.replayHeaders`, same registrable domain), and it
needs the user's consent once. Indexing it produces **collection entries**: message identity, attachment
reference, sender, subject, date, and extracted fields when there are any. It never produces a copy
of a file.

**The derived sources.** A derived source is an ordinary source definition, with
`via: "collection"` in place of a website `api.host`.
- Its **list** is the set of collection entries matching its rule (sender set + subject templates).
- Its **groups** are its contracts.
- Its **document fetch** resolves the attachment in whichever mailbox holds it.

Because the definition never names a webmail, the same derived source works whether that provider's
invoices arrive in Gmail, Outlook or both.

**Trust boundary.** A derived source never replays a session itself. The only session involved is the
mailbox's, used against the mailbox's own domain. The same-registrable-domain guard (rule #4) applies
to the webmail definition unchanged. `validate.js` learns that a `via: "collection"` source has no host
of its own.

**Generalization.** The same index applies to any collection that can list and return files, not only
mail. A Dropbox folder of invoice PDFs gathered by hand over the years is an example. The mailbox is
just the first collection kind. A folder collection is out of scope for the first phases but should not be
designed out.

### 3.2 Engine extensions the webmail definitions need

These are generic additions to `runtime/`, useful beyond mail:

| Need | Today | Extension |
|---|---|---|
| POST a JSON body built from a template | POST bodies are form-encoded templates (`fillTmpl`) | `contentType: application/json` with a JSON template whose values are filled by path, including positions inside arrays |
| Read positional responses (Gmail answers with arrays, not objects) | dotted paths, key selectors | numeric path segments (`2.0.4.1.7`) — check what `getAll` already accepts before adding anything |
| Two-step list → detail | list items carry everything needed | a per-item `detail` call (batched where the webmail allows it), whose response merges into the item |
| Page by date window over a search query | `offsets/offset/page/cursor/years/…` | a query-window pager: fill `{after}`/`{before}` into the query text |
| Attachment as a lazily resolved artifact | `api.pdf.path` fetched at send time | an artifact reference resolved **at open time** (§6), never fetched for storage |

### 3.3 Gmail (verified 2026-12-14, read-only, in a real signed-in session)

**Search.**
- Request: `POST /sync/u/0/i/bv?hl&c&rt=r&pt`. The body is a positional JSON array, with the query
  text at `[0][3]` and the page size at `[0][1]`.
- Response: plain JSON, with threads at `[2]`. Per message:
  - `[1]` sender
  - `[6]` timestamp
  - `[9]` snippet
  - `[10]` labels

**Detail.**
- Request: `POST /sync/u/0/i/fd` with `[[[threadId, null, [messageIds]]], 2]`.
- Response: the HTML body and the attachment nodes (URL, MIME type, size).
- The **`Message-ID` is in the detail (message `[1][7]`), not in the search list.**

**Auth.**
- Replay works with the captured headers: `X-Gmail-BTAI`, `X-Framework-Xsrf-Token`,
  `X-Gmail-Storage-Request` and `X-Google-BTD`.
- Cookies alone get a 400.

**Search by `Message-ID`.**
- `rfc822msgid:<id>` as the query text returns exactly that thread.

**Attachment.**
- `https://mail.google.com/mail/?authuser=<account email>&ui=2&view=att&th=<thread>&attid=<n>`
  returns the PDF.
- It has no session key and no expiring token. `authuser` pins the account, where the `/u/0/` form
  depends on sign-in order.

**Pagination.**
- No cursor has been identified yet. Paging is by date window in the query (`after:`/`before:`).

**Caveat.** These are private, positional formats. When Google changes them, the definition breaks
and needs updating. This is the main fragility of the whole feature, and why the definition is
data that is cheap to fix.

### 3.4 Outlook.com (verified 2026-12-14) and the other webmails

**Outlook.com** (`outlook.live.com`) was verified read-only in a real signed-in session. It is now
`adapters/collections/outlook.js`.

How each operation works:

- **Every call.** `POST /owa/N/service.svc?action=<A>` with the header `action: <A>` and an Exchange JSON body.
  Only the captured `authorization: MSAuth1.0 …` header is needed; without it the answer is 401.
- **Which account.** `GetOwaUserConfiguration` → `SessionSettings.UserEmailAddress`. The tab title does not show
  the address.
- **Search.** `FindItem` on the inbox with a Restriction: a date window, `HasAttachments`, `Subject` contains
  invoice words. The LIST already carries `InternetMessageId`, From, Subject and date.
- **Detail.** `GetItem` (batched) → HTML body plus attachments with their ids.
- **Attachment.** `GetAttachment` → base64 content.
- **Find a message by Message-ID.** `FindItem` with `IsEqualTo InternetMessageId` returns exactly that message.
- **Link.** `/mail/N/deeplink/read/<ItemId>`. The ItemId is internal, so the link is resolved at click time and
  never stored. For the same reason Cuéntamo gets no `sourceUrl` for an Outlook invoice; it opens through
  `show-document`.

Limits:

- The free-text `QueryString` of `FindItem` returns nothing here. Outlook's own search box uses a separate service
  called from a worker, which is why the prefilter is a Restriction.
- Only the inbox is searched.
- `outlook.office.com` (work and school accounts) is another host, not covered yet.

**Yahoo Mail** (`mail.yahoo.com`) was verified read-only on 2026-12-14. The mailbox was new, so four invoices
were forwarded into it for the test; opening one in the web interface marked it as read. It is now
`adapters/collections/yahoo.js`.

How each operation works:

- **Session.** Cookies plus a `wssid` query parameter; the mailbox id sits in every API path. Both are captured
  from the webmail's own requests as context values.
- **Search.** `GET /ws/v3/mailboxes/@.id==<mailbox>/messages/@.select==q?q=…`. The query language accepts:
  - `date:[<epoch s> TO <epoch s>]`
  - `from:<address>`
  - `count:N offset:N` (paging lives inside the query)

  The LIST carries subject, From (address and name), date in epoch seconds and `messageIdRfc822`, plus each
  attachment's type and its own download link.
- **Find a message again.** There is no search by Message-ID: every syntax tried was refused. A message is found
  again by sender and a few days around its date, then confirmed by its Message-ID.
- **Body.** `…/messages/@.id==<id>/content/simplebody/full`, one request per message, and only for likely invoices:
  a PDF attached, or an invoice word in the subject. The search cannot pre-filter by attachment type.
- **Attachment.** Its `downloadUrl` is on `apis.mail.yahoo.com`, which refuses the page's origin, so the extension
  fetches it itself with a host permission on the same registrable domain.

**Not verified yet:** that this extension-side download carries the session cookies. Check it in the extension
itself.

**iCloud Mail** (`icloud.com`) was verified read-only on 2026-12-14 and is now `adapters/collections/icloud.js`.

Access first. A new Apple Account created on the web is "iCloud on the web only", which excludes Mail. Signing in
once on a real Mac (a rented Scaleway Mac mini) enabled it. Spoofing a device or a browser was ruled out.

For the test, four invoices were forwarded into the mailbox, and one message was opened in the web UI, which
marked it as read.

How each operation works:

- **Start-up call.** `setup.icloud.com/setup/ws/1/validate` gives `dsid`, the iCloud address and the account's own
  mail server (`pNN-mccgateway.icloud.com`, which differs per account). Every other call goes to that server with
  `?dsid=` and the session cookies; nothing else is needed.
- **Folders.** `mailws2/v1/geqs/query {domain:"mailbox"}` maps folder numbers to names.
- **Search.** `mailws2/v1/message/list` with a predicate. It filters on the date in milliseconds, or on
  `messageId`, which is an exact match: search by Message-ID works. It returns From, Subject, the folder and the
  MIME parts. `hasAttachment` cannot be used as a predicate.
- **Body.** `mailws2/v1/message/get` with `dontMarkAsRead: true`, the HTML part and the folder NAME. It returns
  the HTML and the message guid.
- **Attachment.** `message/get` mangles binary parts into JSON text, so the PDF is taken from the original message
  instead: `mailws2/v1/message/download?guid=` returns the `.eml`, read by `lib/mime.js`.

Nothing in iCloud's traffic is a session value to capture, so indexing starts when a connected webmail's tab
finishes loading, which works for every webmail.

**outlook.office.com: still to verify** once David signs in to it in the browser.

## 4. The index record

One record per **(message, invoice)**. When a message carries one invoice PDF, which is the usual
case, that is one record per message.

```jsonc
{
  "schema": "invoice",                  // or "receipt"; an existing schema, no new docType
  "id": "<message-id>#<attachment position>",
  "messageId": "<abc@example.net>",     // standard header; or a computed id (§5)
  "messageIdKind": "header",            // "header" | "computed"
  "mailbox": { "provider": "gmail", "account": "user@example.com" },
  "attachment": { "position": 1, "name": "invoice.pdf", "size": 256000, "mime": "application/pdf" },
  "date": "2026-11-05",                 // Date header, UTC
  "amount": 42.17, "currency": "EUR",   // absent when nothing could be extracted
  "merchantName": "Example Energy",     // the real merchant, never "Gmail"
  "provider": "example-energy",         // derived source id
  "account": "Gas · Home B",            // contract label chosen by the user
  "extraction": "text",                 // "structured" | "xml" | "text" | "none"
  "gone": false                         // true once the message disappears from the mailbox
}
```

- **No file is ever stored.** Any PDF that is read to extract data is read in memory and discarded.
- **Consumer contract unchanged.**
  - The record maps through `canonicalize` like any other.
  - `account` carries the contract.
  - Cuéntamo labels the chip from `merchantName`.
  - Cuéntamo's fallback `sourceUrl` is the webmail link to the message. For Gmail that is the
    `rfc822msgid:` search link.
  - Nothing new for Cuéntamo, which was told so on 2026-12-14.
- **Deleted mail.** When a message is gone, the record stays and is marked `gone`, so its amount and
  date still count in queries. The rule is never to clobber (see the store's adopt-never-clobber rule).
- **Queries the index must answer without opening the mailbox.** For example: "how many invoices
  from provider X in the last year, and their amounts", or "what did contract Y cost".

### 4.1 Between the user's computers (2026-12-29)

With the archive in a shared destination, the mail setup travels with it: the connected mailboxes with their address,
the ignored senders and the derived sources (`lib/mailsync.js`, inside the config snapshot), and each mailbox's index
together with the date of its last search (`lib/mailindex.js`, one file per account under `_mail/`). The date never
travels without the index: it says how far back a search may skip. Only entries with an attachment, of a derived source
or filed by hand are shared (a real index was 14,498 entries, 2,061 with a file); each device keeps its own whole. Merges only add; a shared index that cannot be read
is never written over. The session and the browser permission stay on each device, so a mailbox arrives waiting to be
activated. Removing a mailbox removes it from that device only.

## 5. Message identity

**Primary.** The `Message-ID` header, normalized: angle brackets kept, surrounding whitespace trimmed.

- The same invoice delivered to two mailboxes shares one Message-ID, so the index counts it once.
- A Message-ID identifies the message, **not** the attachment, so the record id adds the attachment's
  position. The name and size are kept as a check.

**Computed fallback** (rare: nearly every server adds a Message-ID on submission). A hash over:

- the sender address, lower-cased;
- the `Date` header in UTC to the second;
- the normalized subject (case and accents folded, whitespace collapsed);
- the recipient;
- the sorted list of attachment names and sizes, which separates two near-identical invoices sent the
  same day.

The record is flagged `messageIdKind: "computed"` so it is never mistaken for a real header.

**Cost.** In Gmail the Message-ID only comes with the detail call, which is one extra request per
message the first time. Extraction needs that detail anyway, and an indexed message is never asked
for again.

## 6. Opening a document (resolve at click time)

The index stays provider-neutral. On open:

1. The webmail definition resolves `messageId` to the webmail's internal ids. In Gmail that is a
   `rfc822msgid:` search.
2. It builds the attachment URL and downloads the file directly from the webmail, through the existing
   retrieve path (`lib/retrieve.js` gains a mailbox kind).

This costs one request per click, which is acceptable. It needs a live session for that mailbox in
the browser. Without one, the user is told to sign in. Nothing is cached.

## 7. Which emails are receipts: propose, then confirm

### 7.1 Candidates

The webmail's own search pre-filters (has attachment, invoice words), so the whole mailbox is never
walked. Each candidate is scored.

**Strong signals:**
- structured order or invoice data embedded in the email (schema.org markup);
- an e-invoice XML embedded in the PDF (Factur-X / ZUGFeRD, UBL, FatturaPA…), which also gives exact
  amounts.

**Weak signals:**
- a digital PDF with amount + currency + date + an invoice-number-like token;
- multilingual keywords from a small list that the community can extend;
- billing-style senders (`billing@`, `facturacion@`, `invoice@`…).

No signal decides on its own. They only rank proposals.

### 7.2 Subject templates (suggested, no AI)

For one sender, the candidate subjects are clustered into templates:

1. Tokenize the subjects.
2. Align similar ones.
3. Keep the shared tokens.
4. Replace the varying spans with typed holes (number, date, month name, free text).

Each template is shown in readable form, with its match count. For example:
`Your * invoice from Example Energy is ready` (14). Underneath it is stored as an anchored,
case-insensitive regular expression, matched after accent folding, which the user may edit.

### 7.3 The confirmed rule

**rule = sender set + accepted subject templates.**

- The sender set can hold several addresses or domains, because one provider may mail from several
  domains. The real test in §9 found three.
- Rejected templates are remembered, so they are not proposed again.
- **Drift.** A later message from a ruled sender that looks like an invoice but matches no template
  is **proposed as a new template**, never silently dropped. This uses the same mechanism as the new
  account notice.

### 7.4 Platforms and providers already covered

- **Platforms mailing for others.** A payment or billing platform (Stripe, for one) sends receipts for many
  merchants from its own domain. Each receipt carries the merchant's name and a per-merchant address
  (`receipts+acct_…@`). Some domains carry their own name plus a foreign one, or two foreign names that share no
  word; legal forms such as "Limited" do not count. Such a domain is treated as a platform. Each merchant becomes
  its own proposal, and its rule lists its **exact addresses**, never the platform's domain. A merchant's rule
  never picks up another merchant's mail. Detection is generic: there is no list of platforms.
- **Already covered by a native source.** A provider whose own domain belongs to an installed native source
  (its base domain or brand domains; `crossDomainHosts` do not count) is not proposed by default. Such
  providers are folded at the end, with a duplicate warning, and can still be created, because the mailbox can
  hold invoices the native source no longer has. A platform's merchants are never covered by the platform's
  own source.

## 8. Providers and contracts

### 8.1 Provider (derived source)

A confirmed rule becomes a derived source definition, a real source as §3.1 describes, that happens
to be generated from the user's collection rather than written by hand.

- **Identity:** the sender set. Grouping by registrable domain alone is not enough, because one
  provider may use several domains. The display name helps, and the user can merge two providers.
- **Display:** it appears in the sources list next to the website sources, marked «From email» (§13).
  It can be renamed, ignored or deleted like any source. Deleting it never touches the mail.
- **Behaviour:** it can do everything other sources do. That includes auto mode (it refreshes when
  the mailbox is indexed), routes and `query`.
  - **Routes.** A route to a sink is the one place where a file *could* be copied. By default a
    derived source delivers **records only** (`accepts:{artifacts:[]}`), which keeps principle 2.
  - Copying the PDFs too is an explicit choice per route, never the default.
- **Overlap:** where a website source already exists for the same issuer (Amazon, Pepe Energy…), the mail
  does not create a derived source. Its messages are linked to the existing documents instead, so
  nothing is duplicated.

### 8.2 Contract discovery by comparing repetitions

**Candidate tokens.** Over the messages matching the rule, Habeas collects identifier-like tokens from
two places:

- the text of the email and the PDF: alphanumeric runs with digits, of bounded length;
- `label: value` pairs, whatever the label's language.

**Classification by distribution:**

| Distribution across the provider's invoices | Meaning |
|---|---|
| constant in all invoices | customer id (identifies the provider relationship, not a contract) |
| constant within a group, different between groups | **contract key** |
| different in every invoice | invoice number (never a key) |

A line that is constant within a group, such as a supply address, works the same way. Where an address
is shared by two contracts (power and gas at one home), it can only ever be a supporting signal next
to the contract key.

**Labels.** The label that preceded the key in the source text ("Contract number", "Vertragsnummer",
"Número de contrato") is shown verbatim to help the user name the account. It is shown, not
interpreted.

**Boosters.** Standard identifiers raise confidence and give clearer labels, but the method works
without them. They live in a data registry with checksums, extendable by the community. Examples:
IBAN (international, checksum), CUPS (ES), PDR/POD (IT), MPAN (UK), MaLo (DE).

**Minimum evidence.** A single invoice from a provider cannot separate contracts. Habeas waits for
more invoices, or asks the user.

### 8.3 Accounts lifecycle

This reuses `lib/accountlineage.js` and `lib/accountsync.js`.

- **First discovery** shows what was found, for example "Example Energy: 3 contracts". The user names
  each one and includes or ignores it.
- **A new contract key** triggers a new-account notice.
- **Succession.** When the contract number changes but the supply key stays (a tariff change), the
  new contract continues the old one and the history is not split, as with a re-issued card.
- **Ambiguous invoices** (no key, or keys that contradict each other) go to a "to assign" tray under
  the provider. They count in the provider's total but in no contract until the user assigns them.
  On assignment Habeas learns which datum distinguished them.

## 9. Extraction: amount, date, currency

Sources are tried in this order:

1. **Structured data in the email** (schema.org Order / Invoice markup).
2. **E-invoice XML embedded in the PDF.**
3. **Text.**
   - The email's HTML is converted to text.
   - Then the PDF's text is read, **digital only**.
   - Numbers and dates are parsed with the conventions of the message's language.
   - Currency comes from its symbol or ISO code.
   - The total is the amount next to a total-like keyword from the extendable multilingual list.
4. **Nothing.** The record keeps the reference with `extraction: "none"`.

The message's `Date` header is the date fallback. When Cuéntamo queries by amount, its amount is an
extra cross-check.

**PDF text.**
- Many PDFs keep their text as plain literal strings, and a minimal reader handles those.
- Others use CID/hex-encoded fonts with ToUnicode maps, which need a real text extractor bundled in
  the extension (still digital text, never OCR).
- Open decision: bundle a mature extractor (e.g. pdf.js, Apache-2.0), or ship the minimal reader first
  and record `extraction: "none"` for what it cannot read.

**Verified on a real provider (2026-12-14, a Spanish energy retailer, ~90 invoices over 3.5 years):**
- Every email body carried the contract number, the supply address and the amount (all but two).
- The repetition method found exactly the 3 contracts the user has: two share an address, being power
  and gas at one home.
- The national supply-point id appeared only in the PDF.
- The PDFs were digital, with literal-string text.
- The same sender also mailed meter-reading reminders and a social-tariff notice. That is the case for
  sender + subject templates rather than sender alone.

## 10. Catalog: sharing derived sources

A derived source definition is data:

- sender set;
- subject templates;
- the contract-key label/position;
- optional booster ids.

It is published to the catalog **as a source**, with the same flow, `version`/`behaviourHash` rules
and marketplace listing, so the next user of that provider does not have to teach Habeas again.
- Installing one does not fetch anything by itself: it waits for a collection to index.
- It never carries the sharer's data. Contract keys and labels are learned locally and are not part
  of the definition, the same as account labels for a bank source.

**Regex safety.** A shared expression could be made slow on purpose (catastrophic backtracking), so
the validator:

- caps the length;
- rejects nested quantifiers and backreferences;
- requires anchors.

Generated templates already satisfy this. The validator applies the same check to user edits before
sharing. Note that `normalize.counterparty.re` has no such check today, and should gain it at the
same time.

## 11. Development phases (Gmail first)

Every phase is test-first. None of them reads real mail in tests: fixtures are synthesized.

1. **Engine extensions.** JSON-template POST bodies, numeric path segments, the per-item detail
   step, the query-window pager. These are generic, with unit tests on synthetic positional responses.
2. **Collection index core.** The collection-entry shape, Message-ID normalization and the computed
   fallback, `gone` marking, and resolve-at-click retrieval through `retrieve.js`. Also
   `via: "collection"` sources in the loader and validator: a source whose list is the index and which
   has no host. All test-first.
3. **Extraction.** HTML→text, locale-aware amount/date/currency parsing, schema.org markup, the
   minimal PDF text reader, and Factur-X/ZUGFeRD XML. Explicit `none` for unreadable PDFs. Includes
   the decision on a bundled PDF extractor.
4. **Gmail definition.** The data file over the extended engine, plus consent. Validated offline
   against a capture kept outside the repo and deleted after, then end-to-end in David's session.
   The first usable result is the mailbox indexed as a collection, feeding one hand-written derived
   source.
5. **Detection and rules.** Candidate scoring, subject-template induction, the confirmation UI,
   rejected templates and the drift notice.
6. **Providers and contracts.** Derived sources generated from confirmed rules, repetition-based key
   discovery, the picker, notices and succession via `accountlineage`, the "to assign" tray, linking
   to existing website sources, and records-only routes by default.
7. **Consumers and catalog.** Cuéntamo `query`/`show-document` over derived-source records.
   Publishing derived sources to the catalog, the registry build and regex validation.
8. **Other webmails.** Outlook/Hotmail, Yahoo, iCloud. **Pending: verify each once David signs in
   to it in the browser.** Check search, detail, attachment URL, where the Message-ID is exposed, and
   whether search by Message-ID exists (§3.4). Then write each definition.

## 12. Open questions

- **PDF extractor.** Bundle a full PDF text extractor, or start minimal (§9)?
- **History and frequency.** How far back the first scan goes, and how often to refresh. It could run
  on mailbox login, like the other sources' auto mode.
- **Gmail pagination.** Find the list cursor, or settle on date windows.
- **Other collections.** When a folder collection (Dropbox, Drive, local) should reuse the index (§3.1).
- **Final home of this document.** Moving it to `docs/email-source.md` would publish it at
  habeas.dev and needs the maintainer's approval first.

## 13. Naming (decided)

Chosen so nothing clashes with terms Habeas already uses. In particular, "archive" is taken: it is
the Archive tab (`ui/archive.*`) where the user browses documents.

**In code:**

| Concept | Name |
|---|---|
| A place Habeas indexes without copying (the mailbox now, a folder later) | **collection**: `config.collections[]` next to `datasources[]`, `sinks[]`, `routes[]`, with `kind: "mailbox"` (later `"folder"`) |
| How to talk to one webmail | a collection definition with `provider: "gmail"`, `"outlook"`… |
| The act of reading it | `indexCollection` (it indexes; it never downloads) |
| A provider generated from the index | a **derived source**: an ordinary source definition with `via: "collection"` |
| Its contracts | `groups`, unchanged; the same mechanism as a bank's accounts |

**In the UI** (Spanish shown; English follows the same choices):

- **Buzones** (*Mailboxes*). A section in Settings next to Destinations, where Gmail, and later the
  others, are connected. It becomes **Colecciones** only once a second kind (folders) exists. No
  abstract umbrella term before then.
- **«Buscar facturas en el correo»** (*Find invoices in my email*). The action that runs the
  indexing. Users do not think in terms of "indexing".
- **Derived sources carry no special name.** They look like any source, with a small **«Del correo»**
  (*From email*) badge. To the user they are sources.
- **What a source calls its groups** becomes a data field on the source (`groupNoun`):
  - «Cuentas» for a bank;
  - «Tarjetas» for a card issuer (this also fixes WiZink saying "accounts" for cards today);
  - «Contratos» for a utility.
  
  The picker, the notices and the "to assign" tray all use it.
- **Propuestas** (*Suggestions*). What detection found and is waiting for confirmation, e.g. «He
  encontrado 3 posibles fuentes en tu correo».
- **Plantillas de asunto** (*Subject templates*). Each accepted subject on the confirmation screen,
  shown readable with `*` for the variable parts.
- **Por asignar** (*To assign*). The tray of invoices whose contract is not clear.

## 14. Implementation status (2026-12-14)

**Done, test-first:**

| Phase | Where |
|---|---|
| 1. Engine | `runtime/inventory.js`: `paging: "windows"`, JSON-template bodies, `list.vars`, batched `list.detail` |
| 2. Index core | `lib/mailid.js`, `lib/collection.js`, `lib/derived.js`, `lib/saferegex.js`, derived branch in `adapters/validate.js` |
| 3. Extraction | `lib/extract.js` (structured data, CII/UBL XML in the PDF, body and digital-PDF text; never OCR) |
| 4. Gmail | `adapters/collections/gmail.js`, `lib/mailbox.js`, `lib/mailfetch.js`, background wiring, Settings → Mailboxes |
| 5. Detection | `lib/mailrules.js` (scoring, subject templates, proposals, drift) |
| 6. Contracts | `lib/contracts.js` (repetition, aggregates vs lineage, manual assignment), "To assign" tray |
| 7. Consumers + catalog | query pointers carry the mail link and `docType: invoice`; catalog validator + schema accept derived sources; shipped regexes checked |

**Verified on a real mailbox** (read-only, nothing stored; one year of mail):

- **Cost of a scan.** The prefilter `filename:pdf OR subject:(invoice words)` matched 837 threads. Indexing them
  took 49 requests. The first prefilter tried (`has:attachment` plus the words anywhere) matched about 3,900 and
  was replaced.
- **Message identity.** 1,040 of 1,041 messages carried a Message-ID.
- **Sender position.** The From address is `d[10][16]`. The first mapping used `d[3]`, which is the Reply-To and
  was missing in about 3 of 4 messages. The display name comes from the search list. Both are fixed and covered
  by tests.
- **One energy retailer.** All 25 invoices of the year were candidates, matching one subject template. All 25
  carried an amount in the body. Discovery found exactly the 3 contracts the user has (13, 6 and 6 invoices),
  labelled «Número de contrato», with none left to assign.
- **Own mail.** The account's own sent mail appeared as a proposal. It is now excluded in the search
  (`-from:me`) and in the indexer.

**Open:**

- **Phase 8.** Outlook.com, Yahoo and iCloud are done (§3.4). outlook.office.com (work and school accounts) is to
  be verified once David signs in to one. Yahoo's attachment download from the extension is to be confirmed in the
  extension itself.
- **Not yet tried end to end in the extension itself.** It needs the unpacked extension reloaded and Gmail
  connected in Settings → Mailboxes.
- **Live catalog.** The live catalog repo (`habeas-dev/sources`) still has the old validator and schema. Sync
  them there before the first derived source is shared.
- **Copying PDFs on a route.** A route from a derived source delivers records only. Copying the PDFs on
  explicit request (§8.1) is not built.
- **CID/hex-font PDFs.** These are read as "no text" (§9 open decision).
- **WiZink.** The source could declare `groupNoun: "card"` in the catalog.
