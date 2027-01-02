# Changelog

All notable changes to the **Habeas** extension. The format is based on
[Keep a Changelog](https://keepachangelog.com/). Versioning is a 3-part **milestone**
(`0.2.0`) plus an optional 4th **dev suffix** (`0.2.0.1`, bumped on every change, never tagged);
only milestones are tagged and shipped to the stores. Dates are `YYYY-MM-DD`.

Update this file in the **same commit** as every version bump (see `CLAUDE.md` → Maintainer playbook).
Older detail (0.1.x public beta) lives in [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

## [Unreleased]

## [0.11.7] — 2027-01-02

### Added
- **"Download the missing documents", in the archive.** For any source that gives documents: it finds the entries whose
  data is saved but whose PDF or Excel is not, and asks the site only for those, by year. What the site does not have is
  not asked for again for three months, and if the site stops serving the requests, Habeas stops and tells you how many
  are left.

### Changed
- **A site that is busy for a moment no longer spoils the download.** When it answers that it cannot serve the request
  (errors 503 and 429, frequent on Amazon), Habeas waits and asks again, up to four times, for every source. What
  still does not arrive is asked for in the next run.
- **A short pause between requests, for every source.** So that long downloads are less likely to be cut off by the
  site. Sources with many requests may take a little longer.

### Fixed
- **Amazon invoices download again outside amazon.com.** Since July the orders of amazon.es and the other countries
  arrived without their invoice. To get the ones you are missing, open Amazon in the archive and press
  "Download the missing documents".
- **You are told when a document could not be downloaded.** Until now a collection ended as if everything had arrived,
  even when the files had failed. The notice says how many are missing and how to ask for them again.
- **The `pdf` mark of each entry is true only when its document was saved.** It was also set when only its data was.

## [0.11.6] — 2026-12-31

### Fixed
- **Your mailboxes reach your other computers.** With your archive in a shared destination, a second computer started
  Mailboxes from scratch and offered again every provider you had already set up. Now it receives the mailboxes you
  connected with their address (Gmail, Outlook.com, Yahoo Mail and iCloud Mail), the senders you ignored, the sources
  you created, and what was already found with the date of the last search, so it carries on from there. You only have
  to activate each mailbox once per browser, to give it permission. All your computers need this version.
- For that, part of the index of each mailbox (sender, subject, date, attachment name, amounts and numbers) is now also
  kept in your archive, only if you host it in a destination of yours: the messages with a file, those of the sources you
  created and those you filed yourself. The rest stays on each computer, so another one may not suggest a provider that
  sends its invoices without a file. The text of your messages is still never stored.
- Creating again a source from your mail that already existed on another computer no longer replaces the names you gave
  to its contracts.
- **What you turn off or remove stays that way.** With your archive in a shared destination, an automatic delivery you
  turned off, or a source or destination you removed, came back by itself a few seconds later. Now it stays out of that
  computer. Your other computers keep theirs until you remove it there too. If something came back, remove it again.

### Changed
- Searching a mailbox takes less time when you have several sources made from your mail and your archive is in the cloud.

## [0.11.5] — 2026-12-28

### Added
- **An app can receive the basic facts of the purchase you link to a charge**, if you allow it: description, merchant,
  amount, currency, date, number and type. Habeas shows them before you link, with accounts, cards and email addresses
  covered. Neither the document nor the articles are sent. A permission you gave before does not include it: Habeas asks
  once, and if you say no everything works as until now.

## [0.11.4] — 2026-12-28

### Added
- **Orders show what you bought.** The Archive names each Amazon order by its articles ("USB cable and 2 more"), and you
  can find an order by any of them, there and when an app asks what a charge was. New orders bring them on their own.
  For the ones you already have, "Refresh" or "Recover data from destination" reads them from the files saved in your
  destinations, without asking Amazon again. Websites that receive your records are not sent the article names.

### Changed
- **"Recover data from destination" is much faster** when the archive is in the cloud: it only rewrites what changes.

### Fixed
- **Listing a source again no longer loses details.** A full re-scan could replace an order's exact date and total with
  the year alone, which is all Amazon's list gives.

## [0.11.3] — 2026-12-28

### Fixed
- **Entries of one source no longer end up in another.** If you changed source in the Archive while the previous one was
  still loading, its entries could show up in the new one, and sending them from there filed them under the wrong
  source. Habeas now drops what arrives late, and refuses to send or file a document that belongs to another source.
- **Amounts written with a long minus sign or in parentheses are negative.** `−12.50` and `(12.50)` were read as money
  coming in. Entries already in your archive are not changed until their source lists them again.

## [0.11.2] — 2026-12-28

### Added
- **The search window says what it is looking for and where, and lets you change it.** When an app you connected asks
  what a charge was, the amount, dates, text and source are shown at the top. Edit or clear any of them and search
  again without going back. What you change stays in Habeas. You can choose one or several
  sources, from a list with a finder; with none chosen, all are searched.
- **Purchases in another currency are found.** If the app sends exchange rates, a 49.90 $ purchase matches the 46 €
  your bank charged, with a wider margin (10 %, which you can change) and the closest first, and both amounts are shown. When there is no rate, the entry
  is listed at the end and says so. The same number in another currency no longer counts as the same amount, and you can
  narrow the search to one currency.
- **Bank movements the app already imports are left out of the search**, since they are the charge you are asking about.
  You can still tick them. Statements, shops, invoices and PayPal are searched as always.
- The localhost testbench (development builds only) can time an archive search.

### Fixed
- **Finding what a charge was no longer shows a blank window.** With an archive in the cloud, Habeas read all of it,
  one source after another, before showing anything, and Cancel did nothing meanwhile. It now reads only the months
  it needs, several sources at once, shows results as they arrive with its progress, and Cancel always works.
- A source that fails or takes too long no longer hides the rest: the window names it instead of saying that nothing
  was found.
- **Opening a linked entry is immediate again.** Since 0.11.1 a large archive in the cloud could take so long to answer
  that the shop's page opened as well. The tab now opens at once and shows that it is loading.
- **Habeas waits when Dropbox asks it to slow down** while reading an archive kept there, and tries again, instead of
  taking those files for unreadable.
- Entries are noted as linked only once the app has really received them.
- **An app you had never connected can ask what a charge was.** Its first request was always refused unless you had
  already added it as a destination; now Habeas asks you, as it should.
- A shop and its invoices by email are no longer listed under the same name when both are enabled.

## [0.11.1] — 2026-12-28

### Added
- The localhost testbench (development builds only) can show what a source is doing and run it on the spot.
- **Entries without a document can now be opened.** When an app you connected (such as Cuéntamo) asks to see an entry
  that has no file, or whose file cannot be read back, Habeas shows what it has stored: merchant, date, amount,
  description, items and a link to the shop. It tells «this entry has no document» from «the document could not be
  retrieved». Before, you got an error.
- **Finding what a charge was is easier.** The list to choose from now shows each entry's description, marks those
  with no document, and puts bank and card movements last, since they are usually the charge itself.

### Fixed
- **A service that stops answering no longer holds up a whole sync.** When a site listed your entries but never
  answered for their details (seen with PayPal), Habeas waited a minute and a half for each one, for hours, and
  saved nothing meanwhile. Now it stops asking after two in a row, puts the entries in your archive straight away,
  tells you, and asks for the missing files again on the next sync instead of treating them as delivered.

## [0.11.0] — 2026-12-23

### Added
- **A testbench for development builds.** If you load Habeas unpacked and turn on the switch in Settings →
  Advanced, a test page served on your own machine (`npm run testbench`) can run checks against your real
  session, such as opening a PDF from your email after the session has expired. It can also name a webmail directly
  when no mailbox is configured for it. It reports why a document could not be downloaded. Store installs never offer it.
- **Sources can page a search by date ranges and ask for each item's details in a second step.** Sources can also
  describe services whose answers are lists of values rather than named fields.
- **Reading amounts from invoices without guessing.** Habeas reads the amount, currency and invoice number from
  the data some emails carry, from the electronic invoice inside a PDF (Factur-X, ZUGFeRD, UBL), or from the text
  of the email and of digital PDFs, in any language. Scanned PDFs are never read: they keep their place in the
  index with no figures.
- **Invoices from your email, as sources of their own.** In Settings → Mailboxes you can connect Gmail and press
  «Find invoices in my email». Habeas reads your mail in your own open Gmail tab and keeps only an index: which
  message, which attachment, issuer, date and amount. The files stay in your email and open straight from it.
  Habeas suggests the providers it finds, with their subject templates ticked when they look like invoices; once
  you confirm one, it becomes a source with each contract as an account (two homes with gas and one with power
  stay apart). Invoices whose contract is unclear wait in «To assign». If a provider changes the wording of its
  subjects, the new ones are offered to you instead of being dropped. Cuéntamo's «What is this?» finds these
  invoices like any other document.
- **While it searches your email, Habeas says what it is doing**: renewing the session, how many messages it has
  found and how far back it has gone, and which invoice it is reading. If the mailbox session has expired, it
  renews it by itself in a background tab. Providers you already download directly are set aside, so they are not
  duplicated, and shops that bill through a platform such as Stripe are suggested one by one.
- **Your email stays yours.** Mailboxes are off until you connect one. The text of your messages is never stored,
  the index stays on your device, and Habeas never sends, deletes or changes any message.
- **Outlook.com, Yahoo Mail and iCloud Mail too.** Settings → Mailboxes can also connect Outlook (outlook.live.com),
  Yahoo Mail and iCloud Mail, with the same index, suggestions and contracts as Gmail. Their invoices open from
  your own mailbox tab, and a connected mailbox is searched again whenever you open it.
- A source can be shared through the community catalog when it comes from your email; what is shared is only
  its senders and subject templates, never your contracts or their names.
- The account selector says «Contracts» or «Cards» when that is what a source has.

- **A card re-issued with a new number is followed, not lost.** When a bank or card issuer replaces a card you
  had selected, Habeas recognises the new one as its successor: it starts downloading it straight away, keeps
  showing the old card's history, and tells you what it did. Movements the issuer carries over to the new card
  are recognised as the ones you already had, so they are not stored or sent twice; any already stored twice
  are cleaned up on the next refresh.
- **New accounts are announced instead of silently skipped.** If a source lists an account that is not in your
  selection, you get a notification and a notice in the Archive with two answers: include it, or leave it out.
- The account selector now lists the cards the site no longer shows, so you know their history is still there.

### Fixed
- **Schedules no longer disappear.** Saving a copy of your setup to the archive rebuilt this browser's settings
  from that copy, which only holds sources, destinations and routes, so everything else was lost. If one of your
  schedules is missing, create it again.
- **Changes made while your setup is being copied to the archive are no longer undone.** Copying it to a cloud
  archive takes a few seconds, and settings saved meanwhile were overwritten with the older copy.
- Stripe's fee invoices are now filed by account in the Archive.
- Choosing accounts again after a card was replaced no longer hides the old card's documents.
- **Send one document from its detail panel.** Opening a document now lists every destination that accepts
  it, says for each whether it already has the document or not yet, and offers "Send" or "Send again". The
  panel refreshes with the new state once the send finishes.

### Changed
- Regular expressions that sources carry as data are now checked when a source is installed, so a shared source
  cannot freeze the extension with a pattern that takes forever to evaluate.
- **The Archive's selection checkboxes are always visible**, on every document and every group heading.
  Ticking one starts a selection, so you can send those documents to a destination or act on several at
  once. Before, the checkboxes only appeared after a long-press or the "Select" button, which was easy to
  miss. Clicking anywhere else on a document still opens its details.

## [0.10.14] — 2026-12-02

### Added
- **Sources can describe an encrypted API, and Habeas speaks it like the site does.** Some web apps encrypt
  their API calls (compact JWE). A source can now declare `api.jose`:
  - which keys it uses, read from the page's storage or from a header the app sends;
  - how the keys combine;
  - what each request carries.

  Habeas's requests then look exactly like the page's own. The scheme lives in the source, not in Habeas; Habeas
  provides only the standard building blocks.
- **A source can read its access token from `sessionStorage`** (`auth.tokenFromStorage.storage: "session"`).
- **Paged filter views.** A list split into fixed views (`paramSets`) can now page each view with a cursor.

- **The same record is never stored or delivered twice because a site changed how it identifies it.** If a site
  starts naming the same movement, statement or receipt with new identifiers, Habeas now recognises it: the
  account, date, amount, currency and description are the same as something it already holds. The record keeps
  the identity it already has, so the archive does not duplicate it and destinations do not receive it again.
  Two identical charges on the same day stay two. A source can declare which fields identify its records, or
  turn this off.

### Changed
- **Habeas no longer contains any site's own protocol. Every source describes its own.** Over time the engine
  had picked up mechanisms written for a single service. Each one is now a generic building block, configured by
  the source:
  - **WebSocket listing.** Trade Republic's frame format is described in its source (`api.ws.protocol`).
  - **Calling the page's own SDK.** The engine used to carry Alibaba's request format for AliExpress. It now has a
    generic page-SDK call, described in the source (`api.pageCall`).
  - **The CSRF prelude and period-by-period listing.** They no longer assume the old WiZink site. The source
    declares when a token is renewed (`csrf.renewOn`), which field holds each period, and when to stop walking
    back (`stopAfterMisses`).
  - **A document the site no longer keeps.** Carrefour's 406 for old tickets is now declared in its source
    (`pdf.unavailableOn`).
  - **No borrowed defaults.** Amazon's year parameter, Revolut's and Trade Republic's "ready" values and a 90-day
    window are no longer engine defaults. A source states them.
  - **Country sites.** A country's site follows the shape of the source's own host, instead of an assumed `www.`.

  Updated Trade Republic, AliExpress and Carrefour sources are in the catalog and work with this version and with
  the previous one. If you run an older installed copy of the Trade Republic or AliExpress source on this version,
  it asks you to update it.

### Fixed
- **WiZink works again, on its new website.** WiZink replaced its customer area and the old pages no longer exist,
  so nothing was being synced. Card movements and statements (PDF and Excel) are read from the new site again.
- **A saved account selection survives a site renaming its accounts.** When none of the saved account identifiers
  exists any more, the saved account names decide which accounts to list. Before, it listed nothing.
- **Trade Republic buy and sell orders and IPO allocations reach your finance app.** Only savings plans were
  delivered as trades: a one-off order or an IPO allocation arrived without saying whether it was a buy or a sell,
  so an app such as Cuéntamo could not book it and turned it down. They now arrive as buys or sells with their
  shares, price and fee. An IPO subscription request is no longer delivered on its own: it only reserves cash, and
  what you are actually charged comes with the allocation. Behind it, a WebSocket source can now filter its items,
  as an HTTP one already could. Orders in Trade Republic's older layout are left as they were, so that what an app
  already imported from Trade Republic's own export is not booked twice.

## [0.10.13] — 2026-11-26

### Fixed
- **Stripe fee invoices from every account in your profile.** The source only looked at the account open in the
  dashboard, so with several accounts it could find nothing while the invoices sat in another one. It now lists
  every account in your Stripe profile (choose which in the account list) and downloads each invoice with its
  own account. Behind it, two runtime additions: a source can read its accounts from several lists in one
  response, and a per-account header now takes precedence over the captured one of the same name.
- **Stripe invoices open in the viewer, and re-download from the right account.** An invoice delivered to a
  destination (Dropbox, WebDAV, S3, a folder…) could not be opened from the Archive: the viewer looked for it
  without its account folder. «Re-download from the site» had the same gap and would ask Stripe with whichever
  account was open. Both now use the account the invoice belongs to.

## [0.10.12] — 2026-11-25

### Added
- **Movements with their exact time, and withdrawal fees on their own line.** A source can now say which time
  zone a service shows its times in, so each movement carries its full timestamp with the right offset (summer
  time included). And a withdrawal whose amount silently includes a fee is delivered as the transfer that
  actually reaches your bank plus the fee as a separate movement, so both match your bank to the cent. Payoneer
  is the first source to use both.
- **Payoneer movements (experimental source).** Payoneer offers no API for your own account and only exports one
  balance and one month at a time. The new source downloads the movements of every currency balance at once, each
  balance as its own account, with the payer or bank of each movement and the balance after it.
- **Self-billing invoices (`invoice@2`, issued).** Some platforms that pay you (Freemius, Paddle) issue an invoice
  in your name for each payout. A source can now deliver those as invoices you issued, with the platform as the
  customer and the billed period, so a bookkeeping app files them on the right side.
- **Stripe fee invoices (experimental source).** Stripe bills its fees with a monthly invoice that only exists
  as a PDF in its dashboard. The new source downloads them all, with their number, issue date, billed period and
  the account they belong to. Marked experimental until it has been run end to end against a real account.
- **A fake Stripe dashboard for end-to-end tests** (`extension/test/e2e/mock-stripe.mjs`), and the option
  `launchHabeasWithFakeBank({ stripe: true })` in the harness, so an app that consumes Habeas can test its
  received-invoice import. Test only: never shipped nor published.
- **Received invoices with their tax details (`invoice@2`).** For documents from services that offer no API,
  such as Stripe's monthly fee invoices: who issued them (name, tax id, country), the billed period, your tax id
  as it appears on the invoice, whether it is a reverse-charge invoice or has been corrected, and the account it
  belongs to. Amounts and taxes are included when the service provides them, and left out rather than guessed when
  it does not. Existing invoice sources are unchanged.
  Destinations that ask for the uniform record format receive these invoices whole, instead of flattened into a
  movement that would lose the issuer, the period and the tax details.
- **Sources can read the account you have open.** A source can now take its account from an endpoint that returns
  a single account (as Stripe's dashboard does), not only from a list of accounts.
- **Hermaily as an email provider**, now the default choice when adding an email destination. Documents go
  from your browser to your Hermaily account with your own API key, like the other providers; Resend, Postmark,
  Brevo, SMTP2GO, Mailgun and Amazon SES stay available, and existing email destinations keep theirs.
- **A fake bank for end-to-end tests of apps that consume Habeas.** `extension/test/e2e/mock-bank.mjs` serves a
  logged-in bank and broker on loopback (three accounts with paginated movements, value dates and running
  balances; a monthly PDF statement per account; a portfolio with buys, a sell, a dividend with tax withheld, interest, a fee and cash in/out) plus
  its source, and `harness.mjs` launches Chromium with the real extension, the source installed and its session
  captured. An app's suite then drives the bridge for real. Test only: never shipped nor published.
- **The end-to-end suites run in CI** on every push and pull request, one step per suite. They had only ever
  been run by hand, and had been failing since July (0.1.48) without anyone noticing.
- **The harness runs inside an app's own Playwright suite.** `launchHabeasWithFakeBank()` takes `browserType` (the
  app's `chromium`, so its `expect` recognises the pages) and `contextOptions` (`baseURL`, locale…, so the app's
  relative-URL helpers keep working). Cuéntamo's end-to-end test of its Habeas page is built on it.

### Fixed
- **Sources whose session key is not a JWT on the site's own domain were never captured by the page.** The
  declared key pattern was only applied to other domains, and with several sources active on one site only the
  last one's pattern counted. The page also now keeps the extra headers a source says it needs with the key.
- **Two local services on different ports could hand each other their sessions** (only seen in tests, where
  everything runs on localhost).
- **Listing from Settings → Advanced tools failed for every source** with "Cannot read properties of undefined"
  since 0.9.2: it read a page of documents from a progress update that carries none.
- **Sending from Advanced tools ended in "Destination error: files is not defined"** (since 0.8.0), after the files had
  already been delivered, so the real dates and amounts, the copy in the store and the activity log were
  skipped.
- **The recorder opened in its own tab was a blank page** — from the popup's "Habeas doesn't know this site yet" and the marketplace's "Complete": its
  start-up script was inline, which the extension's security policy blocks (since 0.9.2).
- **Recording an order page could keep the page instead of its PDF.** When the order page itself was opened
  and it fetched the order's PDF, the draft took the page (an empty shell on most shops) as the document. A
  captured PDF now wins, and it keeps the page it was requested from as its Referer.
- **A recording could miss some of the lists a page loads at once**, and a captured login could lose part of
  what it captured: requests that arrive together each updated the same in-memory record and the last one
  won. Updates are now queued per site, so a page loading three lists records all three, and every endpoint's
  headers and captured values (such as an account id) are kept.
- **A document captured during recording could lose its Referer** when the network observer reported it after
  the page did; both reports are now merged.
- **A source whose API lives on loopback http could never run.** The validator accepts `http://localhost` for
  local and test sources, but the host permission asked for was always `https://…`, so every run stopped at
  "no permission".

## [0.10.11] — 2026-09-30

### Added
- **Fixed-term deposits reach finance apps as deposits, not as income.** A source can now declare that a record
  is a term deposit (`kind: "term_deposit"` on an investment@2 cash record) and send its terms: the amount put
  in, the interest rate and whether it is nominal or effective, the term in months and the maturity date. Raisin
  is the first source to do it; before, a finance app received each deposit as a plain cash movement and could
  book it as income.
- **A source field can be a fixed value** (`{ "const": … }`) instead of a path into the service's response, for
  what a source knows about every record it lists rather than reads from it.

## [0.10.10] — 2026-09-29

### Fixed
- **WiZink syncs much faster, and no longer asks the bank for what you already have.** Measured on the live
  site, every WiZink request takes about a second, and a sync was making several times more of them than it
  needed: it reloaded the whole global-position page before every single request to get a fresh security
  token (the token can in fact be reused, and is now renewed only if WiZink rejects it), and it re-read every
  closed monthly statement on every sync. A statement never changes once it closes, so a sync now stops at
  the first one that brings nothing new.
- **WiZink statements and movements now share one security token and one card list per sync**, instead of
  each output fetching both again (about 3 seconds saved per sync). If WiZink no longer accepts the kept token
  — you logged in again in between — a fresh one is fetched and the sync carries on.
- **Automatic sync no longer runs the same source twice at once.** Logging in fires two triggers almost
  together, and both could start the same run in parallel, doubling every request to the bank. Two
  destinations fed by the same source now also take turns instead of querying it side by side.
- **Syncing only lists what the destination doesn't have yet**, for every source: the listing stops at the
  first page with nothing new for that destination, instead of walking the whole history and discarding it
  afterwards. A forced re-download still lists everything.
- **A document already saved in another destination is copied from there instead of being downloaded from
  the site again.** A statement or invoice already in your Dropbox (or WebDAV, S3, Drive) is read back from
  it when a second destination needs it; only a forced re-download goes back to the source.

## [0.10.9] — 2026-09-17

### Fixed
- **The canonical-store inspector's table no longer breaks when an internalId is very long.** A raw
  transactionLocalUUID (hundreds of characters) used to stretch the internalId column off-screen and make the
  table unusable; the id is now shown in a fixed-width cell, truncated with an ellipsis and the full value on
  hover.
- **The store inspector now says why a record was retired, in plain words.** A tombstoned row showed raw
  jargon (“gone · superseded”); it now reads e.g. “retirado · duplicado sustituido” with a hover explanation,
  so the two retirement kinds are distinguishable.
- **You can read an entry's full data in the store inspector.** Click an internalId to expand the complete
  stored record — its raw `extra` fields, tombstone info and id — the only place a retired record's full data
  can be seen (the Archive hides retired records).

### Added
- **A card source can drop a charge that is only *authorised*, not yet posted, and keep it once it confirms.**
  A list `keep` rule gains `when` (apply the rule only to matching items — e.g. card movements, which carry a
  status — leaving account movements untouched) and `match`/`excludeMatch` (a regex on the field). ING marks a
  posted movement's operationId as `seq|batch` and a still-authorised one as a plain number; keeping only
  operationIds with a `|` drops the authorisation — which ING re-lists under a fresh id and date every sync and
  so piled up as duplicates — and keeps the single posted movement.
- **One-time archive tidy-up removes charges a source no longer collects.** On update, Habeas re-applies each
  source's current collection rule to what is already stored and retires records it would now leave out — so
  the ING card authorisations that piled up before the rule existed are cleared (tombstoned, and removed from
  the cloud destination's index too), not just prevented going forward. Anything still in scope is untouched.

## [0.10.8] — 2026-09-16

### Added
- **A card source can collect the current, not-yet-billed period while skipping charges still pending
  confirmation.** A period's `current` fetch gains an `after` marker: the response is trimmed to start at that
  marker before parsing, so a section listed above it — a card's provisional pre-authorisations — is never
  read. This is what lets WiZink pick up this month's settled movements again without re-collecting volatile
  pending charges.

### Fixed
- **A large archive kept on a cloud-hosted store (e.g. Dropbox) no longer gets re-read many times over when
  several screens open at once.** When the popup, the Archive and a viewer render the same source
  simultaneously, they now share a single fetch instead of each re-downloading it — a first step against
  syncs that ended in “a source timed out after 90 s” because reading the store, not the bank, was eating the
  time.
- **Opening the Archive no longer re-downloads every source from a cloud-hosted store.** The source list now
  fills its document counts from the local cache and only re-reads a source that actually changed (any sync
  drops that source’s cache), instead of fetching every source’s whole history on each open — the main cause
  of the store, not the bank, exhausting a sync’s time budget. Opening a source and “Sync all” still read
  fresh.

## [0.10.7] — 2026-09-07

### Added
- **A website can ask to *search* your documents and receive only a pointer to the ones you pick.** The new
  `query` hook is the read counterpart to the existing collection hooks: a consumer (Cuéntamo's
  "justificantes" feature is the first) asks Habeas to find documents matching a movement — by date, amount
  (±a tolerance, so a signed charge matches a receipt's positive total) or free text — and Habeas shows the
  candidates **in its own window**, never on the asking site. Only the documents you tick are handed over,
  and only as a pointer: the merchant, the date, an id to re-open it — never the amount, the line items, or
  the contents. The document stays in Habeas. It is grant-gated and origin-bound like every other hook: a
  site can only ever route your data back to itself, and you can revoke it under Settings → Site
  integrations. Works for any document in your archive, not just receipts.

## [0.10.6] — 2026-09-02

### Added
- **A source can now insist on its own data page being open before anything is requested.** Trade Republic
  keeps your transactions behind your portfolio board, whose address carries a per-session id, so an attempt
  made from the login screen — or from any other page on the site — could never have worked, and asking
  anyway pokes at a session you have only just opened. Habeas now waits: nothing is requested until that page
  is actually open, and the activity log says so plainly instead of recording a failure. This is opt-in per
  source, so the sources that already list happily from any of their pages are unaffected.

### Fixed
- **Receipts and invoices no longer arrive at a destination labelled as money coming in.** When a destination
  asks for the uniform record shape, each entry says whether it is money in or money out. A till receipt or
  an invoice states its total the way it is printed on paper, without a sign, and Habeas was reading that as
  money received — so an app importing your shopping could have filed it as income. Habeas now reports this
  only when the service itself states it, and leaves it unanswered otherwise, for the receiving app to decide.
  Bank and card entries are unaffected: those always carry it.
- **An account code that merely looked like an IBAN is no longer reported as one.** When a destination asks
  for the uniform record shape, an entry can name the account it belongs to. Habeas accepted anything that
  started with two letters and two digits — a shape plenty of internal bank codes share — so a receiving app
  matching your accounts by IBAN could have been handed something that was not one, and quietly paired the
  entry with the wrong account. The number is now properly checked, and when it does not check out Habeas
  says nothing rather than something wrong. Accounts from countries that do not use IBANs at all are
  unaffected, and still identified by their last four digits.

## [0.10.5] — 2026-09-01

### Fixed
- **Firefox: Trade Republic could not list at all.** It reads your transactions over a WebSocket opened
  inside Trade Republic's own tab, so the connection carries your session. Firefox refuses to open it: the
  site's own security policy applies to a script an extension injects — which is right of Firefox, and is
  something Chrome does not do — so the connection was blocked before it began, and the same source worked
  in one browser and not the other. When, and only when, the page refuses the connection outright, Habeas
  now runs the same exchange from the extension itself, where the page's policy does not apply. Any other
  failure is still reported as a failure rather than quietly retried somewhere else. This applies on Firefox
  only: Chrome, which has no such problem, keeps exactly the path it already had.

## [0.10.4] — 2026-08-31

### Fixed
- **Tidying up the archive now says what it is doing, and cannot run for ever.** Clearing the duplicates
  walks every source in your archive, and when that archive lives in the cloud it means reading every month
  of every source's history — minutes, not moments. It did that with nothing on screen, which is
  indistinguishable from being stuck; and because it only recorded success at the very end, closing the
  browser part-way meant it started again from scratch on the next launch, and the one after that. It now
  names each source as it checks it, holds the extension awake while it works, clears the message when it
  finishes, and gives up after three attempts with a line in the activity log rather than retrying for ever.
- **Tidying up now recognises duplicates it was previously blind to.** It told copies apart by which version
  of the source had written them — but the step that runs immediately before it re-normalizes records and
  stamps each one with the *current* version, erasing exactly that difference. On an archive that had
  already been through it, the tidy-up truthfully reported "nothing to do" while the archive was plainly
  doubled. It now also recognises a copy by its identity: an identifier the source could not produce today
  is a stale one. The original version is preserved from now on as well, so the simpler signal stops being
  destroyed. The guarantees are unchanged — a document with no newer copy is never touched, and two genuinely
  separate identical charges are never merged.
- **Settings → "Where things are saved" has a "Tidy up now" button.** Clearing the duplicates could only be triggered by
  the extension itself, once, at startup — and if it had already run, or had given up part-way, there was no
  way to ask for it again short of editing storage from a developer console. Now you can press a button. It
  ignores the once-only limit, since a deliberate request is not something to ration, and it tells you what
  it did: how many copies it retired, how many it removed from your destination's index, or plainly that it
  found nothing.
- **A month of your archive can no longer appear to vanish because the cloud hiccuped.** Habeas already knew
  when it had failed to read part of an archive, but nothing acted on it: the documents it *had* read were
  shown as if that were all of them, and the short count was even cached for next time. With the archive in
  Dropbox and something busy hammering it, that reads as documents disappearing — and then coming back once
  the next read succeeds. The page now says plainly that part of the archive could not be read and that
  nothing has been lost, and a short count is never saved as though it were the truth.


## [0.10.3] — 2026-08-31

### Fixed
- **The duplicates left by the previous update are cleared automatically.** 0.10.2 changed how WiZink and
  Revolut movements are identified, which is what stopped the same movement being saved over and over — but
  it also meant every movement re-listed after the update was stored a second time under its new identity,
  so archives showed everything twice. Habeas now retires the superseded copies once, on its own, and says
  in the activity log how many it cleared and where.
  Nothing is removed on the basis of looking old. Two entries are only ever collapsed when they describe the
  same movement — same account, day, amount, currency and description — *and* were written by different
  versions of the source. A movement with no newer copy is never touched, which matters because WiZink will
  not hand over statements older than 90 days: past that window the older entry is the only copy in
  existence. Two genuinely separate identical charges recorded by the same version of a source are also left
  alone. The old copies are marked as retired rather than erased, so the record of what happened survives.
  Retiring one of these is permanent: the copy also survives in the index already written to your
  destination, which only ever grows, and "recover data from destination" reads that index back — without
  this the cleanup would undo itself the next time anyone asked for a recovery, or the moment a second
  computer that had not updated yet synced its own view.
- **Your destination is cleaned too, not just the archive on this machine.** Each source keeps an index of
  what it delivered in Dropbox (or WebDAV, or S3), and that index only ever grows — so the copies retired
  here would have gone on being listed there for ever. They are now removed from it as well. Replacing that
  index is the one operation that could cost you an archive, so it is guarded: an index with nothing to
  remove is not rewritten at all, and one where *everything* matched is refused outright rather than
  emptied. Records without an identifier are kept untouched, and the store is always written first — the
  destination is a copy of it, never the other way round.


## [0.10.2] — 2026-08-28

### Fixed
- **A movement no longer changes identity between syncs, so a consumer stops filing it twice.** Where a
  source has no usable identifier of its own, Habeas builds one from the movement itself — account, date,
  amount, description. It was building it from those values *as the page painted them*, before they were
  interpreted, so a charge shown one way while pending and another once settled ("14 MAR" against "14 mar")
  arrived as two different movements. The identity is now built from what the values mean: the date as a
  date, the amount as a number, wording with its spacing and capitalisation ignored. Identifiers that only
  look like text — an account reference, a product code — keep their exact spelling, because for those a
  difference in capitals can be a difference in account.
- **WiZink no longer collects pending charges, which is what was saving each purchase twice.** A pending
  charge is provisional — amount, date and wording can all still change before it settles — and WiZink
  lists it again inside the statement that bills it. Both sightings were being saved. A movement is now
  collected once, from its statement, with its final values. Nothing is merged to achieve this, so two
  genuinely separate charges on the same day for the same amount remain two movements.

- **Revolut no longer saves the same movement twice.** Revolut issues a new internal reference for the same
  already-completed movement from one visit to the next, and that reference was what identified it — so the
  same purchase arrived as a new one on every sync. It is now identified by its account, date, amount,
  currency and description. As with WiZink, this means one last batch that looks new: identity has changed,
  so the first sync after the update re-sends your Revolut movements once.
- **A source that cannot promise a stable identifier now says so in the record.** Some services mint a fresh
  identifier for the same movement on every visit, and no natural key covers them. Those records now carry
  `idStable: false` through to the consumer, so it knows to use its own key rather than trusting one that
  was never trustworthy.

### Fixed
- **A sync that saved to Dropbox could stop finishing, and said nothing about it.** Before asking a service
  for a document again, Habeas checks whether it already has the file in another destination — that is what
  keeps it from re-downloading an archive it already holds, and what lets old documents survive a change of
  destination when the service will not hand them over twice. On Dropbox that check cost a full download of
  the file, one document at a time. Past a few hundred documents the pass simply stopped reaching the end,
  and because it happens before anything is listed, the screen sat on "Listing…" as though the *service*
  were slow. Dropbox is now read the way Google Drive already was: the folder is listed once for the whole
  operation, and a file is downloaded only when that listing says it is really there.
- **Looking up a folder destination no longer leaves a database connection open each time.** That lookup
  happens once per document — browsing an archive walks every one of them — and each call opened a
  connection and never closed it. It also had no answer for the case where the database refuses to open,
  which would have waited for ever rather than reporting anything. Connections are now closed after use and
  the open gives up after five seconds. On a browser where folder destinations cannot work at all, which is
  all of Firefox, the lookup is now skipped before it starts.
- **A destination this browser cannot use is no longer treated as one that works.** A folder destination
  only works in Chrome, and configuration syncs between browsers, so a folder set up there arrives in
  Firefox intact. Settings already marked it unavailable — but the background did not, and went on counting
  it among the places worth reading from: one more destination to walk for every source and every kind of
  document, and a lookup for a folder handle that cannot exist, at every start-up, all of it certain to come
  back empty.
- **The one-off recovery from your destinations no longer repeats forever.** It only recorded having run if
  it reached the end, so anything that stopped it first — an error, or the browser suspending Habeas —
  meant it started again at the next launch, re-reading every source's index from every cloud destination,
  indefinitely. Since all of that traffic goes to the destination and none to the service, it looked from
  the outside like the service being slow. It now gives up after three attempts and says so in the activity
  log, pointing at "Recover data from destination" in the Archive.
- **A run that the browser cuts short now appears in the activity log.** If Habeas is stopped mid-run, the
  next launch notices the unfinished run and records what it was doing when it went — the one failure that
  until now left no trace anywhere.
- **A long run is no longer cut off by a fixed time allowance.** The background is kept awake during an
  operation by calling a browser API on a timer, otherwise the browser reclaims it mid-run and the operation
  goes with it. That heartbeat stopped itself after six minutes — less than a sweep across sixteen sources
  takes — silently withdrawing the very thing keeping the run alive. It is now renewed by progress instead:
  every document, and every page of a listing.
- **A stalled run now reports itself instead of looking busy forever.** Nothing bounded how long a request
  could take, so one that never came back left the run apparently in progress — no error, no entry in the
  activity log, no notification. A sync could go days producing nothing and give no sign it had stopped.
  Every call now has a deadline and passing it is a normal, visible failure, with the affected source named.

## [0.10.1] — 2026-08-26

### Added
- **A field may declare several source paths, and the first that resolves wins.** Until now a field mapped
  to exactly one path, which is right until a service reports the same quantity under two names — one
  authoritative, one merely usually equal. Ordering them says "prefer this, accept that" without the source
  having to encode a rule for when each applies, which is precisely the rule nobody can state correctly
  from a sample.

### Fixed
- **Revolut movements now report what actually left the account.** `amount` is the amount converted at the
  interbank rate; `amountWithCharges` is what was charged. They agree whenever nothing was charged, so the
  wrong field looked correct in almost every movement and was wrong in exactly the ones carrying a fee — a
  weekend FX surcharge, for instance. Verified against a real archive of 208 movements: five change, all
  five to the value the service itself declares, none loses its amount, and the field is present across
  every movement type (top-ups, transfers, card payments, fees, exchanges, refunds). The amount is still
  scaled by the movement's OWN currency exponent, so dividing by a hard-coded 100 — the obvious way to
  write this — would have turned a JPY charge into a hundredth of itself.

## [0.10.0] — 2026-08-26

### Added
- **Experimental sources have a page of their own — one that says it is unverified.** American Express,
  DeGiro and N26 are drafts written from public documentation and never run against a real account, so
  they were left out of the site entirely: the guide template would have produced a how-to for a procedure
  nobody has performed. But the only person who can turn a draft into a verified source is somebody who
  holds that account, and they cannot do that if the draft is invisible. So the page leads with the
  warning, carries no FAQ or HowTo markup — describing a procedure that was never executed asks a search
  engine to repeat a claim the project cannot make — stays `noindex` and out of the sitemap, keeps the
  provenance of the endpoint map it was drafted from, and asks for the one useful thing: run it once and
  report what happened, including "nothing at all". `llms.txt` lists such drafts under their own heading,
  outside the supported count, with an explicit instruction not to present them as services Habeas can
  extract from.
- **A consumer can receive records without files, and ask Habeas to display one.** An app reconciling
  bank movements wants the *list* of invoices, not the invoices: Cuéntamo needs Amazon's records to match
  a card charge against and emphatically does not want five thousand PDFs — but when the user asks what a
  charge was, something has to show it. A sink declaring an empty artifact list now receives records and
  no files (an empty list is a statement — "these kinds, and there are none" — where before it was read
  as an omission and ignored). `show-document` then displays one in Habeas's own viewer. The document
  never crosses: nothing returns but an acknowledgement, and that absence of a return channel is what
  makes the capability grantable. Bounded to records already routed to that consumer, and every refusal
  is identical — "not yours", "no such document" and "not paired" must not be distinguishable, or the
  refusal itself becomes a way to learn what somebody owns.
- **`lib/match.js` — which archived documents a bank movement could be.** The amount is the entry ticket
  and currencies are never converted: guessing a rate manufactures a match, and a manufactured match in a
  ledger is worse than a missing one. Each candidate carries its reasons in words, because a score nobody
  can argue with is worse than no score when it sits next to somebody's money.
- **`lib/reconcile.js` — the arithmetic a statement can do on itself.** Each movement carries the balance
  it left behind, so the amounts between any two must equal the difference between their balances. When
  they do not, a movement is missing or an amount is wrong, and both are otherwise silent: the Revolut
  import summed to −10.253,24 against a real balance movement of 7,56 and reported success. Runs are
  checked per (account, currency), since a multi-currency account shares no balance line. Known limit,
  documented rather than hidden: the FIRST movement of a run is unverifiable, because its own balance is
  what establishes the opening figure.
- **Copy your archive from one destination to another, in Settings → Destinations.** Changing where
  Habeas saves things used to mean re-collecting everything from the services — and for a great many
  documents that is simply not possible: Carrefour answers 406 for an old ticket, ING keeps about
  ninety days. So the only copy of a five-year-old receipt could be destroyed by moving from a folder
  to Dropbox. The copy reads each file from whichever OTHER destination already holds it and never
  contacts a service, so it needs no login and cannot disturb a bank session. It checkpoints every 25
  documents into the delivery ledger, which doubles as its cursor: stop it, close the tab, lose the
  service worker — pressing Copy again carries on where it left off. Documents whose file is in no
  readable destination are reported as skipped rather than quietly fetched.
- **Drive can now be read back from**, not only written to. It was excluded for no better reason than
  nobody having written the retrieval; the `drive.file` scope already covers files Habeas created.
  Because Drive addresses by id rather than by path, a folder's names are indexed once per run — a few
  thousand documents would otherwise be two requests each and straight into rate limits. Resolution is
  read-only on purpose: the writer's helper creates folders it cannot find, and a *reader* doing that
  would turn "copy from this destination" into "write to it".

### Changed
- **The archive copy now says what it will read from, not only where it writes.** The origins are not
  chosen — each file is taken from whichever destination happens to hold it — so the operation asked
  for approval without stating what it touches. It now names both ends before you start. Picking your
  only readable destination as the target is refused with the reason, instead of running and reporting
  "already holds everything", which was false: there was nowhere to read from. The destination was
  already excluded as an origin in both senders (copying a file onto itself is at best a no-op, at
  worst a rewrite of the thing being preserved); that is now covered by tests, as is the stop control.
  The picker no longer opens on the destination the archive itself lives in: with an archive in
  Dropbox it defaulted to Dropbox and offered to read from a local folder and write there —
  correct by the rule, and backwards for the person reading it, since that destination is what you
  copy FROM. Choosing it anyway is allowed (a document delivered only to a folder really is
  missing there) but now says so. Destinations with no name are described by their type rather
  than by a raw id like "local-folder-1".
- **The copy now has two pickers, an origin and a destination**, because "copy A to B" is how
  people hold this in their heads and inferring the origin silently made the operation hard to
  reason about. The origin defaults to wherever the archive lives and the destination to something
  else, which is the pairing almost always meant. Choosing the same on both sides is refused. The
  first option, "wherever each file is", keeps the old behaviour available: with an archive spread
  over two destinations it does in one pass what a fixed origin would need two for. A pinned
  origin is honoured by both passes — naming Dropbox must not quietly also pull from a local
  folder, which would undo the point of having chosen.
- **A local folder you never renamed is now called "Folder <its name>"** instead of the internal id
  "local-folder-1", which said nothing about which folder it was — and that is the one destination
  whose identity lives outside the extension. The File System Access API exposes no path, by design,
  since that would reveal the disk's layout; the directory's own name was already stored and simply
  was not read. Destination naming also moved into one helper: three copies had drifted across the
  popup, the Archive and Settings, so the same destination could read differently per screen.
- **The stop control is now always visible, merely disabled when idle.** Hidden until a copy began,
  nothing suggested the operation could be interrupted at all, and a run with nothing to do never
  revealed it.

### Fixed
- **A bank movement whose amount resolved to zero is no longer emitted.** Reported from production: 167
  Revolut movements arrived, 14 of them card payments with `amount: 0`. At the destination that is not an
  error but a real 0,00 entry — it imports cleanly, sits in the ledger and throws the balance out by
  exactly what went missing, with nothing anywhere reporting a failure. Losing the row is strictly better
  than corrupting the account, provided the loss is countable, so the run now reports `skippedNoAmount`.
  Only amounts that RESOLVED to zero, and only for schemas where the amount IS the record: a receipt can
  legitimately total nothing (a full refund), a bank movement cannot. An ABSENT amount is deliberately
  left alone — that is an adapter defect for validation to name, not a row for the runtime to delete.

- **Revolut: card verifications are no longer emitted, and vault transfers are read correctly.** Against
  167 real movements, 151 of 166 balance links already chained to the cent — the ingest was right in the
  general case, and two narrow shapes accounted for everything that was not. The 14 zero-amount rows were
  the 0 EUR authorisation a merchant makes to check a card is live: the zero is CORRECT, they simply are
  not movements, and the flag `cardVerification` separated them perfectly from the 153 that were. The 15
  vault transfers were booked from the paying side, so money returning from a savings vault arrived
  negative exactly like money going into it, and each carried the VAULT's closing balance rather than the
  personal account's — which is why the running series jumped by thousands at those rows. Together they
  account for the whole −10.253,24 against a real balance movement of 7,56. Nothing was missing.
- **Revolut: declined and reverted charges are no longer emitted either.** A card is refused, the payment
  is retried, and the successful one arrives too — booking the purchase up to three times. The state is
  filtered as a WHITELIST (`COMPLETED` only) rather than a blacklist, so a state Revolut invents later
  stays out until somebody knows what it means, instead of silently joining the ledger. Together with the
  card verifications that is 20 of 167 movements that should never have been emitted, and it takes the
  sample's discrepancy from −10.260,80 to 1,48 — the remainder being three card payments made in pounds,
  which is a separate matter.
- **`list.keep` accepts an array of rules.** One list can need filtering on two unrelated fields, and
  neither Revolut discriminator subsumes the other.
- **The balance check spans a movement that carries no balance instead of discarding it.** Removing the
  vault's balance left those movements with an amount and no checkpoint; skipping them would have dropped
  their amounts from the sum and manufactured a discrepancy of exactly that size — trading the reported
  bug for a subtler one.
- **Minor-unit amounts now divide instead of multiplying by a reciprocal.** `200536 * 0.01` is
  `2005.3600000000001`, because one hundredth is not exactly representable; `200536 / 100` lands on the
  number a person would write. Invisible until a few thousand movements are summed, or until someone
  reads one — and this is a ledger, so both happen. Affects every source declaring `minorUnits`.

- **Copying INTO a local folder actually writes now.** A folder is reachable only through a File System
  Access directory handle and only a page can hold one, so the background's write threw "no directory
  handle" for every chunk of every source. The page-side pass had been built for a folder as the ORIGIN
  and never for a folder as the TARGET, so a Dropbox→folder copy ran, looked busy, and produced nothing.
  A copy touching a folder at either end now runs in the page, in full. The folder's permission is also
  confirmed up front, inside the click that starts the copy — the only moment a browser will grant it —
  rather than after twenty minutes of reading.
- **A folder destination synced from Chrome no longer looks usable in Firefox.** File System Access is
  Chromium-only, and Settings hid the option to CREATE a folder destination and stopped there — but
  configuration syncs between browsers, so one created in Chrome arrived in Firefox looking completely
  ordinary: listed, offered for a manual send, offered as a copy origin and as a copy target, and failing
  only at the moment of use. It is now labelled "not available here" and left out of every operation that
  could only fail. It is deliberately NOT deleted: configuration sync adopts and never prunes, so removing
  the entry in Firefox would remove a working destination from Chrome as well.
- **Copying files between destinations actually finds them.** `artifactKinds` returns `{kind, ext}`
  objects, which the background has always destructured; the page-side copy passed the whole object where
  an extension belongs. Every reconstructed path therefore contained `[object Object]`, and the
  format filter compared an object against a string — so no file could ever be found, whatever the archive
  held. This was the real cause of "zero bytes written"; the several rounds of progress reporting that
  preceded it made the failure visible without touching it.
- **Records are copied even when there is no file to go with them.** Every writer emits a cumulative
  manifest alongside the files, so a bank movements stream — which declares no per-document artifact at
  all, its data riding that manifest — still has something to copy. An earlier version of this change
  skipped such a stream outright, which would have left a bank archive uncopied; that is most of what
  people have. A document whose file cannot be found anywhere now also delivers its record rather than
  being dropped entirely: losing the data as well, for a document that does exist, is the worse outcome.
  The service is still never contacted, which is the promise the operation makes.
- **A stream that declares no artifact at all is settled without touching its documents.** A bank
  movements stream has nothing per-document to fetch — its data rides the manifest — and probing every
  movement to discover what the adapter states outright is pure waste. The check needs no per-document
  metadata, which matters because an archive filled before those records existed has none. Note that a
  JSON detail counts as an artifact and is copied: it is a real file at the destination.
- **The copy now asks what a document has before going to look for it**, and settles the ones without a
  file in a single step rather than visiting each to decide not to fetch it. Habeas already records each
  document's formats — at delivery time, and again on the Archive's format scan — and the Archive, the
  popup and the viewer all read it. The copy did not: it rediscovered by request what was already written
  down, one round-trip per document per candidate format, largely to be told that a bank movement has no
  file of its own. A source whose documents all lack files now resolves with no loop and no requests, and
  says so; the progress counter counts what will actually be copied rather than how many entries exist. Habeas already records each
  document's formats — at delivery time, and again on the Archive's format scan — and the Archive, the
  popup and the viewer all read it. The copy did not: it rediscovered by request what was already written
  down, one round-trip per document per candidate format, largely to be told that a bank movement has no
  file of its own. A document known to have none now costs no request at all, and one with a known format
  is not probed for others. Probing remains the fallback for documents nobody has looked at yet.
- **When nothing is copied, the copy says where it looked.** "Zero bytes written" cannot be diagnosed on
  its own: a document with no file and a document whose file is filed under a path the retrieval does not
  reconstruct look identical from outside, and only one of those is a bug. The attempted paths were
  already available and were being discarded.
- **The copy reports each SOURCE before reading it**, not only once documents start moving. Reading a
  source's records means fetching them from wherever the archive lives — over the network for a
  Dropbox-backed store — and a source with nothing outstanding then reported nothing at all. With two
  dozen sources that is minutes of a frozen message before the first document is reached, which from the
  outside is indistinguishable from a hang. The status now carries a source counter throughout.
- **The copy reports every document, and is called what it is.** It only reported on flushing a batch of
  25, so nothing moved on screen while the first 25 were fetched one round-trip at a time — and nothing
  moved at all for an archive of record-only movements, where no batch ever fills because there is no file
  to put in one. Silent and stuck are indistinguishable from outside. A run that skipped everything also
  claimed the destination "already holds everything in your archive", which was a plain lie about where
  the user's documents are; it now says none of them had a file in the origin, and why. Renamed to "copy
  files between destinations": it moves files between destinations, and "your archive" collides with the
  canonical store, which is a different thing.
- **A copy that fails says so.** Per-source failures were recorded and never shown, so a copy that could
  not write a single file read exactly like a copy with nothing left to do. That is what made the above
  hard to diagnose from the outside. A lapsed folder permission gets its own words rather than "error".
- **A document's detail now names every destination it is saved in.** The card carried it only in a
  tooltip and the drawer showed it implicitly, as one "open from X" button per destination — which
  answers nothing for a record-only movement, the case where the question is hardest: a bank line has no
  file to open, so nothing on screen said where its data had gone. Shown for one destination as well as
  several.
- **Saving a source to a destination no longer fails just because you are logged out.** It reported
  "no session" and stopped, even when every document it needed was already in the archive. It now
  falls back to a store-only send for those, and asks for a session only for what is genuinely new.
- **The store check stopped crying wolf at weekends.** Its "this is no longer propagation" warning fired
  24 hours after a release regardless of when that was — so a Saturday release raised the alarm on Sunday,
  while nobody at Google was reviewing anything. It now counts only Monday–Friday, so a Friday-evening
  release stays quiet all weekend and only speaks up once real working time has passed. Whole days rather
  than office hours on purpose: this answers "should I be worried yet", and pretending to know Mountain
  View's schedule would be false precision. A warning that fires when nothing is wrong is a warning you
  learn to ignore.

### Security
- **The same-domain guard now sees every host a source declares.** It used to check a hand-written list
  of four places (`api.host`, `api.pdf`, `api.detail`, `api.document`) and that list had gone quietly out
  of date: `api.csrf`, `api.groups`, and every host under `streams[]`/`formats[]` were never looked at. A
  source could therefore name a foreign host inside a stream, pass validation with no errors at all, and
  have the runtime replay the captured session token to it — with no off-site consent screen, because
  `crossDomainHosts` is only consulted for hosts the guard collected. That is the one boundary the project
  calls non-negotiable, so it now walks the whole definition instead of enumerating known spots: any field
  called `host`, at any depth, is checked, and a field added later is covered without anyone remembering.
  No published source was affected — the catalogue is entirely first-party today, and `ing-es`, whose
  statement stream does declare its own host, passed only because that host was also listed in `match`.
  Found while auditing `ing-es` line by line. The registry's copy of the validator is fixed identically,
  so the catalogue's PR check rejects it too.

## [0.9.18] — 2026-08-22

### Fixed
- **Firefox drew a blank toolbar icon.** `setIcon` was given relative paths, and the two browsers resolve
  them differently: Chrome against the extension root, Firefox against the *calling document*. Every caller
  lives in `src/ui/`, so on Firefox `icon-16.png` became `src/ui/icon-16.png` — which does not exist — and
  the icon vanished. Most visible during a sync, because the badge is what makes you look at the toolbar.
  The paths are now root-absolute, and a test checks every one of them resolves to a file that ships.
- **Button groups in the Archive were styled by id, so every control added later inherited the wrong
  corners.** The rule that flattens a button's right edge named `#refresh`, so Export — added
  afterwards — kept both corners round against its own caret; and the rule that flattens a caret's left
  edge matched *any* caret inside a group, so the standalone Re-download caret went flat on a side with
  nothing to join. Both are now keyed on structure (`first-child`, `button + .caret`), so the next pair of
  buttons works without touching the CSS.

### Added
- **The Archive paints the documents you saw last time, immediately** (`lib/storecache.js`). Opening a
  source on a cloud-backed store meant staring at a spinner while several Dropbox requests completed — to
  redraw a list that usually had not changed since the last sync. The store now caches each source's last
  successful read in IndexedDB, the Archive draws that at once, and the real read replaces it in place.
  The document count carries a *"loading from Dropbox…"* spinner meanwhile — named after wherever the
  archive actually lives — so last-known documents are never mistaken for the final answer, and the wait
  is never mistaken for the extension going back to the bank.
  - **Display only, and enforced by a test.** The store's governing invariant is *adopt the remote, never
    clobber it* — a device's local view must never shrink the shared one — and a cache is by definition a
    stale local view. Letting it decide what to save, delete or mark delivered would be that data-loss bug
    with extra steps, so a test fails if anything outside the drawing layer reads it.
  - Every write path (`putItems`, `deleteStoreItems`, `clearStoreSource`) invalidates the copy, and entries
    older than a month are dropped rather than shown.

### Fixed
- **The store check said things it could not know.** Whenever the Chrome Web Store was not yet serving the
  built version it reported *"published, still reaching the update servers (normal, minutes to a few
  hours)"* — regardless. It said that about a version that had never been uploaded, and kept saying it for
  three days about one stuck behind an unsubmitted draft, which is what sent us looking in the wrong place.
  It now claims no upload it cannot verify, and mentions a timescale only when the release date is actually
  passed in: under a day it is propagation, past a day it says so plainly and points at the dashboard.
  Still never a build failure.
- **CI ran Node 20 while development runs 22.** A test written against `fs.globSync` (Node 22) passed
  locally and failed only in the release build, taking the 0.9.17 tag down before it produced anything.
  Both workflows move to Node 22, with `.nvmrc` and `engines` recording the expectation.

## [0.9.17] — 2026-08-20

### Added
- **The guide pages declare the procedure they describe** (`HowTo` + `HowToStep`), and their three steps
  are now an ordered list rather than a bulleted one — they are a sequence, and neither the markup nor the
  HTML said so. "How do I download my invoices from X" is a procedure, and a procedure is what an
  assistant quotes back. (`FAQPage` was already there.)
- **`docs/llms.txt`** (`docs/tools/build-llms-txt.mjs`), generated from the live catalogue and the guide
  index so it cannot drift. Its load-bearing section is **what Habeas is not**: not a scraper service, not
  an aggregator, not a background crawler. Without that stated plainly, an assistant reading the site
  describes it as exactly the thing the whole design exists to avoid.
- **The guide indexes declare what they list** (`ItemList`), so "these services are covered" is readable
  without scraping cards out of markup.

### Fixed
- **Four requested permissions had no justification in the store listing** — `activeTab` (added in 0.9.13),
  `cookies`, `webRequest` and `alarms` — while `downloads` stayed documented long after it stopped being
  requested. The Chrome Web Store blocks a submission until every permission is justified, which is the
  most likely reason the 0.9.16 draft uploads fine and then fails to publish. A test now compares the
  manifest against `STORE.md` so the two cannot drift again: the drift is invisible until a release will
  not submit, which is a bad moment to find out.

### Changed
- **The in-extension marketplace orders sources by what this user can actually use.** The landing was fixed
  first; the marketplace still listed everything alphabetically, so a visitor convinced by the site would
  install and immediately be shown the same wall of Spain-only sources. Install state still decides the
  order — a source with an update to install comes first, however irrelevant — and regional relevance only
  breaks its ties, with the name still breaking those. Sorting by *tier* rather than by position in the
  ranked list is what keeps that last fallback alive: position would have silently imposed catalogue order.
- **One implementation, two places** (`extension/src/lib/region.js`). `docs/source-rank.js` is now generated
  from it (`docs/tools/build-source-rank.mjs`) and a test fails if the two drift — a site that recommends
  what the extension then fails to surface is the same failure twice, and it would fail silently.
- **CI reports what the Chrome Web Store is actually serving** (`scripts/cws-live-version.mjs`), asked via
  the update-check service every Chrome install polls. The upload API's return code never answered that
  question, and twice it misled us: a release sat "Published — public" in the dashboard while users still
  received the previous version, and a `400` from the publish call read as a hard failure when publishing
  had in fact worked. The release summary now says `built 0.9.16 · store 0.9.12 — published, still reaching
  the update servers`, so the state is read rather than deduced from an error code. It never fails a build:
  a store that lags is propagating, and an unreachable update service is not ours to fail on.
- **The Chrome Web Store retry stops once the release has landed.** It re-uploaded every six hours forever,
  earning a `400` each time and making a healthy release look broken; it now skips when the store already
  serves that exact version.

## [0.9.16] — 2026-08-13

### Added
- **Export straight from the Archive.** Exporting your own data existed only in the store inspector —
  three clicks away, behind a button called "Browse archive", which is not where anyone looks for "give me
  this as a spreadsheet", and hidden entirely until a source was selected. There is now an **Export**
  button in the document bar, next to Refresh: CSV on the button, QIF under the caret. It exports **what
  is on screen** — the account and search filters already narrowed it, so exporting anything else would be
  surprising. Generation is the same pure code the inspector uses (`lib/csv.js`, `lib/qif.js`) and it
  honours the same stored decimal/date preferences, so the two places can never disagree about what a
  record's date, description or amount is. As there, a QIF investment operation that cannot be identified
  is left out and counted rather than guessed.

### Changed
- **The landing shows sources the visitor can actually use** (`docs/source-rank.js`). The preview was a
  random sample of the catalogue, and 14 of the 24 published sources are Spain-only — so most visitors saw
  a wall of Spanish supermarkets. The analytics agree: 39 visitors in 30 days, about a minute each, and
  not one has ever clicked through to a store. Sources are now ordered by the visitor's own country, then
  EU-wide ones if they are in Europe, then the global ones, with Spain-only last for everyone else; the
  list is still shuffled first, so the order varies without becoming arbitrary. The browser's language and
  time zone are read locally to sort a list already on the page — nothing is sent, no country is recorded.

## [0.9.15] — 2026-08-12

### Fixed
- **Config sync left each browser permanently missing the other's sinks.** `writeSnapshotIfChanged` adopts
  the remote snapshot into what it *writes* (so a smaller local view can never clobber the shared one) and
  then records that `savedAt` as applied — but it never adopted it into the device's own config. From then
  on `applyStoredConfigIfNewer` saw `savedAt <= at` and skipped, so a peer's sinks lived in the shared
  snapshot and never in this browser. Two devices could both be pointed at the same Dropbox store, both be
  writing correctly, and neither ever see the other's destinations. The write path now saves the merged
  config locally as well.
- **…and a device already stranded that way now heals itself.** Adopting is a union, and a union is
  idempotent, so "is the snapshot newer?" is the wrong question for entries this device simply does not
  have: an older snapshot now still contributes what is missing, while never overwriting a shared id whose
  local value may be newer. Without this the fix above would only help devices that happened to edit their
  config again.

## [0.9.14] — 2026-08-11

### Fixed
- **The inferred window was a day too long for half of every day.** `inferWindow` measured elapsed time
  and rounded it, so a source drafted after ~12:00 UTC read an 89-day window as 90 — asking for one day
  more than the service allows. That is precisely the off-by-one that made ING reject the month straddling
  its boundary, which is the bug this inference exists to prevent. It now counts calendar days between the
  two dates, independently of the time of day.
- **Google Drive read as permanently disconnected on Edge, Brave, Opera and Vivaldi.** Those browsers
  expose `chrome.identity.getAuthToken` but it never yields a token — it is tied to being signed into
  Chrome itself. `getToken` already fell through to the cross-browser implicit flow when Path A failed, so
  sending worked; `driveConnected` and `disconnectDrive` returned early instead, so Settings reported Drive
  disconnected while it was in fact working, and Disconnect cleared nothing.

## [0.9.13] — 2026-08-11

### Added
- **Record mode is reachable from the site you are on.** It lived behind Settings → Record & contribute,
  so the people most likely to want it — the ones sitting on a site Habeas cannot export yet — never found
  it. The popup now offers *"Habeas doesn't know example.com yet — teach it to export from here"* and opens
  the recorder with the URL filled in. This uses `activeTab`, which reveals the current tab's URL only on
  the click that opened the popup and carries no install-time permission warning (unlike `tabs`, which
  reads as "read your browsing history").
- **A red REC badge on the toolbar icon while recording.** The recorder's live panel sits in the Settings
  tab, which is precisely not where the user is during a recording — they are on the site being recorded,
  where nothing said Habeas was listening.
- **`minorUnits`** — amounts returned as integer cents. This one is never inferred from the shape of the
  numbers: it is claimed only when the page **showed the user** a value exactly 100x smaller than the raw
  one, for at least three distinct amounts and more often than not. Being wrong here multiplies every
  amount by 100 with nothing on screen to hint at it, and the user would find out only by reconciling
  against their own statement — so with no rendered page in the recording, it makes no claim at all.
- **Record mode infers the date-range and cursor-paging fields too** — `list.range` (the date parameter
  names and their value shape: ISO, `date`, epoch seconds or milliseconds), `nextIsUrl` (the cursor is a
  whole URL, not a token) and `morePath`/`moreValue` (the "there are more pages" flag). The last is only
  emitted when the flag was seen taking **two** values across at least three captured pages: without a
  page that turned it off there is no way to tell which value means stop, and guessing wrong either
  truncates the user's history or spins until the page cap.
- **Fixed: a drafted source froze the day it was recorded.** The captured `fromDate`/`toDate` survived in
  `list.params`, which the runtime merges *over* the computed range — so every future run kept asking for
  the window that ended on the recording date. Emitting `range` now removes them.
- **Record mode infers four more fields**, measured against the 24 published sources: **11 of them would
  now draft with no hand editing at all, up from 4**, and the total number of fields an author has to
  write by hand across all 24 falls from 85 to 38.
  - **`currency`** (9 sources) — `sinks/format.js` falls back to EUR when neither the item nor the source
    says, which silently mislabels every non-euro source. Taken from a currency field in the items, or a
    symbol glued to an amount; only a clear majority counts, since a genuinely multi-currency list has no
    single source currency to declare.
  - **`auth.tokenFromStorage`** — where the SPA keeps the bearer, so the runtime reads it *fresh* per
    request instead of replaying one captured in a session that may since have ended (without it a bearer
    source stops working after a browser restart). Both halves are in the recording — the token actually
    sent and the storage snapshot it came from — so this is a lookup, not a guess.
  - **`auth.cookies`** — the recorder now captures each request's `credentials` mode, so a token API the
    SPA calls without cookies is declared as such. Replaying with cookies the site never sent is both
    wrong and needlessly revealing.
  - **`auth.loginUrl`** — the sign-in page the user visited during the recording, so an expired session
    sends them there instead of dropping them on the site root to hunt for it mid-sync.
- **Record mode infers three more fields** (`runtime/inferextras.js`), each one a field every source author
  previously had to discover by hand — and one of which caused a real bug:
  - **`window` / `maxAgeDays`** — read off the date parameter in the site's own request. Six sources declare
    a rolling window, and ING's was found only after its API started rejecting the month straddling the
    90-day boundary; the SPA's request had been showing that limit all along. The widest span seen wins (a
    narrow one is a filter the user clicked); spans under a week or over ~2 years are not windows and are
    ignored.
  - **`throttle`** — the pacing between the SPA's own calls, so a replay keeps the site's own rhythm. Needs
    timestamps, so samples now carry one; a burst (everything within milliseconds) means there was no pacing
    to copy and nothing is emitted.
  - **`auth.capturePaths`** — a bearer that differs between path prefixes is scoped to them. Since
    `capturePaths` is an allowlist, only the scope that actually covers the paths the source replays is kept.
    Credentials are redacted in a shared handoff, so this one only fires on a local recording — where it
    would produce a wrong answer, it produces nothing.

  Each returns nothing rather than a shaky guess: a wrong field in a draft is worse than a missing one,
  because the author stops looking once something is filled in.

- **Export the canonical store to QIF** (`lib/qif.js`, next to the CSV export in the store inspector).
  Desktop finance applications — GnuCash, HomeBank, KMyMoney, MoneyDance, Quicken — cannot **receive** a
  push: their only inlet is a file, and QIF is the lingua franca of that world. Without it a user of those
  apps had no automatic path in at all (GnuCash also reads OFX and HBCI, but HBCI is Germany-only). This is
  another **projection** of the store, not a second copy, and it does not re-implement the mapping: it builds
  on the CSV export's `recordToRow`, so both agree on what a record's date, description and amount are. Pure,
  zero dependencies, no BOM (several importers read one as part of the first header).
  - **Bank movements and investment operations, each in its own section of a single file**: the bank blocks
    under `!Type:Bank` / `!Type:CCard` / `!Type:Cash` (card sources → CCard; a till receipt, which has no
    account behind it → Cash; mixed → Bank), then `!Type:Invst`. An investment block cannot live under a
    bank header — there `N` is a cheque number, here it is the operation — and a QIF file is a stream of
    headers each governing the blocks that follow, so one file imports as two registers instead of making
    the user import twice.
  - **Investment operations are supported**: `D` date · `N` action · `Y` security · `I` price · `Q`
    quantity · `T` total · `O` commission · `M` memo, mapped from `investment@2` (`side`, `units`, `price`,
    `netAmount`/`grossAmount`, `commission`, `instrument`) and `investment@1` (`operation`). Actions covered:
    **Buy, Sell, Div, IntInc, ReinvDiv, ShrsIn, ShrsOut, StkSplit, MiscExp**. `Y` takes the readable name
    (then ticker, then ISIN); the ISIN goes to the memo when the name won the slot. **`taxWithheld` has no
    QIF field and is NOT smuggled into `O`** — that would corrupt the cost basis importers derive from the
    commission — it is stated in the memo instead. A broker **cash** movement is an ordinary account
    movement and exports in the bank section.
  - **What cannot be identified is left out and counted, never guessed**: a record whose operation is
    unknown (or a share movement with no quantity, or a trade with no security/amount) is dropped and the
    number reported in the UI. A Buy imported as a Sell corrupts a portfolio; a missing line does not.
  - **Dates are selectable, amounts are not.** QIF never says whether its dates are `DD/MM/YYYY` or
    `MM/DD/YYYY` (GnuCash asks the user), so the inspector offers both — day first by default. Amounts
    always use a dot decimal and no thousands separator: a QIF is only ever read by another application, and
    a comma there is not a decimal mark to any importer. The existing `Decimals:` selector is CSV-only, and
    the UI now shows only the option that applies to the chosen format.
  - QIF is line-oriented and has no quoting, so a line break inside a value collapses to a space (a stray
    line, or a lone `^`, would split one movement into two). No currency or running-balance field exists in
    the format: `balanceAfter` is dropped (importers recompute it) and a record in a currency other than the
    file's dominant one says so in its memo.
  - The two buttons now export in the **format picked from a selector** (CSV / QIF) instead of multiplying
    into four, as `habeas-<source>-YYYY-MM-DD.qif`.
- **CSV export: selectable decimal mark.** The exporter now takes `{ decimal: '.' | ',' }` (a `<select>` in
  the store inspector, remembered across exports). A dot is right when another *application* re-imports the
  file; a comma is right when a *person* opens it in a spreadsheet set to a comma locale, where dot-decimals
  arrive as text. A comma decimal combined with a comma delimiter is refused outright rather than emitting a
  file that silently corrupts every amount.
- **Export the canonical store to CSV** (`lib/csv.js`, button in the store inspector). A spreadsheet is one
  more **projection** of the store — "extract once → canonical store → project to anything" — so this adds a
  view, not a second copy of the data: no re-extraction, no network, and the generator is a pure module with
  **zero new dependencies** (an extension that asks to be audited should not pull a library to write commas).
  - RFC 4180 quoting, a **UTF-8 BOM** so Excel shows accents on a double click, and `;` as the default
    separator — the list separator of the locales these files get opened in; `,` stays available.
  - Column headers are English and **not translated**: they are a machine contract another app's importer
    reads. `date, description, amount, currency, balance, account, category, source, id`, mapped from what
    `buildRecord` actually emits per schema (`total`/`amount`/`netAmount` → `amount`, `balanceAfter` →
    `balance`, `account`/`settlementAccount`/`group` → `account`).
  - **Nothing captured is lost**: every remaining field of the record follows as its own column
    (`store.name`, `instrument.ticker`, `extra.<field>`…), which is the whole point of `record.extra`.
    Tombstoned items — the ones the service no longer has — are excluded, so the file never claims something
    exists when the store knows it does not.
  - Exports the selected source or every source in the backend, as `habeas-<source>-YYYY-MM-DD.csv`.

### Fixed
- **Sample fields added in `hook.js` never reached the background.** `bridge.js` relays samples by
  enumerating fields, so anything new was silently dropped — which had already killed the throttle
  inference outright. A test now asserts the two lists agree, so the next field cannot go missing the
  same way.
- **The PII scanner's `jwt` rule had no allowlist**, the escape hatch every other rule documents for
  known-invented values. A test that legitimately needs a token shape had nowhere to declare it, so the
  rule now takes the same explicit, human-reviewed exception — and its own self-test still proves a
  planted JWT is caught.

### Changed
- **The recorder no longer implies a draft is a finished source.** Measured against the 24 published
  sources, 11 would draft with no hand editing — a good result for a straightforward shop, and not true
  of a bank. The UI now says so before the user starts ("on banks and anything with unusual paging it
  gets part of the way, and you can send the recording so someone finishes it"), and the review step
  lists what this particular draft could not settle (`draftWarnings`): pagination not detected on a list
  that stopped at a round number, a date-filtered endpoint whose parameters were not recognised, no
  per-document file, an unmapped date or amount, a cross-domain host. Each is phrased as what it means
  for the data, because the failure that matters here is silent — a source that quietly fetches only the
  first page forever.
- **Sending the recording no longer disappears when you stop recording.** The send block lived *inside*
  the live-recording panel, which `onStop` hides — so the escape hatch vanished at exactly the moment the
  user found out the draft was incomplete. It is now its own card, revealed as soon as anything is
  captured and kept afterwards, and it says outright that a recording is worth sending **even when
  nothing could be drafted** — that is the case a maintainer most wants to see.
- **"Check what was found" shows the documents first, and asks questions second.** It was a form: twelve
  labelled controls — search box, list picker, accounts picker, kind, categories, an eight-row field map,
  an Advanced block — with the one thing that answers the actual question ("are these my purchases?") at
  the very bottom, and empty until the user pressed Test. Now the review step opens with the rows
  themselves, mapped from the captured items through the draft by `previewDocs` — the same mapping a real
  listing uses, so what is shown is what the source will produce, with no network call, no live session
  and no button. Below them sits the one decision nobody can make for the user (which captured list is
  theirs, when there is more than one), then Test and Save; everything else folds into *"Not right? Adjust
  what was detected"*, and any correction made there re-renders the rows immediately.
- **The label column follows the kind of data.** It was headed "Store" for every source, so a bank's
  movements and a broker's trades both read as though they had been mapped wrong.
- **Analysis diagnostics are visible.** "No list found", "N requests seen but no list", and the WebSocket
  notice were written into a status line *inside* the mapper — which is hidden precisely when those
  messages fire. Pressing Analyse and seeing nothing happen was this bug.
- **The recorder no longer asks the user to press "Analyse".** Stopping a recording analyses it — the
  button is now *"Stop & analyse"*. Pressing Analyse was the step people got stuck on, and pressing it too
  early (the usual mistake) printed "0 responses captured", which reads like a failure rather than "you
  haven't finished yet". The whole step-2 panel stays hidden until there is something in it, instead of
  sitting there empty during the recording.
- **The list picker shows the user's own data instead of an API path.** Each captured list was labelled
  `/v1/movements · api.example.test`; nobody recognises their purchases that way. It now reads
  `128 items · 2026-05-04 · Recibo de luz · -61.2` — a real row from that list (`itemPreview`), falling
  back to the path only when the items hold nothing a person would recognise.
- **The "capture doesn't work on every site → open DevTools → Network" caveat is collapsed** behind
  *"What if nothing is captured?"*. It is true and worth keeping, but it was the last thing a first-time
  contributor read before starting.
- **Handoff bundles carry relative sample timings** (`dt`, milliseconds since the first sample) instead of
  wall-clock times. The gaps are what reveal the site's pacing; the absolute times would have revealed when
  the user was browsing and in which timezone.

## [0.9.12] — 2026-08-08

### Fixed
- **The monthly statement of the month that straddles a rolling window is no longer rejected**
  (`runtime/inventory.js`, `group-months`). A month was included when its LAST day fell inside the
  window, but the request was still built from the month's FIRST day — which reaches outside it. A
  service that enforces the window rejects the whole request: ING answers `401 CUSTOM_ERROR_003`
  (JSON, from `merak-transactions-query`) for exactly that month, and only on the account types that
  enforce it — `CURRENT_ACCOUNT` failed while the credit card and savings account of the same session
  succeeded, which is what made it look intermittent. `fromDate` is now clamped to the window start,
  so the month is kept rather than lost.
- **ING's window is 89 days, not 90.** The limit counts today, so the oldest valid day is `today−89`;
  asking for `today−90` is outside by one. (`ing-es` 2026-08-08.1, `minVersion` 0.9.11.4.)

### Added
- **Mark Habeas's own requests, for proxy debugging** (`lib/debugmark.js`, toggle in Settings →
  Advanced, **off by default**). Adds `X-Habeas-Debug: <source-id>/<n>` to every request the runtime
  makes, so a mitmproxy log can be filtered to exactly Habeas's traffic (`~hq "X-Habeas-Debug"`) and a
  sweep followed request by request. Applied at the single chokepoint every source request already goes
  through (`runtime/inventory.js#netFetch`), wrapping the final fetcher so throttled and retried calls
  carry it too. While the toggle is off the request is passed through untouched, byte-identical to what
  the site's own SPA would send. It stays off by default for two reasons stated in the UI: Habeas
  already replays the site's custom headers, so a cross-origin call is preflighted and a strict API must
  allow this extra header too — turning it on can make a source start failing, which looks exactly like
  the bug being chased; and it makes Habeas identifiable to the *service*, not just to your proxy, which
  is the one thing running inside the user's own session normally avoids.
  Both costs go away when it is paired with **`tools/mitm-habeas.py`** (new): the addon flags and
  colours Habeas's flows (`~c habeas`), marks failed ones so they cannot be scrolled past, **strips the
  header before forwarding** so the service never sees it, and **answers the CORS preflight for it** so
  a strict API cannot start rejecting requests. Forwarding it to the origin stays an explicit opt-in
  (`--set habeas_keep_header=true`), and `--set habeas_out=<file.jsonl>` appends one line per Habeas
  request/response pair. A test pins the header name across the extension and the addon, since a drift
  there would silently stop the stripping with no visible symptom.
- **"Report a problem" on any installed source, from the Archive** (`ui/reportproblem.js`, button in the
  per-source toolbar). Reporting a broken source already existed, but only inside a handoff *thread* —
  it needed a submission you had made, so anyone who merely *uses* a source had no way to say it broke.
  This reuses the same machinery: `lib/diag.js` accumulates every failed request, `lib/redact.js` scrubs
  it, and the report lands in the same team inbox stamped with the extension and source versions.
  - The preview is a step, not a hidden option: nothing leaves the device before the user has seen the
    exact text that would be sent.
  - If the user already has a handoff for that source the report REPLIES to it. `POST /handoff`
    supersedes any prior submission for the same source, so opening a new one would have silently
    destroyed a recording they had contributed. A test pins this.
  - The diagnostic is cleared only after the service accepts the report, so a failed send never loses
    the only copy of the failure.

## [0.9.11] — 2026-08-08

### Changed
- **Store-facing name and description now say what the extension does** (`_locales/{en,es}/messages.json`).
  Chrome takes the Web Store listing's title and summary from the package — `name` and `description` in the
  manifest — not from the developer console, so they are not editable there. They read
  "Habeas — export receipts & invoices" / "Habeas — descarga tickets y facturas" and lead with the documents
  instead of the bare brand, which matched nothing anyone searches for in either store. Because `_locales`
  carries both languages, the Chrome Web Store localises the listing on its own.

### Added
- **`short_name` ("Habeas")** in the manifest, so the toolbar and `chrome://extensions` keep the brand alone
  while the store listing carries the longer, searchable name.

## [0.9.10] — 2026-08-05

### Changed
- **Config sync now ADOPTS the remote snapshot instead of overwriting it (`configsync.js`).** Completing the
  "adopt a remote canonical ledger, never clobber it with a local copy" invariant: `writeSnapshotIfChanged`
  reads the shared config snapshot and unions it under the local config (local wins per-id on a genuine edit)
  before writing, so a device that hasn't pulled yet — or simply has fewer sinks/sources — can no longer SHRINK
  the shared snapshot for every device. Removals are intentionally not propagated by sync (never lose another
  device's config by accident; removal stays an explicit device-local action). The same invariant already
  governs the document store (append-merge; prune only on explicit delete; partial reads never resave).

## [0.9.9] — 2026-08-05

### Fixed
- **Data-loss guard: a device with fewer sources can no longer wipe a shared cloud store.** Reconnecting a
  cloud-backed canonical store (e.g. Dropbox) on a second browser that lacked the community adapters deleted
  **every community source's shard index** from the SHARED store (delivered PDFs were untouched; only the
  `_store/<source>/` index folders were removed). Root cause: the Archive's orphan auto-cleanup
  (`ui/archive.js#buildIndex`) judged "orphan" against THIS device's installed adapters/config and
  `deleteSource`'d anything unrenderable — fatal on a shared store where a source is valid on another device.
  Three layers now enforce the invariant *a populated source is never emptied/shrunk except by an explicit
  delete*: (A) orphan store keys are **hidden, never auto-deleted**; (B) sharded `saveSource` prunes shards
  only with an explicit `{prune:true}` (passed by the real delete/clear paths) — a default/empty/partial write
  can no longer drop a month; (C) a shard **read failure** now marks the load `__partial` so a transient cloud
  blip can't drive a pruning resave (`store/sharded.js`, `lib/migrate.js`). Guarded by store tests.
- **Dropbox connect on Firefox ("window closed").** The OAuth flow reads the `?code` off the bounce tab's URL
  (`habeas.dev/oauth/dropbox.html`) via `tabs.onUpdated`, which needs host permission for that origin (there is
  no `tabs` permission). It was requested at runtime — but Firefox only honors `permissions.request` inside the
  click gesture, which the Connect handlers lose across their pre-connect `await`s, so the grant silently
  failed → `tab.url` was unreadable → connect hung at the bounce and, on closing the tab, reported "window
  closed". `habeas.dev` (the extension's own OAuth bounce) is now a **static `host_permission`**, granted at
  install and gesture-independent. Chrome was unaffected (broad `https://*/*` already granted).

## [0.9.8] — 2026-07-31

### Added
- **Detect & recover revoked site access (`noperm`).** A source's OPTIONAL host permissions can be silently
  revoked by a browser/add-on update — notably a **Firefox temporary add-on reload** — after which auto-sync
  died with a cryptic `groups 0 Missing host permission for the tab`. An unattended run now checks
  `permissions.contains` first (`lib/capture.js#hasCapturePermissions`); if access was lost it logs a distinct
  `noperm` status and fires an actionable notification (click → opens Settings). Settings flags each affected
  source with a **"Site access needed"** pill + a one-click **"Grant site access"** button that re-requests the
  permission (the user gesture the background lacks) and re-registers the capture bridge. Localized (en/es).

## [0.9.7] — 2026-07-31

### Added
- **Declarative transient-failure retry (`retry` in `netFetch`, `runtime/inventory.js`).** A source can opt into
  a bounded retry for a service whose edge returns INTERMITTENT failures its own SPA silently rides out:
  `retry: { status:[…], max, delayMs, bodyMatch? }`. `bodyMatch` gates on the response body so a transient edge
  error (e.g. a raw gateway HTML `401 Authorization Required`) is retried while a genuine (JSON) auth failure is
  surfaced at once for re-login. First user: **ING España** — its `api.ing.ingdirect.es` edge 401s the SAME
  authenticated request (same bearer, same session cookies, browser-agnostic) one call and 200s it the next (a
  load-balancer pool race), which previously aborted the whole sync at account enumeration. Confirmed via
  mitmproxy A/B that neither `baggage`, cookies, nor the token were the cause — purely intermittent.
- **`status` now returns `routes`** (`background.js`): alongside the existing `grants` (the actionable,
  grant-backed routes a consumer established via propose/consent), `status` now also reports `routes` — the
  full delivery config pointed at the caller's sink, INCLUDING routes the user wired by hand in Settings
  (which have no grant). Origin-bound, public metadata only (source id/name/service/categories/trust/mode/
  enabled), never data. Lets a sink (e.g. Cuéntamo) show the user everything currently routed to it, not just
  what it set up itself — in the same poll it already makes. Documented in `consumers/external-hooks.md`.
- **`register-sink` hook** (`background.js`, `authorize.js`, `content/extbridge.js`, `lib/exthooks.js`): a
  site can register itself as a **destination** with NO source and NO grant — the push counterpart to
  `propose-workflow`. Origin-bound + consent-gated; on approval it upserts the origin's sink (with the
  site's delivery credential) but grants nothing, so the site can only RECEIVE what the user later routes to
  it from Settings. `status` gained `sink: { registered, name? }` so a consumer can confirm the pairing even
  before any source is routed. Documented in `consumers/external-hooks.md` §A′ and `docs/INTEGRATION.md`.
- **Site integrations settings** now group each connected site into "This site can fetch" (grant-backed,
  pull, revocable) vs "Sent to this site" (routes with no grant, push — delivered by Habeas), and show
  destinations registered via `register-sink` even before any source is routed. Plain-language copy replaces
  the previous `origin · source → itself` jargon.

## [0.9.6] — 2026-07-28

### Added
- **Getting-started walkthrough.** A first-run checklist at the top of the Archive home guides new users through
  the four steps — add a source, log in & collect, choose a destination, turn on automatic mode — with a
  one-click action on the next step. It reads real config/state so each step checks off as you complete it,
  shows progress (`n of 4 done`), and disappears once you're set up or dismiss it. Reopenable any time from
  **Settings → Home → Show walkthrough** (shows the checklist even when fully complete). Fully localized (en/es).

## [0.9.5] — 2026-07-28

### Added
- **`auth.resetCookiesOnLoginStatus` — wipe cookies when the login page reports corruption.** A `resetCookies`
  source can declare the HTTP status its `loginUrl` returns when the stored cookies are corrupted (WiZink: 400
  on GET `/login`). The background watches that main_frame response and, on the declared status, clears the
  site's cookies and reloads a clean sign-in — no need to fail an operation first. Loop-guarded (reloads only
  when cookies were actually cleared, at most once per tab per 15 s) and GET-only (submitting bad credentials
  never wipes the session).

## [0.9.4] — 2026-07-28

### Fixed
- **WiZink cookie-reset works again (partitioned cookies).** The `resetCookies` wipe silently stopped removing
  WiZink's session cookies once they moved to a partitioned (`Partitioned`/`__Host-`, CHIPS) form:
  `chrome.cookies.getAll` without a `partitionKey` never returns partitioned cookies, and `remove` needs their
  key. `clearSiteCookies` now also enumerates the site's own CHIPS partitions and removes those (with their
  `partitionKey`), so a corrupted WiZink session can be cleared and re-logged-in as before.
- **Unattended runs wipe cookies for a `resetCookies` source on auth failure.** In a Sync-all sweep, a WiZink
  auth failure was classified as a generic error and merely reopened the tab to retry with the same bad
  cookies. It now wipes-and-relogins (like the manual List / Archive paths), instead of looping. Anti-bot
  challenges are excluded (wiping would drop the clearance cookie).

## [0.9.3] — 2026-07-28

### Added
- **`auth.readyUrl` — hold auto-sync until a source's data view has fully loaded.** A source whose SPA fires
  authenticated (capturable) requests on earlier screens can now declare the view(s) its data actually lives
  behind — a single URL or an array of them; auto-sync waits until the tab is on ANY of them (matched by host +
  path prefix + hash-route prefix) instead of firing on the first token it sees. Fixes ING being "too eager" — it
  no longer requests movements/statements until the PFM product view (`…/pfm/#producto/<session-uuid>`) is open.
  Inert on sources that don't declare it (fully backward-compatible).

## [0.9.2] — 2026-07-27

### Fixed
- **Sending stored documents no longer needlessly opens the source.** When you send already-saved documents to a
  destination (e.g. 6 Trade Republic statements → Cuéntamo, with the files already in Dropbox), Habeas now reads
  each file back from a retrievable store it was delivered to (Dropbox/WebDAV/S3) and only opens the source site as
  a last resort — for files that aren't stored anywhere. The general rule: touch the source only when the file/info
  isn't already in the archive or a store. (“Re-download from site” still fetches fresh on purpose.)

### Fixed
- **A sub-invoice no longer inherits its parent's total.** `api.list.expand` gained a `drop` list — parent fields a
  sub-element must not inherit — so a sub-invoice with no own amount stays empty instead of showing the whole
  month's total (Pepephone).

### Fixed
- **The Archive's “Refresh” now shows progress.** It reported page-by-page for paginated sources but sat silent for
  a single-call source (e.g. Pepephone lists years of invoices in one request) and during the store write — looking
  frozen on a long refresh. It now shows the phase — “Listing …”, per-page counts, then “Saving N documents …” — so a
  long refresh visibly advances instead of jumping straight from start to finish.

### Added
- **`api.list.expand`** — expand each list item into its sub-array elements (one document, and one PDF, per
  sub-element), inheriting the parent's fields. Lets a monthly invoice made of several sub-invoices download all of
  them (Pepephone: a month's line + device sub-invoices).

### Added
- **Time-windowed list ranges can be sent as Unix epoch** (`api.list.range.format: "epoch"` / `"epochMs"`), for
  APIs that take `start`/`end` as epoch seconds/ms rather than ISO dates (Pepephone's `/v1/invoice?start&end`).

### Added
- **Edit an http sink's category filter after creation** (`ui/options.js`). A sink's `accepts.categories` could
  only be set when creating it; a stale/leftover filter (e.g. one that excludes `investment`) then silently
  blocked whole categories on every delivery, with no way to fix it but recreating the destination. Each http
  sink card now has an **Edit filter** button: adjust the accepted categories or leave it blank to accept
  everything (schemas preserved).

### Fixed
- **Investment/broker trades now display meaningfully.** A `recordType: "trade"` document used to show as its
  category (“Banking”) with no amount. It now shows the **traded product** (stock/fund name, else ticker/ISIN),
  the **money invested or divested** (the trade's net/gross settlement, signed by side — buy out, sell/dividend
  in), and the **number of shares** — on the card and in the drawer (which also lists operation, unit price, gross
  and ISIN). Same in the popup document list. Shared, unit-tested display helpers (`lib/recdisplay.js`).

### Changed
- **The recorder is now built into Settings (no new tab, no iframe).** *Record & contribute* renders the whole
  record-mode flow — record a site → map fields → test → save → send to the team — natively in the section, one
  consistent interface with the contributions tracker below it. Re-record and the team's guided-capture requests
  open there too. (The recorder markup + logic is shared with the standalone author page via one module.)

- **Settings: the “Advanced” section is now “Record & contribute”**, holding the record-mode flow (capture a
  site's session → build a source) plus the tracker for recordings you've contributed. Writing/importing a
  service definition from JSON stays in **Services** (“Create / import a service definition”), since that isn't a
  contribution. Recording lives with contributing; using and defining services lives in Services.

### Added
- **“Sync all” is now configurable — membership + order.** Settings → Automatic sync: pick which sources the
  on-demand “Sync all” sweep runs (a per-source checkbox) and reorder them by drag'n'drop or the ↑/↓ arrows. The
  sweep used to fire every enabled source in config order; now it runs exactly the opted-in ones, in your chosen
  order. Both settings live on the source, so they sync to your other browsers with the rest of the config.

## [0.9.1] — 2026-07-27

### Changed
- Reworded the credentials-vault help: it syncs the credentials of the external sites you send data to (HTTP
  destination tokens/headers, S3/WebDAV/Dropbox keys, email-provider API keys) — not specifically a consumer-app token.

## [0.9.0] — 2026-07-26

### Added
- **Portable credentials vault — reuse your destinations across browsers.** Settings → Storage → *Credentials vault*:
  set a passphrase to sync your destinations' credentials (a Cuéntamo/Tiquetera exporter token, HTTP-sink headers,
  cloud-storage keys) across devices. They're encrypted under the passphrase (PBKDF2 → AES-GCM) and only the
  ciphertext is written to the canonical store — safe even on a cloud backend, useless without the passphrase. On
  another browser, enter the same passphrase once to restore them. In-session changes re-sync automatically; the
  passphrase is never persisted (the derived key lives only in memory-only `storage.session`). The bank session token
  is never included (rule #3). The vault travels with the store when you move it.

### Fixed
- **Cookie reset works again when syncing from the Archive.** A `resetCookies` source (WiZink corrupts its own
  cookies) is repaired by wiping them + reopening a clean login on an auth failure — the popup did this but the
  Archive's refresh didn't, so a WiZink login could get stuck. The Archive now runs the same recovery.

## [0.8.6] — 2026-07-25

### Fixed
- **WiZink card movements no longer duplicate.** Their internal id was `account|period|POSITION|date|amount`, and the
  positional index shifted every time a new movement appeared (or a charge moved from the unbilled month to a
  statement), so the same movement re-listed under a fresh id and piled up. They're now keyed by a **stable natural
  key** (`account|date|amount|description`) with a per-import ordinal for genuinely-identical same-day repeats — so
  re-lists and the unbilled→billed transition dedupe. `list.idOverride` templates can now reference `{group.*}`, so a
  grouped source keys movements per account. (Existing duplicates already stored must be cleared once from the
  canonical-store inspector; the fix prevents new ones.)

## [0.8.5] — 2026-07-25

### Changed
- **Cross-origin sources fetch only in-page, by default.** The ING fix is now general: any source whose API host
  differs from its site host (`api.x.com` vs `x.com` — almost all of them) is treated as page-context-only, because a
  direct service-worker fetch always carries the extension's Origin and a WAF/edge (Akamai/Cloudflare/…) rejects it
  with a bare 401. Such a source is fetched through its open site tab; with a live session but no tab it reports the
  new **`notab`** state ("open the site"), and a **Sync all** sweep escalates by opening the tab and retrying in-page —
  no per-source flag needed. A verified CORS-open API opts out with `auth.swFetchOk` (set on Carrefour's apigee) to
  keep unattended/headless fetches; `auth.pageOnly` still forces it on. Replaces the ING-specific 0.8.4 flag.

## [0.8.4] — 2026-07-25

### Fixed
- **A WAF-fronted source (ING) no longer 401s in auto-sync.** Its API sits behind an Akamai edge that validates the
  request Origin; a replay run from the extension service worker carries the wrong Origin and the edge answers a bare
  "401 Authorization Required". Such a source is now marked `auth.pageOnly` and is fetched **only** through its open
  site tab (matching the SPA's Origin) — never via a cross-origin service-worker fetch, and it no longer falls back to
  one. With no site tab open it reports "session needed" (open the site) instead of looping on 401.

### Changed
- **Auto-sync backs off after repeated failures.** A source whose auto-run keeps failing (e.g. a bank session the
  server rejects with 401) no longer retries on every token capture — the first failure still retries at once, but
  each further consecutive failure doubles a per-source cooldown (2 min → … → capped at 2 h). Stops a failing
  source from flooding the activity log. A completed run clears the backoff.

## [0.8.3] — 2026-07-25

### Added
- **A synced config auto-installs its marketplace sources** (`lib/configsync.js`). When a config snapshot from
  another device is applied, any community source it uses but this machine doesn't have is installed from the
  catalog (best-effort; only entries this build can run by `minVersion`), so a source configured elsewhere works
  here without a manual marketplace install. Logged as a `config-sync` activity entry.

## [0.8.2] — 2026-07-25

### Added
- **Cross-device config: the canonical store carries your setup** (`lib/configsync.js`, `lib/store*.js`,
  `background.js`). A store MOVE to a new backend also carries the config snapshot (without clobbering a newer one
  already there). A copy of your configuration — datasources (account allow-list, output selection, schedule),
  destinations (WITHOUT secrets — only `secret://` refs), and auto-sync routes — is written into the store next to
  the documents as a reserved `_config` blob. A cloud-backed store (Drive/Dropbox/folder/…) then carries it to
  another machine, where on startup a NEWER snapshot is merged in (newest-wins per entry, local-only kept) so
  everything works as configured. Secrets are never synced — a new device re-authenticates its destinations. The
  reserved blob is hidden from the source listing (never rendered or orphan-pruned).
- **Sinks can filter by document TYPE, not just category** (`sinks/format.js`, `ui/sinkform.js`). `sink.accepts`
  gained a `schemas` axis (`transaction`/`invoice`/`receipt`/`investment`), so a destination meant for transactions
  is no longer offered — or sent — invoice-only sources. The http-sink form takes an "Accepts types" field; the
  offer filters (popup, Archive) and per-output send selection honor it (AND across whichever axes are set; an
  explicit `accepts.sources` id still overrides).

### Fixed
- **Re-enabling or updating a source no longer wipes its per-source settings** (`ui/options.js`). `upsert` REPLACES
  a datasource entry, so enabling a source or installing a source update (from Mis contribuciones / the marketplace)
  reset the saved account allow-list (`groups`/`groupLabels`), output selection and schedule to defaults. Both call
  sites now merge with the existing entry (like the site-authorize path already did), preserving what the user set.

### Removed
- **The "Open the saved ones" bulk button in the Archive selection bar** (`ui/archive.js`). It opened up to 12
  selected documents' files in new browser tabs at once — tab-spam that silently did nothing for any selected doc
  not delivered to a readable destination. Opening/previewing a saved file stays a per-document action in its
  drawer, where it belongs.

## [0.8.1] — 2026-07-24

### Fixed
- **A source-switch race can no longer cross-contaminate the canonical store** (`runtime/lister.js`,
  `ui/archive.js`). Fast-switching sources mid-operation could hand the list-into-store core a mismatched
  datasource/adapter pair, writing one source's items under another's store id (seen as `pepeenergy-es:movimientos`
  — PepeEnergy's id with Raisin's stream). `listSourceInto` now refuses a pair whose `ds.adapter` ≠ `adapter.id`,
  and the Archive resolves each entry's datasource by its own base rather than the live `CUR` (which a switch flips
  mid-await) — so a concurrent misclick can't bleed one source's documents into another.

## [0.8.0] — 2026-07-24

### Fixed
- **Archive-only external send respects the account selection** (`background.js` `runExternalStoreSend`). The
  canonical store holds records from every account ever collected, but a `collect fromStore` (with no specific
  `group`) delivered ALL of them — ignoring the user's saved account allow-list (`ds.groupLabels`), the one
  `list-groups` and source collection already honor. It now filters store records to the selected accounts
  (records with no group, e.g. an integrated statement, still pass), so a consumer's "re-send whole archive"
  no longer leaks movements from accounts the user didn't pick.

### Added
- **Grouped sources persist `groupFields` so `{group.*}` resolves off the store** (`sinks/format.js`,
  `runtime/inventory.js`). A grouped source (bank accounts, energy contracts) whose `pdf`/`detail` path uses a
  `{group.*}` token silently dropped the artifact when the document was re-downloaded from the Archive — the
  store-loaded row has no transient `_group`. The record now carries the group's scalar fields (only when a
  `{group.*}` token is actually used, so other records stay byte-identical), and both `tmplResolvable` and
  `fillDocTmpl` fall back to them — so `{group.contract}`-style PDFs work from the Archive, not just a fresh list.
- **`itemsPath` flatten marker `a[].b`** (`runtime/inventory.js`). A list nested one-per-group — each element of
  array `a` holding a sub-array `b` — is flattened into a single item list with `itemsPath: "a[].b"` (e.g.
  PepeEnergy's `periods[].invoices`). Non-array/absent elements are skipped; recurses for deeper nesting. A plain
  path or a `key[field=value]` selector is unaffected.
- **`endOfMonth` date transform for `from:html` rows** (`runtime/inventory.js`). A rows field can carry
  `endOfMonth: true` — the extracted value denotes a month and the emitted date is that month's **last day**
  (e.g. a source whose invoice emission date is the last day of the month shown). Handles `MM/YYYY`,
  `DD/MM/YYYY`, `YYYY-MM[-DD]` and "mes [de] año" (case-insensitive). Applied in `extractField`.

### Fixed
- **Archive cards resolve "PDF?" after a save/re-download** (`ui/archive.js`). Documents already delivered (so
  the send skipped them and recorded no formats this run) kept showing an unconfirmed "PDF?" badge until a manual
  format scan. After a save / re-download to a retrievable destination (Dropbox/folder/WebDAV/S3), the archive now
  auto-runs the format scan for any still-pending cards (metadata probe, no re-download), so the badges go solid
  on their own.
- **"Learn from a web page": pick between several tables on one page** (`runtime/infer.js`, `runtime/inventory.js`).
  A page with two tables produced a single candidate (the biggest), so the author couldn't choose the other one.
  The HTML inference now emits one candidate PER table (and the author UI's list dropdown / value-search already
  select among them), each scoped to its table's class via a new `rows.within` so a sibling table's rows don't
  bleed into the chosen one at extraction time.
- **Unknown-category errors list the allowed catalog + suggest the nearest** (`adapters/validate.js`). Instead of
  pointing to a doc, the validator now shows every allowed category inline and suggests the closest valid one
  (e.g. "toll" → "did you mean: tolls?").
- **"Learn from a web page" now works on data-in-the-HTML sites (SSR / `<div>` card grids)** (`content/bridge.js`,
  `runtime/infer.js`). Record mode captured the page's own HTML only when it contained `<table>/<li>/<article>`
  tags, so a portal that lays its rows out as `<div>` cards (e.g. Pagatelia) produced zero samples — nothing to
  learn from. The capture gate now also fires on a repeated row/card **class** (div/span grids), and the inference
  gained a repeated-block path: when there's no `<table>`, it finds the per-row class, scores candidates by
  closeness to the visible-date count + per-row completeness (so an inner column class doesn't win), and drafts a
  `row`-based `from:'html'` list the runtime's `parseHtmlItems` consumes as-is.
- **Re-downloading a synthetic monthly statement (e.g. ING's integrated extract) now fetches its PDF**
  (`runtime/inventory.js`). The statement's PDF URL is templated by `{year}`/`{month}`, which live on the transient
  synthetic list item — gone once the doc is loaded from the archive. Without `keepRaw` they couldn't be recovered,
  so the artifact was silently dropped ("no document for this item") and nothing downloaded. The period tokens
  (`{year}`/`{month}`/`{period}`/`{fromDate}`/`{toDate}`) are now derived from the stored record's date in both the
  resolvability check and the URL fill, so a store re-download rebuilds the statement URL — no re-listing needed.
- **A statement/invoice with no fetched file is no longer called "a movement"** (`ui/archive.js`). The archive
  drawer showed "This is a movement — no separate file to open" for any delivered document without an openable
  file — including an integrated bank statement whose PDF simply wasn't fetched (e.g. the source's session failed
  at send time). It now distinguishes a document-producing stream (statement/invoice) from a genuinely record-only
  movement: the former says its file isn't available here yet and to re-sync, only the latter says "it's a movement".

### Changed
- **Archive format badges reflect what a document actually has** (`ui/archive.js`, `ui/archive.html`). A document
  no longer shows a solid PDF/XLS badge just because its stream *could* produce that format. A **solid** badge now
  means the file is confirmed present (recorded at send time or by a format scan); an unconfirmed potential format
  shows faint as **"PDF?"/"XLS?"** with a tooltip, and resolves to solid or disappears once you scan formats. So a
  saved document never claims a file it may not have.

### Added
- **Email destination — one email per batch with the files attached** (`sinks/email.js`, wired through
  `sinks/sinks.js`, `ui/sinkform.js`, `ui/options.*`, `ui/archive.js`). A new `email` sink sends the documents of
  a send batch as attachments (one document → one email; several sent together → one email with all of them) plus
  the normalized-records manifest. MV3 has no raw SMTP, so it drives a provider's HTTP send API with the **user's
  own API key** (stored encrypted, like the S3/WebDAV/Dropbox sinks) — data goes straight from the browser to the
  provider, nothing through Habeas. Providers: **Resend, Postmark, Brevo, SMTP2GO, Mailgun** (HTTP JSON/multipart)
  and **Amazon SES** (SigV4 + raw MIME). SW-runnable, so it works with automatic mode. Only user-creatable in
  Settings — never proposable by a site (external-hooks still allow only an origin-bound `http` sink).
- **Auth-failure diagnostics show when the replayed token was captured** (`background.js` `saveAuth`,
  `runtime/inventory.js`). Captured auth headers now carry a per-path timestamp; a 401/403 appends `[captured
  N min ago]` to the raw details. A token captured well before a fresh login is proof the new session wasn't
  re-captured for that endpoint (vs. a freshly-captured token still being rejected, which points elsewhere). Also
  the `[auth <form>]` tag now always shows (previously hidden when the form was `jwt`).
- **Auth-failure diagnostics record the replayed authorization's shape** (`lib/pagefetch.js`, `runtime/inventory.js`,
  `background.js`, `ui/activity.js`). Beyond the JWT's expiry, a 401/403 now records the *form* of the authorization
  header we sent — `jwt` / `bearer-nonjwt` / `basic` / `none` (never the value). When no real user JWT went out, the
  log says "no valid access token went out — open <source> so a fresh token is captured" (distinct from an expiry),
  and the raw details end with `[auth <form>]`. Pinpoints a 401 caused by the wrong/empty token being replayed
  rather than a genuine session problem.
- **Auth errors distinguish an expired saved token from an ended session** (`runtime/inventory.js`, `background.js`,
  `ui/activity.js`). The runtime already decodes the replayed JWT's `exp`; a 401/403 now reports whether that token
  was expired or still valid. The log says the right thing: an expired short-lived bank token (while your login is
  still active) → "saved access had expired, open <source> to refresh"; a 401 with a *valid* token → "rejected
  though the token was valid — likely a temporary block or missing session detail, not an expired login". So a
  puzzling 401 no longer gets mislabeled as "your session expired".
- **Activity log errors are readable and actionable** (`ui/activity.js`, `ui/activity.html`, `runtime/inventory.js`,
  `background.js`). A failed list/groups request now carries structured fields (HTTP status, operation, request
  URL), so the log shows a plain-language message, the exact
  endpoint that failed (`list · host/path · 401`), and actions: **Sign in to <source>** (opens the source site to
  re-capture the session) and **Technical details** (the raw response, on demand) — instead of dumping the raw
  401 HTML page. Consecutive identical errors collapse into one ×N row, and the source id no longer breaks
  character-by-character (the message column was starving it).
- **Update community sources from the Services list** (`ui/options.js`, reuses `registry/client.js`). Settings
  now checks the community catalog (best-effort, offline-safe) and flags each installed source that has a newer,
  compatible version with an "update available" pill and an **Update** button — plus a banner with **Update all**.
  No need to open the marketplace to stay current.
- **Services cards redesigned for non-technical users** (`ui/options.js`, `ui/theme.css`). Each card leads with
  the essentials (name, trust badge, categories, one Activate/Deactivate button); the technical id + version and
  the power-user actions (Edit JSON / Export / Share / Delete) are tucked behind a collapsible **Advanced options**
  disclosure — nothing removed. Also fixes ids/versions being broken mid-word by the global code wrap.
- **Destinations that also back the archive are flagged as such** (`ui/options.js`). A cloud archive backend
  (Dropbox/WebDAV/S3) reuses one of your configured destinations as its transport, so the same connection showed
  up in both *Where they’re kept* and *Destinations* with no hint they were the same thing. That destination now
  carries an "also your archive" badge (with an explaining tooltip), so it no longer reads as a duplicate.
- **Settings home shows destinations + explains archive vs. destinations** (`ui/options.html`, `ui/options.js`).
  The overview grid gained a *Destinations* card (count + jump-to), and a new "Archive vs. destinations" block
  spells out the difference accurately: the archive is your single **catalog of records** (the data of each
  document, filled automatically on list — not the original files), while destinations are **where the actual
  document files are sent** (Download → your computer; a folder/cloud → kept there). Corrects an earlier draft of
  this copy that wrongly implied the files themselves live in the archive. The two cards are styled as an
  informational callout (ℹ️ eyebrow, dashed/accented tint) so they read as an explainer, not as another of the
  four actionable overview cards.
- **A dedicated "Destinations" section in Settings** (`ui/options.html`, `ui/options.js`). The configured
  destinations (sinks) moved out of *Advanced* into their own left-rail section, laid out as one card per
  destination — a type icon, the friendly name, its type/id/URL, and inline Rename / Set-default / Remove
  (plus Connect / Change-folder where relevant). The add-a-destination form now also takes an optional name up
  front. *Advanced* keeps only "Create your own sources" and "My contributions".
- **The authorize screen lets you edit the proposed destination name** (`ui/authorize.html`, `ui/authorize.js`).
  The name a site proposes (or its host, as the default) is now shown in an editable field on the consent screen,
  so you can rename the destination before granting it — the value you leave there becomes the destination’s
  visible name (blank falls back to the site’s host).
- **Site-created destinations get a friendly name too** (`lib/exthooks.js`, `ui/authorize.js`). When a site
  proposes its own http destination, it may now include a display name (untrusted → sanitized + length-capped);
  otherwise the destination is auto-named after the site’s host (e.g. "tiquetera.app") instead of showing a bare
  "ext-…" id. The authorize screen shows the name being granted; the origin id stays visible in Settings.
- **Destinations can have a friendly, visible name** (`ui/sinkform.js`, `ui/options.js`). Sinks were shown by
  their bare id everywhere; the add-a-destination form now has an optional name field, existing destinations get
  a Rename button, and the name (falling back to the id) is used in the destinations list, the auto-sync
  checkboxes, the scheduler and the store picker.
- **Auto-sync to MULTIPLE destinations per source** (`ui/options.js`, `background.js`). Automatic mode was one
  destination per source; now each source shows a checkbox per compatible service and you can enable several at
  once — a source fans out to every checked destination on login-capture and on the periodic sweep (the
  canonical archive is written on every delivery, so it stays in sync too). The sweep collects ALL of a
  source's auto-route sinks (was: only the last one).
- **External `revoke-grant` hook** (`background.js`, `extbridge.js`): a consumer may revoke its OWN grant
  (pure scope reduction, no consent screen; origin-bound as always). The user's source/sink config in Habeas
  stays — only the origin's capability goes. Documented in `consumers/external-hooks.md`.
- **External `collect` gains archive-only sync** (`background.js`, `{ fromStore: true }`): deliver the NEW
  stored documents (per-route ledger) straight from the canonical store without contacting the source — no
  tab, no session, no login. `group` narrows to one account via the cached enumeration's record label; per-item
  files come along only if a site tab is already open (`sendStoredDocs` `noOpen`). Awaited: replies
  `status:'done'` with `sent`/`found` counts (found 0 = nothing new in the archive) or `status:'error'`, so the
  consumer can surface the outcome. Lets a consumer offer "sync from archive" next to "go to the source".
- **External `list-groups` caches the enumeration** (`ds.groupsCache`): once a live enumeration succeeds it is
  persisted and served on every later call (`cached: true`, no bank contact, no tab); `{ refresh: true }`
  forces a fresh in-session enumeration. Each group now carries `label` — the exact `record.group` label
  delivered on records. Documented in `consumers/external-hooks.md`.

### Changed
- **External hooks: loopback sinks may be plain `http://`** (`lib/exthooks.js` `sinkIsOriginBound`). Sinks on
  `localhost`, `*.localhost` or `127.x.x.x` no longer require https — mirroring the browsers' *potentially
  trustworthy origin* rule (loopback traffic never leaves the machine) — so a consumer app can develop the whole
  propose → consent → collect → deliver flow against a plain-http local dev server. Origin-binding is unchanged
  (only a page served on localhost can propose a localhost sink); every non-loopback host keeps the strict https
  requirement. Docs updated (`docs/INTEGRATION.md`, `consumers/external-hooks.md`).

### Added
- **JSON per-document detail extraction** (`runtime/inventory.js` `extractDetailFields`). `api.detail` can now set
  `json: true` (+ optional `root`) so a JSON detail endpoint is mapped via dotted get()-paths and `items:{path,
  fields}` — previously detail field extraction was HTML-only. Lets PayPal enrich each transaction from
  `/myaccount/activities/details/inline/{id}` with the numeric gross/net/**fee** amounts, **line items** (what was
  bought), invoice id and expanded counterparty (email, is-business). Schema (`schema/adapter.schema.json`) gains
  `detail.json`/`detail.root` and a JSON `items` shape. Covered by `test/detail-json.test.mjs`.

### Added
- **Format existence checked by metadata (no download)** (`lib/retrieve.js`, `sinks/*`). The format scan (lazy on
  detail-open, and the full/auto passes) now probes each format with a metadata/HEAD call — Dropbox
  `get_metadata`, S3/WebDAV `HEAD`, folder `getFileHandle` — via `retrieveDelivered(… {existsOnly:true})`, so a
  document that HAS a format is no longer downloaded just to confirm it exists.
- **Lazy format scan on opening a document detail** (`ui/archive.js`). The first time a delivered
  document's detail drawer opens, its file formats are probed + recorded in the background; if it turns out to
  lack a format (no invoice PDF), that button disappears and the drawer re-renders — so formats self-correct as
  you browse, no explicit scan needed.
- **Automatic, unattended archive maintenance from cloud destinations** (`background.js`
  `runAutoMaintenance`). Version-gated (`MAINT_VER`): once, at startup, for every enabled source with a readable
  destination (Dropbox/WebDAV/S3/Drive/folder), it recovers the real data (dates, amounts, details) already
  written to that destination back into the archive — the same as the manual “Recover data from destination”,
  but with no user action. Throttled + keep-alive; resumes next startup if cut short; never re-downloads from a
  source.
- **“Formats pending” notice in the Archive** (`ui/archive.js`). The per-document format scan probes the
  destination and isn’t auto-run, so when delivered documents haven’t had their formats checked the source view
  shows a notice with a one-click “Scan file formats”.
- **“Scan file formats” — backfill which formats each delivered document actually has** (`ui/archive.js`).
  A source refresh-menu action probes the destination for each document’s formats and records them
  (`rememberDocMeta.exts`), so already-stored documents get the same per-document button hiding as new ones
  (an old order with no invoice PDF stops offering its button). Skips documents whose formats are already known;
  shows progress and can be stopped.
- **Per-document format buttons — hide a format a document doesn't have** (`lib/state.js`, `background.js`,
  `ui/popup.js`, `ui/archive.js`). Delivery now records, per document, which artifact extensions were actually
  produced (`rememberDocMeta` gains `exts`), so the Archive only shows the PDF button for orders that really have
  an invoice — an old Amazon order past invoice retention no longer offers a PDF preview at all (rather than
  failing when clicked). Older documents with no recorded exts still show every format (backward-compatible).

### Fixed
- **Delivery marking is now positive-confirmation per record** (`background.js` `ackAccepted`, both flush
  paths). An http consumer that replies `accepted: [id…]` gets ONLY those docs marked in the delivery ledger —
  records the consumer refused (e.g. an account not mapped yet on its side) stay undelivered and retry on the
  next sync, instead of being lost forever behind a blanket 2xx. Sinks that don't reply with `accepted` (file
  sinks, older consumers) keep the old contract (no throw = whole batch confirmed). External `collect
  fromStore` additionally accepts `force: true` — re-send the whole archive ignoring the ledger (the recovery
  path; safe with a deduping consumer) — and reports `rejected`. Documented in `consumers/external-hooks.md`.
- **Grants no longer stack duplicates** (`lib/grants.js` `addGrant`): every approval of the same (origin,
  source) proposal appended another grant, so a consumer ended up with N identical connections. `addGrant`
  now enforces the documented "one grant per (origin, route)" rule (and one `list-sources` capability grant
  per origin): a fresh approval replaces the previous grant.
- **Approving an external proposal no longer wipes the datasource's saved state** (`ui/authorize.js`). The
  datasource `upsert` replaced the whole object, destroying the user's account selection
  (`ds.groups`/`groupLabels`), brand pinning and groups cache when a consumer connection was approved. It now
  merges over the existing datasource.
- **External collect / list-groups reuse the source's open tab instead of stacking a new one per call**
  (`background.js` `collectForGrant` / `listGroupsForGrant`, via `pagefetch.js#findSiteTab`, now exported).
  Every sync opened a fresh tab on the source site — on a single-session bank (ING) the second tab shows a
  login screen (and can drop the live session), and the page-context fetch could then pick the wrong tab. An
  existing site tab is now reused (surfaced only when the user must log in); a tab is created only if none is
  open.
- **A re-proposal without `sink.headers` keeps the already-paired credential** (`ui/authorize.js`). A consumer
  only ever sees its pairing token once, so it cannot re-send it when connecting a second source; the sink
  `upsert` then silently wiped the stored `headersRef`. Absence of `headers` now means "don't change it" — the
  existing `headersRef`/`headers` are carried over; sending `headers` again still rotates the credential. Stops
  consumers minting a fresh pairing token per connection. Documented in `consumers/external-hooks.md`.
- **`status` no longer lists the `list-sources` capability grant** (`background.js` `extStatus`). It has no
  source/sink, so consumers rendered it as a phantom connection with an empty source name. Route grants only.
- **External `list-groups` now works for streamed sources (ING) and serves the saved account selection
  without a login** (`background.js` `listGroupsForGrant`). The hook only looked at the adapter's top-level
  `api.groups`, but a streamed source (ING) declares groups per stream — so a consumer always got `groups: []`
  and could never offer the account mapping. It now resolves every grouped stream (same rule as the popup's
  account picker, deduped by id) and, with no live session, returns the user's saved picker selection
  (`ds.groups`/`ds.groupLabels`) as `status:'ok', cached:true` instead of forcing an interactive login. Live
  listings are filtered to the user's account allow-list (excluded accounts are never revealed to the origin),
  and one stream failing to enumerate no longer kills the rest. Documented in `consumers/external-hooks.md`.
- **The `list-sources` consent screen no longer shows empty rows** (`ui/authorize.html`). The source /
  destination / scope rows are hidden for a `list-sources` request (there is nothing to show), but the
  `hidden` attribute was defeated by the `.kv { display:grid }` author rule — a `[hidden]{display:none
  !important}` override makes it effective.
- **Source tab is surfaced ONLY when a user-initiated run FAILS on auth** (`lib/pagefetch.js`, `background.js`).
  The 401→foreground behavior no longer fires on every 401 (that jumped Chrome to a tab during background
  syncs, and even on a transient token-race 401 that recovers). Now the tab comes to the front only when a
  MANUAL save / external collect ends in a hard 401/403 failure — i.e. the session really expired and needs a
  re-login.
  in-page request comes back 401 (the session/CSRF token is not usable yet — e.g. PayPal before its SPA has
  minted the token, or an expired session), the source's tab is surfaced once so the user can see it and log
  in / let the SPA re-authenticate, instead of the operation just failing silently.
- **PDF preview no longer downloads the JSON detail when a doc has no PDF** (`ui/archive.js` `previewFile`). The
  Archive preview fetched the requested format but fell back to any other delivered ext — so previewing the PDF
  of an order with no invoice (e.g. an old Amazon order past retention) returned the JSON detail, which the
  viewer then downloaded. Preview now retrieves EXACTLY the requested format (`retrieveDelivered … {only:true}`)
  and shows "preview unavailable" instead.
- **Order-total extraction: grand total (any currency) instead of a subtotal / nothing** (`runtime/inventory.js`
  `normalizeAmount`, `sinks/format.js` `adoptDetailMeta`, `sources/amazon.json`). The generic Amazon total regex
  matched `Total:` literally — but the grand-total row reads `Total (I.V.A. Incluido): US$9.99` on a
  Spanish-language amazon.com, so nothing (or a pre-tax subtotal) was captured; and `normalizeAmount` only
  stripped `€`, leaving `US$9.99` an un-parsed string that then defaulted to EUR. Now: the regex anchors to the
  LAST bold total row's amount span (grand total, any label), `normalizeAmount` is locale-agnostic (parses both
  `1.234,56 €` and `US$1,234.56`, strips any currency symbol/prefix), and the detail also reports its currency
  which `adoptDetailMeta` adopts (via `curOf`) so a non-EUR order isn't mislabelled. Verified against real
  captured amazon.es (€) + amazon.com (US$) order-details. Covered by `test/detail-json.test.mjs`.
- **Brand source instances open the source's orders page, not the domain root** (`lib/pagefetch.js`
  `siteBaseUrl`). A brand (multi-TLD) instance opened `https://www.<domain>/` (the homepage), ignoring the
  source's `openUrl`, so the SPA/locale context the list fetch needs was never established — e.g. the generic
  Amazon source found NO orders on a Spanish-language amazon.com (which redirects order pages to `/-/es/`)
  while amazon.es worked. Now it opens the `openUrl` PATH on the pinned domain
  (`amazon.com/gp/css/order-history`). The generic `amazon` source gains an `openUrl`; its `minVersion` is
  bumped to 0.7.0.9 so only builds with the fix install it. Covered by `test/brandhost.test.mjs`.

### Added
- **Brand sources: one source across a brand's TLDs (dynamic host)** (`adapters/validate.js`, `lib/pagefetch.js`,
  `background.js`, `runtime/lister.js`). A source can declare `domains: ["amazon.es","amazon.com","amazon.de",…]`
  — several country TLDs of the SAME brand, one adapter. Its `api.host` is resolved at runtime to whichever brand
  domain the user's tab is on, and the in-session fetch runs in that tab (its own cookies). Safe by construction:
  cookie-mode only, so the browser isolates each domain's session — one country's session can never be replayed
  to another (no off-site consent needed, unlike `crossDomainHosts`). The security guard (`checkHosts`) allows
  the declared brand set; a non-brand host is still rejected. Enables a single generic Amazon (etc.) instead of
  one source per country. Covered by `test/adapters.test.mjs`. An **unattended scheduled run** (no tab to infer
  the domain from) honours a per-datasource pinned country (`ds.brandDomain`): it opens that country's site and
  uses it as the host, chosen with a **country picker** (🌍) in the Archive source view (brand sources only).
- **Generic Amazon source (beta) — one source for every Amazon country** (`sources/amazon.json`). A multi-TLD
  generalization of the verified `amazon-es`: the your-orders SPA structure (data-component regions, order-card
  ids, invoice popover, item prices, and the internal payment JSON keys) is identical across locales, so only a
  few text labels differ — matched with a multi-language regex alternation (Total/Gesamt/Totale…,
  Refunded/Reembolsado/Erstattet…) plus a currency capture that takes a symbol before or after the amount.
  Verified for Spain, beta elsewhere; testers in other countries confirm the total label/currency, date parsing
  and refund words (open items in the source `notes`). `domains` covers 18 Amazon TLDs.
- **Country instances — a brand source installed once per country, each fully independent** (`lib/instances.js`,
  `lib/store.js` callers, `background.js`, `runtime/lister.js`, `lib/pagefetch.js`, `ui/archive.js`, `ui/popup.js`,
  `ui/options.js`). A user with amazon.es AND amazon.com installs the SAME source as two instances (datasources
  `amazon` + `amazon@amazon.com`), each with its **own archive, delivery ledger and schedule** — so their
  documents never mix and one can be automatic while the other is manual. The canonical-store / ledger identity
  moved from the adapter id to the **datasource id** (`storeIdOf`); existing single-country installs keep the bare
  id, so nothing migrates. The 🌍 picker in the Archive now **manages the instance set** (add/remove a country);
  each instance node shows its TLD, and the auto-sync + scheduler lists them separately (Amazon (ES) / Amazon
  (COM)). A pinned instance always targets its own country — even interactively on another Amazon tab it won't
  write one country's data into another's store. Records are still tagged with `record.country`. The earlier
  "several countries under one datasource" shape (`ds.brandDomains`) auto-migrates to instances on startup.
  The 🌍 country picker is a standard centred modal, so a long TLD list scrolls cleanly instead of clipping.
  Covered by `test/instances.test.mjs` + `test/brandhost.test.mjs`.
- **Experimental (beta) sources can be published and tested** (`registry`, `ui/marketplace.*`, sources catalog).
  A source drafted but not yet verified against a real account (e.g. DeGiro, derived from woob's endpoint map)
  can now ship flagged `beta: true` instead of being hidden — otherwise nobody with the account could ever test
  it. The catalog carries the flag (`build-index.mjs`), and the marketplace shows beta sources with an
  "experimental" pill, a toggle to hide them, and a confirm-on-install warning that they're unverified. First one
  in: **DeGiro** (`degiro`, beta), credited to woob's DeGiro module under AGPL.

### Changed
- **A source with a single category defaults to month grouping in the Archive** (`ui/archive.js`). Grouping by
  category made no sense when every document shares one category (Amazon is all `marketplace` → one giant
  bucket); those now open grouped by month. Multi-category sources (Carrefour: grocery/fuel/retail) still default
  to category.

## [0.7.0] — 2026-07-22

### Added
- **"Recover data from destination"** (`background.js`, `sinks/sinks.js`, `ui/archive.js`). A source whose
  listing exposes only a coarse stub (Amazon: a year, no amount) determined each document's real date **and
  amount and details** at download time, but a past build wrote them only to the delivered files + the
  destination's per-source manifest — not back to the store record. New Refresh-menu action reads that manifest
  (which carries the full delivered record) and write-throughs every **richer** record (a precise date, a real
  amount, return/refund/payment, or line items) **without re-fetching from the source** — recovering the whole
  record, not just the date; the store's shard layer then moves each document to its month shard.
  `readSinkRecords` now also reads Dropbox/WebDAV/S3 manifests. (Going forward, `adoptRealDate` already saves the
  real date to the store at download.) It reports **live progress** — reading the manifest, then a
  `recovered N/total` counter as it write-throughs in chunks — and patches the open Archive's cards as each
  chunk lands.
- **Group-header checkboxes + long-press to select in the Archive** (`ui/archive.js`, `ui/archive.html`). In
  selection mode each month/category/store header shows a checkbox that selects or deselects that whole group at
  once (with an on / partial / none state that tracks individual toggles). And **long-pressing any document**
  enters selection mode and pre-selects it (touch-friendly; the "Select" button still works).
- **The Archive paints from a local cache on open** (`ui/archive.js`). Basic index metadata — the existing
  sources, each source's document count + last date, and its accounts (groups) — is cached in `storage.local`
  (`habeas:archive-cache`) and rendered instantly on open, so the Archive is never blank/throbbing while a
  (possibly cloud) store is read. It then reconciles against the store and hydrates live counts in the
  background, refreshing the cache. `buildIndex` seeds counts from the cache too (known sources show real numbers,
  no throbber); `accountsOf` falls back to the cached accounts so the account tree shows instantly on open.
- **Inline document preview in the Archive** (`ui/archive.js`, `ui/archive.html`). Previewable delivered files
  (PDF, HTML, images) now open in an overlay inside the Archive — a 👁 Preview action in the document drawer —
  instead of a separate tab. It fetches the file's blob from its destination via the same `retrieveDelivered`
  the full-tab viewer uses (PDF/HTML in an iframe, images in an `<img>`), with "Open in a tab" and Esc-to-close.
  Non-previewable types (Excel, JSON…) still open in the full-tab viewer.
- **Live per-document progress in the Archive + a Stop button** (`background.js`, `ui/archive.js`,
  `ui/archive.html`). Save/Send/Re-download now stream each document to the Archive view as it downloads: the
  background emits a `habeas:doc-progress` signal per document (the real date/amount as it's fetched, then a
  "saved" flip after delivery), and the open Archive patches just that card — the view fills in as work runs, not
  only at the end. A red **Detener** button appears while an operation is in flight and aborts it cleanly (a global
  `AbortController` + `habeas:stop`, threaded through `runRoute`/`sendStoredDocs`/`listInventory` and Sync-all).
  The status line now shows a live `N/total · name` counter for long sources and mirrors its text into the
  element title, so a truncated message is readable in full on hover.

- **The document drawer shows the order breakdown** (`ui/archive.js`, `lib/detailview.js`, `lib/retrieve.js`).
  Opening a document in the Archive now fetches its stored JSON detail (the `data` artifact saved next to the
  file — e.g. an Amazon order's line items, unit prices, payment method + last4, return/refund) back from a
  readable destination and renders it: a line-item table plus payment/return/refund rows. Fetched on demand, so
  the full breakdown shows even though the compact store record only keeps date/total — nothing has to be
  re-downloaded. New pure `lib/detailview.js#detailView` (unit-tested); `retrieveDelivered` gained an `only`
  option to fetch just the JSON (no wasteful PDF fallback). No-ops silently for sources with no JSON detail.

### Fixed
- **Opening a big source in the Archive is fast again + renders progressively** (`lib/store/sharded.js`,
  `ui/archive.js`). Month-sharding made loading a source with years of history slow — `loadSource` read its
  dozens of shards **sequentially** (one cloud round-trip each). Shards are now read **concurrently** (bounded
  fan-out of 8). And the document list renders **progressively**: the newest few month/category groups paint
  immediately, then more append as a sentinel scrolls into view (IntersectionObserver), instead of building
  thousands of cards up front and showing them all at once.
- **Long operations retry instead of failing when the service worker is recycled** (`ui/archive.js`,
  `background.js`). MV3 recycles the background service worker mid-operation, closing the message channel before
  the response arrives ("A listener indicated an asynchronous response by returning true, but the message channel
  closed before a response was received"). Save/Send/Recover-data/Sync-all now **re-send the message a few times**
  on that transient error (showing "Connection dropped — retrying (n/total)…") — safe because a fresh attempt
  aborts any lingering prior one and resumes from the per-chunk delivery ledger. Plus a **keep-alive heartbeat**
  (a periodic extension-API call while an op runs) resets the worker's idle timer so it's recycled far less often.
- **Cloud store writes/reads from the background actually work now (root cause of several store bugs)**
  (`lib/store.js`). `makeBackend` resolved non-`local` backends with a dynamic `import()`, which is **disallowed
  in an MV3 service worker** ("import() is disallowed on ServiceWorkerGlobalScope"). So every canonical-store
  operation from the background — `recordDelivered` write-through on download, `listSources`, the new date
  reconcile — silently failed for a Dropbox/Drive/WebDAV/S3 store. This is why a download never wrote the real
  date back to the store, and why the store looked unlistable from the service worker. All backends are now
  imported **statically**.
- **The "Stop" button only shows while something is running** (`ui/archive.html`). The `.abar button` rule set
  `display:inline-flex`, which overrode the `hidden` attribute, so the red Stop button was always visible. Added
  the `.abar button[hidden]{display:none}` override (same pattern already used for menus/overlays).
- **Amazon documents no longer all land dateless in the store** (`background.js`, `lib/store/sharded.js`). Amazon
  exposes only a YEAR in its listing; the real date rides the per-document JSON detail. That detail is only
  fetched when the SINK accepts the `data` artifact, so a PDF-only destination left every record year-only — and
  the month-sharded store then bucketed them all as `_undated`. Now (1) the real date is adopted for the store
  independently of delivery (`adoptRealDate` fetches the detail just for the date when it's still year-only), (2)
  a year-only date buckets by **year** (a year is a date), not `_undated`, and (3) `appendItems` **moves** a
  document to its month shard once its date becomes precise, dropping the stale copy from the coarser (year /
  `_undated`) shard — no duplicates. **`loadSource` also self-heals**: entries an older build left in the wrong
  shard (e.g. a whole Amazon history dumped in `_undated`) are re-split into the right shards the next time the
  Archive is opened. Covered by `test/sharded-store.test.mjs`.
- **Large downloads checkpoint incrementally — no more "500 downloaded, metadata lost"** (`background.js`). A
  long download (`runRoute` Save / Sync-all, `sendStoredDocs` Send/Re-download) used to fetch every document,
  then write the files + delivery ledger + canonical-store records **once at the very end** — so any interruption
  (Stop, the service worker recycling, the browser closing, a failed final write) lost the whole batch's
  metadata. It now flushes every 25 documents (files + ledger + store records), so an interruption loses at most
  the in-flight chunk; already-checkpointed documents are durable. `writeToSink`/`recordDelivered`/`markDelivered`
  all read-merge-write, so repeated flushes accumulate safely. The ephemeral `download` (ZIP) sink stays
  single-shot (one flush = one ZIP). Covered by `test/checkpoint.test.mjs`.
- **Preview renders the file instead of downloading it** (`ui/archive.js`, `ui/docview.js`). A sink hands the
  file back as `application/octet-stream` (Dropbox's download endpoint sets that Content-Type), so the preview
  `<iframe>`/`<img>` downloaded the blob rather than showing it. Both viewers now re-wrap the retrieved blob with
  the MIME its extension implies (`application/pdf`, `text/html`, `image/*`) before the object URL, so HTML and
  images render inline. **PDFs**: a `blob:` PDF inside an `<iframe>` on an MV3 extension page is still downloaded
  by Chrome (and MV3 forbids `blob:` in `object-src`, so a plugin `<embed>` isn't allowed) — so the full-tab
  viewer now renders a PDF via a **top-level navigation** of its tab, which Chrome's built-in viewer handles
  reliably. "Open in a tab" from the Archive preview is the dependable PDF path.
- **Sending/re-downloading hand-picked documents works with a cloud-backed archive** (`background.js`,
  `ui/archive.js`, `ui/popup.js`). The Archive's Send/Re-download passed only document ids, and the background then
  re-read the canonical store to find them — but a **Dropbox/folder-backed archive isn't listable from the service
  worker** the way it is from a page (`listSources()` returned nothing there), so every send said "nothing sent".
  The Archive now passes the picked documents' **records** (which the page already read) to the background, which
  just fetches files + delivers — no store re-read. Also: `acceptsDoc` reads `doc.category`, so the built doc now
  copies `category` up (with a fallback to the source's default) — a category-filtered sink no longer rejects
  everything (also fixed in the popup's `docsFromStore`). Covered by `test/format.test.mjs`.
- **The real document date is now saved to the Archive on download** (`sinks/format.js`, `background.js`,
  `ui/popup.js`). Sources whose list only exposes a year (Amazon) carry the real date in a JSON detail fetched at
  download time; the popup's send adopted it but the Archive's Save (`runRoute`) and Send (`sendStoredDocs`) did
  not — so Amazon documents were stored as `YYYY-01-01`. Extracted the adoption into a shared
  `format.js#adoptDetailMeta(d, arts)` and applied it in all three download paths, so the record, file names, the
  canonical store, and the docMeta overlay all get the real date. (Use Save → "Re-download from site" to fix
  already-stored documents.) Covered by `test/format.test.mjs`.
- **Source cards in the Archive index stack name + count again** (`ui/archive.html`). `.sc-m` was an inline span,
  so a source's name and its "N documents · date" ran together on one line; it's now a flex column.
- **Orphan sources are hidden and auto-cleaned** (`ui/archive.js`, `lib/store.js`). Store keys left behind by a
  removed/renamed source (e.g. `raisin-es` → `raisin`) — a base with stored data but no installed adapter and no
  configured datasource — no longer render in the Archive, and their store data is auto-deleted on load (new
  `store.js#deleteSource`; the local backend removes the key, cloud backends empty it).

### Changed
- **The canonical store is now month-sharded per source, across every backend** (`lib/store/sharded.js`,
  `lib/store.js`, `lib/store/{local,folder}.js`, `sinks/{dropbox,drive,sinks}.js`). One ever-growing
  `<id>.json` per source became month shards — `<id>/<YYYY-MM>.json` (+ `_undated.json`) with a small
  `_meta.json` holding **only the source's own metadata** (no derived/cached data — the "Load from store" badge
  asks a cheap existence probe, `hasItems`, over the shard listing). Motivation: a source with thousands of
  documents (Amazon) had a large JSON that **every checkpoint rewrote in full** (O(n²) bandwidth — badly
  amplified by the new per-25-doc checkpointing). Now a write routes entries to their month shards and rewrites
  **only those** (a recent-orders sync touches one or two tiny files). A generic sharding layer sits over
  **semantic shard ops** (a `pathPrim` adapter maps them to files for the path backends), so all six backends
  adopt it — **local (IndexedDB), folder, Dropbox, WebDAV, S3, and Google Drive**. **Transparent**: `loadSource`
  reassembles the shards into the same `{ meta, items }` shape, so `format.js`, the Archive and consumers are
  untouched. A pre-shard single blob is **auto-reformatted into shards on load** (one-time; passive badge reads
  never write). Covered by `test/sharded-store.test.mjs` (+ updated backend round-trip tests).
- **Clearer document status labels: "Pending" / "Saved"** (`_locales`). The Archive card status "Only in your
  archive" vs "Saved" was confusing when your destination *is* your archive (e.g. Dropbox as both store and
  sink) — it read as two places when the real difference is **data vs file**: your archive holds the data
  (record), a destination holds the file. Renamed to **Pending** (we have the data; the file isn't saved yet)
  and **Saved** (the file is saved to your destination), with tooltips and the legend reworded to match.
- **Settings page reorganized around plain-language user journeys** (`ui/options.html`, `ui/options.js`). The dense
  6-tab admin layout is gone; Settings now has a left rail (like the Archive) with sections framed for a
  non-technical user: **Inicio** (a "your setup at a glance" overview + a first-run 1·2·3 checklist), **Servicios**
  (connect services to recover documents; source authoring tucked under "advanced"), **Dónde se guardan** (the
  canonical store — split out from Destinations so "your archive" and "sending copies" stop being conflated),
  **Automático** (auto-sync + scheduled deliveries merged), **Privacidad** (a "no passwords, in your session,
  open source" reassurance + the site-integration grants), and **Avanzado** (destinations/sinks + contributions).
  All the existing logic is reused unchanged — element ids preserved; only the IA, copy, navigation, and visual
  shell changed. New plain-language copy in en/es.

## [0.6.0] — 2026-07-21

### Added
- **First-run assistant for the canonical store** (`ui/archive.js`, `lib/storesetup.js`). While the store is still
  the default per-browser backend, the Archive index shows a small assistant that explains what "your archive" is,
  recommends keeping it in the cloud for multi-device access, and moves it there in one click. It can move the
  archive to **any** backend and reuses the existing tested primitives via a thin shared abstraction
  (`lib/storesetup.js` → `moveStoreTo` / `driveSignIn` / `putHandle`) — no new store logic. **Dropbox is the
  recommended cloud store** (Google Drive's app-scoped `drive.file` access is awkward for this); the assistant
  offers one-click move to any already-configured cloud sink (Dropbox / WebDAV / S3), Google Drive, a local folder
  (Chromium), or dismiss. **Any destination can be created from the assistant itself** — "Add another destination…"
  (and the Dropbox setup button) open the full add-a-sink form in a modal, then connect + move the archive there.
- **Shared add-a-destination form** (`ui/sinkform.js`). The per-type sink fields + build/connect logic were extracted
  from `options.js` into one module reused by both Settings and the first-run assistant — no duplication. The
  store-move core is covered by `test/store.test.mjs`.
- **Archive — per-source "Refresh"** (`ui/archive.js`, `background.js`). A ↻ Refresh button on each source lists
  every output and writes the new documents straight into the local store — no destination required. It reuses the
  auto/manual list pipeline (incremental: seeds known ids so a refresh only pulls what's new) and honors the same
  no-session / anti-bot-challenge contract (opens the site to sign in or solve the check, then the user retries).
  This makes the Archive self-sufficient: browse and pull fresh documents in place before deciding where to send.
  It's the Archive equivalent of the old "List documents". A **caret** on the button opens the two alternative
  modes the old UI had: **Update full history** (re-scan the whole history, not just the delta) and **Load from
  store** (re-read the local store with no network request).
- **Archive — send hand-picked documents** (`ui/archive.js`, `background.js` `habeas:send` → `sendStoredDocs`).
  Selection mode now offers "Send to <destination>" for every compatible sink: the chosen documents are delivered
  from the store (each record's manifest, plus its file re-fetched when the source can still produce it).
- **Archive — account management** (`ui/archive.js`). Grouped (bank) sources get an 👤 Accounts button that opens
  the account picker in place, so you choose which accounts a source tracks without the popup.
- **Archive — a complete source manager.** The index now lists every enabled, installed source, not only those
  with stored documents — so a freshly-installed source appears and can be Refreshed to pull its first documents.
- **Archive — "No account" bucket** (`ui/archive.js`). In a grouped source, documents with no associated account
  are reachable via a "No account" node in the account tree (they were hidden by the multi-account gate before).
- **Archive — "Re-download from site" for the selection**, as a caret next to the selection bar's "Send to
  <destination>" (mirrors the Save button's dropdown). Re-fetches the picked documents' files + details fresh
  from the site — `habeas:send` `force` → `sendStoredDocs` always opens the site tab — so, e.g., an Amazon
  document stored with the wrong date is regenerated with the real one.
- **Archive — select all / none** in selection mode, and a **Save → "Re-download from site"** dropdown that
  re-fetches and re-delivers even already-delivered documents (`habeas:deliver` `force` → `runRoute` delivers all
  listed docs, not just undelivered), mirroring the classic "Re-download from site" toggle.

### Changed
- **Archive Refresh calls the SAME list core as the classic "List documents"** (`runtime/lister.js`,
  `ui/archive.js`, `ui/popup.js`). The listing logic was extracted into one shared `listSourceInto(adapter, opts)`
  that both the popup's `onList` and the Archive's Refresh now call, running in the page (not a background
  reimplementation): saved account allow-list or the transient account picker (`pickGroup`), incremental unless a
  full re-scan, write-through to the store. This replaces the earlier background `habeas:list`/`listSourceIntoStore`
  parallel path (removed) that behaved differently and could list nothing. Covered by `test/lister.test.mjs`.
- **Popup launcher: Settings + status line left the header; sources sort by recency.** The header now holds only
  the brand and Sync-all; Settings moved to the footer and the status line sits below the hero. Source chips are
  ordered by most recent news first — the last activity-log entry that brought new documents, then any activity,
  then alphabetical (was arbitrary insertion order).
- **Popup is a pure launcher; Advanced tools + Activity log are their own tabs.** The popup now shows only the
  quick hero (a chip per source + "Open the Archive"), Sync-all, and links to Advanced tools / Settings — plus the
  last status message in the topbar (fed live from the background's `habeas:status`). The classic Sources/Documents
  UI moved out of the popup into its own page (`advanced.html`, driven by the existing `popup.js`), and the
  activity log into its own page (`activity.html`, grouped by day). A 🗒️ logs button opens the activity tab from
  the Archive and the Advanced-tools window (never from the popup). New `launcher.js` drives the slim popup.
- **Archive — multi-account sources wait for an account pick** (`ui/archive.js`). Selecting a bank/multi-account
  source no longer mixes every account's documents together; it shows a prompt to choose an account in the tree
  first, then lists that account's documents. Single-account sources are unaffected. The source-level controls
  (Refresh, Accounts) stay available on that prompt.

### Fixed
- **Archive Refresh/Save/Send now open the source tab when needed.** They used `resolveSiteFetch`, which returns
  null when no tab sits on the source's origin — so Refresh (and "Update full history") listed nothing and Save/Send
  couldn't fetch, while the old "List documents" worked because it used `ensureSiteFetch({open:true})`. Now Refresh
  (via the shared list core, run in the page) and the interactive `runRoute` open the site tab if none exists
  (`sendStoredDocs` opens it only when the delivery actually needs to fetch files), matching the old behavior: the
  page-context fetch inherits the session, and a signed-out user lands on the login page.
- **Refreshing/saving/sending one source no longer reloads the whole tree** (`ui/archive.js`). A single-source
  action used to call `buildIndex()` + `hydrateIndex()`, re-counting *every* source (throbbers flashing across the
  entire tree). A new `reloadCurrent()` recomputes only the current source's documents and its own tree count/date;
  the full re-hydrate stays reserved for Sync-all and reinstalls.
- **The toolbar button opens the floating popup again** (`manifest.json`, `background.js`). The `action` had lost
  its `default_popup`, and a `chrome.action.onClicked` listener was opening `popup.html` in a full tab instead.
  Restored `default_popup: src/ui/popup.html` and removed the listener — clicking Habeas shows the launcher popup.
- **`runRoute` sync status line had its placeholders swapped** (`background.js`) — the transient "…: N new synced"
  toast showed the count and source name in the wrong slots. Now renders `<source>: <N> new synced`.

### Fixed
- **An ungrouped source can label a row's account** (`sinks/format.js`). A flat list where each row *is* its own
  account (a deposit) can map a `group` field directly; `buildRecord` uses it when there's no grouped `_group`,
  so those rows no longer show a blank "Account". Ungrouped rows without a `group` field stay byte-identical.
- **Group (account) fields can be templates, so account names are readable.** `listGroups` mapped each account
  field with a plain path lookup, so a `groups.fields.name` template like `"Cuenta {product.bank.name}"` didn't
  resolve — the account picker and the "Account" column fell back to a raw id (`OMA_121_609_733_983`). It now
  resolves group fields through the same template engine as record fields (paths, templates, and the new
  `:num`/`:duration`/`:date` formats), so both show the readable name. Re-list a source to refresh already-stored
  labels.
- **List query params now resolve `{ctx.*}`** (`runtime/inventory.js#fetchList`). A captured context id belongs
  in a query filter, not only in the path — but `fetchList` only templated `{group.*}` + dates, so a param like
  `customer_id={ctx.customer_id}` was sent **literally** and the upstream rejected it (Raisin's `dbff`/`dbs`
  returned 403 on `depositos`/`ahorro`/`documentos`). Now list path + params run through `fillCtx` too (a no-op
  for any string without a `{ctx.*}` token). Regression-tested; the enhanced replay harness also flags any
  unresolved `{ctx.*}`/`{group.*}`/date template in a built request.
- **`pdf.params` are appended to the document fetch** (`runtime/inventory.js#fetchPdf`). The document URL was
  built from `pdf.path` only, ignoring `pdf.params` — so Raisin's `dds` document was fetched without the
  required `?preview=true`. Now the declared params (templated like the path) ride the document request.
- **Reinstalling a source now replaces every in-memory copy.** `saveSource`/`removeSource` bump a
  `habeas:sources-rev` signal, and the popup + archive listen for it and re-fetch `getAdapters()` (the
  background already re-synced on `habeas:sources`). Before, a page that had cached the adapter at load kept
  running the OLD definition after a reinstall — so a fixed source (e.g. a corrected query filter) appeared to
  have no effect until the page was reloaded. (This cost several rounds on Raisin.)
- **A problem report shows the version of the source that is ACTUALLY installed**, read from the stored adapter
  (`ui/options.js`), plus "(installed)" / "(NOT installed)". The earlier fallback to the thread's *offered*
  latest version masked "you're still running the old source" — the report read v0.8 while the running adapter
  was v0.7.
- **A guided re-recording reads clearly in the conversation.** The message that accompanies an attached
  recording is now a plain "📎 recording sent" note instead of echoing the team's instruction verbatim (which
  looked like a duplicate of the team's message).

### Fixed
- **Request-context reports never reveal a private id.** An earlier iteration showed a query value verbatim for
  an allowlist of "safe" param names — which leaked a private id when the value was e.g.
  `filter=customerId eq BAC_… & type eq TA_INTERNAL`, and the request path likewise showed account ids. Both the
  path and every query value now pass through id/PII redaction (`lib/diag.js#redactReqVal`): ids (`BAC_/TRA_`
  style, IBAN, email, JWT, long numerics) become `[id]`/`[iban]`/… while structure and enums stay readable
  (`filter=customerId eq [id] & type eq TA_INTERNAL`). The redacted structure is still enough to author from —
  a private id is always templated from captured context (`{ctx.*}`), never needed verbatim.

### Changed
- **The Archive tree drops the "Everything" root and the "All accounts" subnode** (`ui/archive.js`). Mixing
  documents across different sources isn't meaningful, so the tree is just the list of sources; a source node
  is itself its "all accounts" view (clicking it clears any account filter), and the account subtree lists only
  the real accounts. The brand returns to the source index.
- **The account picker enumerates every grouped stream of a source** (`ui/popup.js` + `ui/accountpicker.js`).
  A multi-product source keeps its accounts in several streams (Raisin: the current account in one, savings +
  deposits in another) — the picker used to show only the first stream's accounts. It now enumerates them all
  and merges by id, so every product appears. A single stream failing doesn't kill the picker.
- **The Archive loads progressively, with throbbers.** It used to load every source in full before painting
  anything ("takes forever"). Now it paints the source index instantly and **hydrates each source's count + last
  activity in the background** (a spinner on each card/rail node until its number arrives), yielding between
  sources so the page stays responsive. Opening a source shows a **loading spinner** immediately, and its
  documents render **group-by-group in batches** so even a source with thousands of documents paints
  progressively instead of freezing the tab.

### Added
- **`{i18n:key}` templating token — per-locale label words in a source** (`runtime/inventory.js`). A source can
  carry an `i18n` dictionary (`{ deposit: {en, es, de, …}, account: {…} }`) and a field/label template can
  reference `{i18n:deposit}`, resolved to the browser language (exact-locale → language → English → any). This
  lets a multi-market source translate a fixed word the API only returns as an enum — Raisin's product type now
  reads `Depósito`/`Deposit`/`Festgeld`/… per the user's language (markets en/es/de/fr/nl), composed with the
  browser-locale number and duration (`2,45% 6 meses` / `2.45% 6 months` / …).
- **`{locale}` templating token for multi-market sources** (`runtime/inventory.js`: `fillLocale`). A path or
  query param can carry `{locale}` (the browser locale, BCP-47, e.g. `es-ES`) or `{locale:lower}` (`es-es`), so
  one source serves every market a platform runs in when the API is shared and only the response-language param
  differs. (Raisin's `api2.weltsparen.de` backend is common across countries; the source is now `raisin`, not
  `raisin-es`, and its `locale` param follows the browser instead of a hardcoded `es-ES`.)
- **Browser-locale value formatting in field templates** (`runtime/inventory.js`: `fmtValue`). A field/label
  template can now format a value with `{path:num}` (a number in the UI locale — `2.45` → `2,45` in Spanish),
  `{path:pct}` (a fraction ×100), `{path:duration}` (`{period,units}` → `6 meses` / `1 año`, auto-pluralized via
  `Intl`), and `{path:date}` (ISO `YYYY-MM-DD`). Only a known format keyword after `:` is treated as a format, so
  plain dotted paths are unaffected. Lets a source read like the service's own UI — e.g. Raisin deposits now
  show `Depósito Banca Progetto 2,45% TAE 6 meses - 2024-03-22` and savings `Cuenta Nordax Bank AB publ`.
- **A list/account enumeration can span several endpoints** (`runtime/inventory.js`: `api.list.paths[]` and
  `api.groups.paths[]`). When a source's items live behind more than one URL — Raisin keeps deposits in BOTH
  `/dashboard/active` and `/dashboard/inactive` — the runtime fetches each and merges. Without it, inactive
  (cancelled/matured) deposits and all of their documents were silently missed. Validation accepts `paths[]` as
  an alternative to a single `path`; regression-tested.
- **Save to a destination from the Archive** (`archive.js` + a new `habeas:deliver` background message reusing
  `runRoute`). A source's document view now has a **"Save to …"** control listing the compatible software
  destinations (Drive / HTTP / WebDAV / S3 / Dropbox that accept the source); clicking it delivers every
  not-yet-saved document of that source to that destination through the full, tested pipeline (session → list
  new → fetch → write → ledger + store), respecting the account filter. Statuses on the cards update
  afterwards. Honest when there's no live session ("sign in to the source and try again") — no silent failure.
- **A redesigned popup landing** (`ui/popup.*`): a friendly **quick hero** at the top frames the popup as the
  fast lane to the visual Archive — a "$N sources in your archive" line, per-source chips that deep-link
  straight into that source in the Archive, and a prominent "Open full archive" button. Cheap: it reads only
  the store's source keys, so the popup stays snappy. The existing power controls are unchanged below it.
- **A visual document archive** (`ui/archive.html` / `archive.js`), opened from the popup's Documents tab
  ("Open full archive"). A full-tab, friendly view of everything recovered — the counterpart to the popup's
  quick "sync + see new". Left rail is a **source → account tree**; the root "Everything" is an **index of
  sources** (counts + last activity). A source opens its documents as **cards grouped by month** (banks, with a
  running net) or **by category / store** (everything else) — switchable — each card carrying a colour-coded
  category tile+icon, title, date, signed amount, and a saved/in-archive status. Clicking a card opens a
  **details drawer** with the record and clear actions: **open each delivered file** by destination (real, via
  `docview.html`), an honest note for record-only movements or not-yet-saved documents, and a raw view. A
  **selection mode** enables batch open. Wired entirely to the real canonical store, delivery ledger, account
  filter, and adapter metadata; nothing hardcoded. Reuses `theme.css` (palette + fonts), theme-aware, and is
  additive — the popup and options pages are unchanged. (First step of the UI redesign; popup quick-view and
  in-archive send come next.)
- **Group-request query params support `{ctx.*}` templating** (`runtime/inventory.js`) — a captured context id
  (e.g. a customerId) can be injected into a list filter, not just the path. A no-op for any param without a
  `{ctx.*}` token, so existing sources are unaffected.
- **Every problem report is stamped with the Habeas build + installed source version** (`ui/options.js`). The
  team section of a report now always opens with `Habeas <version> · source <id> v<source-version>` — sent even
  when there's no failure trace — so a result is never ambiguous about WHICH extension build and WHICH source
  version produced it (both shuffle a lot during authoring). Shown in the "See what's sent" preview too.
- **A report shows the actual request context — SPA vs our replay** (`lib/diag.js#pushReqCtx`/`formatReqCtx`,
  `background.js`). The webRequest observer already sees the FULL headers a request carried, including the
  browser-set `Origin`/`Referer`/`Cookie` the in-page sample hook drops — and it fires on BOTH the site's own
  request AND our replay fetch to the same URL. "Report a problem" now includes a **redacted** context line per
  observed request (header *names* only, host-level origin/referer, cookie *presence*, and the HTTP status), so
  the team can diff a **working request (HTTP 200)** against a **failing one (HTTP 401)** — "the SPA's
  `/accounts` carried a cookie + these headers; our 401'd one didn't." Each header is shown as
  **`name=valuefingerprint`** (a short, non-reversible FNV-1a hash of its value — sensitive headers
  `cookie`/`authorization` are never hashed), so two requests are diffed **value-by-value, not just by name**:
  a header that shares a name but differs in value (e.g. `sec-fetch-site: cross-site` vs `same-origin`) shows a
  different fingerprint. Each line also shows the **query string** (safe filter/paging/date param names verbatim
  — e.g. `filter=all` vs the SPA's real value — everything else hashed), the **raw header order** (a WAF can
  reject on order-fingerprint alone), and a **fingerprint of the whole `Authorization` value** (`token(… fp …)`)
  to confirm two requests carry a byte-identical token+scheme, not just the same `iat`. Each line also shows the
  sent bearer's
  **issuance timing** (`token(iat …, exp …)` — decoded from the JWT, ONLY the `iat`/`exp` timestamps, never the
  token or any identity claim), so a **rotated/revoked-but-unexpired** token is visible: the working request
  and our failing one carrying **different `iat`** proves we replayed a token one rotation behind the SPA's
  live one. Never stores header values, cookies, tokens, or query strings. (The instrumentation gap that a
  valid-token-still-rejected source like Raisin exposed: the difference was in things the recording couldn't
  show.)
- **A failed auth request says whether the token was expired.** The in-session page fetch decodes the SENT
  bearer's own claims (exp / iss — never the raw token), and the list/groups diagnostic appends its status,
  e.g. `[token EXPIRED 13min ago iss=auth.weltsparen.de]` or `[token valid 600s]`. So "Report a problem"
  answers "was the token stale?" from the report alone — no DevTools. (This is the gap that made a
  short-lived-token source like Raisin so hard to diagnose.)
- **Tokens are correlated in a recording, like ids** (`lib/redact.js`) — the same token value now gets the same
  `[jwt#N]` tag across a **sent `Authorization` header** and **client storage/memory** (kept in a separate map
  the orphan review never reveals, so a live token is never exposed). A sent bearer is redacted to its scheme +
  the tag (`Bearer [jwt#N]`) instead of dropped. So the team can see, from the redacted bundle alone, whether
  the API bearer is the same token as e.g. `localStorage.auth_token.access_token` — the exact question that
  cost several Raisin rounds — without anyone opening DevTools.
- **A recording surfaces where its tokens live** (`lib/redact.js#collectStorageTokens`) — the redacted handoff
  now includes `tokenLocations`: a safe map of client-storage paths that hold a JWT, tagged access / refresh /
  id (paths only, never a token value). So the team can wire `auth.tokenFromStorage` at the right field (e.g.
  `localStorage.auth_token.access_token`) from a non-technical contributor's recording alone — no DevTools.

### Changed
- **`auth.tokenFromStorage` can auto-detect the access token.** With no `field`, it parses the stored value
  and picks the ACCESS token from a token object (`{access_token, refresh_token, id_token}` or keycloak-js
  `{token, refreshToken, idToken}`) — requiring a real JWT and skipping id/refresh tokens, so a short-lived
  bearer is read FRESH on every request instead of a captured one that may have expired (Raisin's ~5-minute
  Keycloak token: "Jwt is expired").

### Added
- **`keep` item/group filter by field presence or id prefix** (`runtime/inventory.js`) — `keep` now also
  supports `present: true|false` (keep by whether a field exists) and `prefix` (keep items whose field starts
  with a string, or any of an array). For a list that mixes product kinds distinguished by a field's presence
  or an id namespace — e.g. routing Raisin's `OMA_…` flexible accounts and `FDA_…` fixed deposits to their own
  outputs. Unit-tested.
- **"Completed" handoff status** — a collaboration session that finished with a complete source is marked
  completed (shown as "✓ completed" in My contributions). Completed/published/declined/superseded sessions no
  longer count as "waiting for the team", so a finished collaboration drops out of the active queue.
- **Targeted capture requests** — the team can ask a contributor to record one specific thing, in plain
  language, without any technical back-and-forth. A capture request appears in the contribution conversation
  as a guided card ("The team needs one more recording" + the plain instruction); tapping it opens the
  recorder prefilled with the source site and the instruction, and — given an endpoint hint — the recorder
  lights up "✓ got what the team needs" the moment that request is captured, so a non-technical contributor
  knows they did it right before sending. **The guided recording attaches to the SAME handoff** (it lands in
  the existing conversation as a supplementary recording), instead of spawning a new, disconnected handoff.
  (Backend: a capture-request message + a handoff_recordings table, alongside the version messages.)
- **Rolling relative-date token** (`runtime/inventory.js#tmplDates`) — `{daysAgo:N}` resolves to the ISO date
  N days before today, for a request that caps itself to a rolling window (e.g. Raisin sends
  `date_from=today-90d` to stay inside its SCA-free window).

### Fixed
- **Superseded submissions no longer clutter My contributions.** When a contributor re-records and replaces
  an earlier submission, the old (superseded) one is now hidden from their inbox — the live submission
  represents it. (Completed/published stay visible so the contributor sees their finished sources.)
- **Contribution thread buttons work again after a source is attached.** "Start guided recording" (capture
  requests) and "See technical detail" were wired to their buttons before later `innerHTML` updates rebuilt
  the thread DOM, silently discarding the handlers whenever a source version was present. Both now use a
  single delegated handler on the thread container, which survives the rebuilds.
- **Record mode no longer lets analytics beacons crowd out the real API calls.** Third-party telemetry /
  consent / tag-manager / feature-flag traffic (Datadog RUM, LaunchDarkly, Usercentrics, Transifex, Exponea,
  Cookielaw, …) fires constantly and was filling the capped sample buffer, evicting the endpoints a source
  actually needs (a Raisin recording came back 72% Datadog noise, having lost the deposits list and several
  account details). Those hosts are now skipped at the page hook, and the sample buffer cap is raised
  (60 → 120) for a thorough multi-account/-document session.

## [0.5.0] — 2026-07-20

### Added
- **Computed-date FORMAT on document tokens** (`runtime/inventory.js#fillDocTmpl`) — a document endpoint value
  can now format a date field, e.g. `{date:DD/MM/YYYY}`, parsing ISO / `DD/MM/YYYY` / `YYYY/MM/DD`. Needed
  when the API wants a specific date shape but the stored/record date is normalized to ISO (a store
  re-download has no raw item, so `{date}` falls back to the ISO `record.date`).

### Fixed
- **"Report a problem" sends again, with a timestamp per line.** The richer multi-line diagnostic exceeded the
  server's message length limit (1000 chars) and the send failed silently; the handoff-message limit is raised
  (diagnostics are team-facing, not public comments) and a failed send now says so instead of doing nothing.
  Each failure line is prefixed with its timestamp.
- **"Report a problem" now captures every failed request, and names which one.** The diagnostic used to keep
  a single overwritten error (so only the first/last failure survived) and didn't say where it happened —
  and a failed document/PDF fetch during a manual send was swallowed silently, so it looked like "no
  document". Now each failure appends a structured entry (phase, output/stream, document, method + URL, HTTP
  status, message), so a report shows the team **all** the failures and exactly which request produced each
  (e.g. `output=extractos … POST …/generate-file → HTTP 500`). Still shown to the contributor only as a plain
  line, with the full trace behind "See what's sent".
- **Auto-sync never runs during a login, and waits for the session to settle.** A captured token no longer
  launches an auto-run immediately: it now waits a short settle window after the last capture (coalescing the
  burst of authenticated requests a freshly loaded dashboard fires into a single run). And a source with an
  observable bearer (a bank's rotating token) only auto-runs once that token has actually been captured — the
  robust "the user is logged in" signal, since the token does not exist until after login. Together these stop
  auto-sync from firing in the middle of a fragile bank login (which could disturb the sign-in), regardless of
  whether a page navigation or a capture triggered it.
- **The token observer stays off the login flow (declarative capture paths).** A source can now declare where
  its token lives — `auth.capturePaths` (an allowlist of path prefixes) / `auth.ignorePaths` (a denylist) — and
  the request-header observer's URL filter is scoped to exactly those paths. So for a bank whose token only
  appears in its authenticated area (e.g. `/dashboard/*`, after login), the observer never engages with the
  sensitive sign-in requests. This replaces a broad observer that watched every request on the site and could
  interfere with a Transmit-Security/anti-bot login. Capture is also gated to those paths in the in-page hook,
  so a token is only ever taken from the area the source declares. No tab reload.

### Changed
- **Version sends are part of the contribution conversation, with history** (Settings → My contributions):
  each build the team sends now appears **inline in the timeline** as a build card (service name + version +
  Install/Reinstall), in order, next to the accompanying note — instead of a single box pinned below that was
  overwritten on every new build. The newest build is highlighted "New version" until it is installed here;
  **previous builds stay visible and reinstallable** ("Previous version"), so the contributor can see and
  re-test current and earlier versions.
- **Clearer, less technical contribution conversation** (Settings → My contributions):
  - Messages render as separated bubbles sided by sender (team vs you) instead of a run-on list.
  - The source the team attached shows its version with an unmistakable state: a highlighted "New version"
    until that exact version has been installed here (then "This version installed", with a Reinstall button),
    so a collaborating contributor can tell at a glance whether the team built a new version.
  - **"Report a problem" is always available** (it no longer vanishes after one report), so the contributor
    can flag each new failure; each report sends the freshest technical trace.
  - **A contributor is no longer bombarded with technical detail.** A report shows them only a plain "it didn't
    work"; the raw diagnostic (server errors, header/param names) rides hidden for the team. For transparency
    it is not secret: a **"See what's sent"** button reveals the exact payload before sending, and each sent
    report keeps a "See technical detail" toggle.

### Fixed
- **External-hooks bridge now runs on `http://localhost` / `http://127.0.0.1` too** (was https-only), so a
  consumer app in local development can talk to Habeas — `list-sources` ("detect sources") never appeared
  because the bridge wasn't injected on a plain-http localhost page. (`propose-workflow`/`collect` still
  require an https sink under the origin-bound rule.)
- **`list-sources` consent dialog no longer gets stuck** — a per-origin re-prompt was locked out for 5
  minutes, so if the user closed the consent window without deciding, clicking "detect sources" again did
  nothing. It now suppresses a re-open only while the window is actually still open, and re-opens otherwise.
- **Accurate `[sent: …]` in list/groups error diagnostics** — the page-side fetch now reports the headers it
  ACTUALLY sent (including a `tokenFromStorage`-injected `authorization`), and the runtime's error uses them.
  Before, the diagnostic listed the headers the runtime passed BEFORE page-side injection, so it always read
  `[sent: accept]` and couldn't reveal whether the token actually rode the request.
- **Document-fetch failures are no longer swallowed silently** — a failed per-document fetch during delivery
  (and a stream that lists items but produces no document at all) now records the reason to the report
  diagnostic, so "Report a problem" surfaces WHY a statement/PDF didn't download instead of a bare "0 documents".

### Added
- **`auth.tokenFromStorage`** (`lib/pagefetch.js#makePageFetch`) — read the bearer FRESH from the page's
  `localStorage` on every request (`{key, field, scheme, header}`), for SPAs that keep and rotate the token
  there (WSO2/Akamai-fronted, e.g. Financiera ECI's `aphishi-lws_at.t`). Capturing the token from a seen
  request is fragile — it's absent after a browser restart, or if a listing runs before the SPA made an
  authenticated call — which surfaced as a `groups 401 "User data is empty"` even right after a fresh login.
  Reading it in the site tab is reliable and always current; a fresh token overrides any captured one.
- **Per-group templating of `api.pdf.headers`** (`runtime/inventory.js#fetchPdf`) — a document endpoint can now
  carry `{group.*}` in its headers (RAW, like `api.list.headers`, so a base64 value is not URL-encoded), for a
  per-document fetch that needs the account/card's own header (e.g. a statement PDF that requires the card's
  encrypted-PAN header, not just the list).
- **Capture-replay harness** (`scripts/replay-capture.mjs`) — runs an authored adapter's runtime against a
  handoff's captured samples and reports, per output, whether it lists + fetches documents. Catches requests
  the adapter builds that the SPA never made: a missing/wrong query param or POST body is a hard failure with
  the exact field named; a header the SPA also sent is a warning (a header can't be proven required from a
  capture); redaction artifacts (truncated arrays, redacted base64) are tolerated (the request is verified
  even when the bytes can't be). Run it before shipping a source so the contributor's live test is the final
  confirmation, not the debugging loop. `node scripts/replay-capture.mjs --handoff <id> [--source <file>]`.
- **Computed calendar-date tokens for request values** (`runtime/inventory.js#tmplDates`) — a path/param/body
  value can use `{today}`, `{monthStart}`, `{monthEnd}`, each with an optional `:FORMAT` (e.g.
  `{monthEnd:DD/MM/YYYY}`, default ISO). For SPAs that stamp the current billing/period date into a request
  (a statement list that wants `?date_bill=31/07/2026`). Local calendar, date-only, no timezone shift.

## [0.4.1] — 2026-07-17

### Added
- **`list-sources` external hook** — a website can ask which sources the user currently has enabled, so a
  consumer can offer the relevant ones instead of hardcoding source ids. Consent-gated per origin (a
  lightweight `list-sources` grant, no route; the first ask opens the consent screen and returns `pending`,
  then the approval is remembered so later calls are silent). Returns **public metadata only** (id, name,
  service, categories, `first-party`/`community` trust label), never accounts, routes, sinks, or data.
  Shown and revocable in Settings, Site integrations. See `consumers/external-hooks.md` (§D).

## [0.4.0] — 2026-07-17

### Added
- **Store migration resolves array-selector field paths** — the one-time canonical-store migration
  (`lib/migrate.js`) now backfills nested/selected raw values (`key[field=value].sub`) from `record.extra`,
  mirroring the runtime's field resolver, and no longer skips `[...]` paths. Its marker was bumped
  (`renormalize-2`) so already-stored records pick up newly-mapped nested fields **offline** — no re-sync.
- **Per-record source-version stamp in the canonical store** (`entry.srcVersion`) — every store entry now
  records the SOURCE (adapter) version that last built or re-normalized its record (store metadata, never
  inside the delivered `record`, so consumer manifests are unchanged). Written on every capture/delivery and
  by the store migration. Lets a future migration tell what normalization/scale each item carries (e.g. re-scale
  only records older than a version that changed a field's scaling) instead of blanket-trusting or re-deriving.
  Absent = unknown/legacy (treated as oldest). Documented in `docs/canonical-store.md`.
- **One-time canonical-store migration** (`lib/migrate.js`, run once on background startup) — re-normalizes
  already-stored records to the current schema so pre-existing data matches the new normalization: bank
  movements gain `balanceAfter`/`valueDate` (backfilled from `record.extra`, minor-unit scaled where the
  source is), and Trade Republic records stored as `transaction@1` are upgraded in place to `investment@2`.
  Offline and best-effort (rebuilds from the record + its `keepRaw` `extra`, no re-fetch), idempotent, and
  gated by a marker so it runs once. The store is the source of truth, so this IS the conversion; a re-list
  also re-normalizes re-fetchable items via last-write-wins. After converting, only **read/write** sink
  ledgers (the cumulative-manifest, overwrite-safe ones: local-folder/drive/dropbox/webdav/s3) are reset for
  the changed sources so the next Sync re-pushes the corrected records — ephemeral/one-way sinks (download,
  http) are deliberately left alone. Adds a small `normalize.map` recognized by the migration and the runtime.
  Scaling/normalization is applied **only** to fields pulled from raw `record.extra`; a field filled from a
  sibling record field (already normalized) is carried as-is, so a money field is never double-scaled.
- **Runtime support for `valueDate` / `balanceAfter` and a declarative value map** — `runtime/inventory.js`
  promotes a mapped `valueDate` (ISO-normalized) and `balanceAfter` (amount-normalized **and** minor-unit
  scaled like `amount`) to first-class record/canonical fields; `lib/normalize.js` gains a declarative
  `normalize.map` value map (`{ field: { from, map, default? } }`) so a source can map, e.g., a code to an
  enum without imperative code. (Which sources use these — and how — lives in each source's own definition.)
- **Broker schema `investment@2`** (`sinks/format.js`) — a richer investment record for the Cuéntamo data
  contract: a `recordType` `"trade"|"cash"` discriminator (inferred when absent), a structured
  `instrument{isin,ticker,mic,name,assetClass}`, `side` enum (buy/sell/dividend/split/transfer_in/
  transfer_out) and settlement breakdown (`grossAmount/commission/taxWithheld/netAmount/exchangeRate/
  assetClass/settlementAccount`) for trades, and a `kind` enum (interest/deposit/withdrawal/fee/tax/other)
  with `amount`/`description`/`account`/`direction` for cash movements. An unrecognized `side`/`kind` is
  kept verbatim. `investment@1` keeps its historical flat shape.
- **Bank canonical enrichment** (`lib/normalize.js#canonicalize`) — the uniform canonical `account` is now a
  **structured object** `{iban?,last4?,groupId?,currency?}` (derives `last4` from an IBAN / masked PAN and
  `groupId` from the source group; passes a pre-structured account through; falls back to the historical
  string when nothing can be derived). `valueDate`/`balanceAfter` are promoted from `record.extra` to
  first-class canonical fields when a bank source captures them, and `transaction@1` records now carry
  `account`/`valueDate`/`balanceAfter` when mapped (byte-identical when absent). Closes the Habeas-side gap
  in `consumers/cuentamo-data-contract.md` (§F).
- **Record mode captures realtime transports** — the in-session recorder now wraps `WebSocket` and
  `EventSource` (in learn mode only) and records the connect URL + a capped, chronological sample of sent
  (subscription) and received (data) frames into their own buffer. Recording was fetch/XHR-only, so
  `wss://` sources (Trade Republic-style) were **invisible** to it — a helper browsing such a site captured
  nothing usable. Now a plain browse session captures what a maintainer needs to author the transport, and
  the author panel reports the frame/socket count instead of "no requests". (First step toward making
  recording practical for non-technical helpers; auto-drafting realtime/mtop sources is still manual.)
- **Live recorder monitor** — while recording, the author panel now shows, in plain language and updated
  every ~2s, what the capture is seeing: documents found, data lists, realtime frames, which transport(s)
  detected, and whether it's ready to auto-draft here or needs a maintainer. A non-technical helper can
  tell it's working without pressing Analyze or understanding fields.
- **Capture classification** (`infer.js#summarizeCapture` + `findComponentGroups`) — the inference now
  recognizes **component-keyed lists** (sibling-key responses like mtop/DIDA `pc_om_list_order_*`, not just
  JSON arrays / HTML tables) and classifies the transport (HTTP / mtop / WebSocket / SSE), counting the
  user's data and honestly flagging signed/streamed sources as "needs a maintainer" rather than
  mis-drafting them.
- **PII-redacted recording handoff** (`lib/redact.js`) — a helper can share a recording with a maintainer
  without leaking personal data. The redactor keeps the STRUCTURE a maintainer needs (endpoint path
  templates, field names, response shapes, pagination params, transport) and replaces every VALUE with a
  type-classified placeholder (`[date]`, `[amount:EUR]`, `[id]`, `[email]`, `[iban]`, `[text]`, …); auth
  tokens, cookies, and page text are never included at all. The author panel's live monitor offers
  “Share recording (anonymized)” (with a “See what will be shared” preview) → downloads a redacted JSON
  bundle to send. Backed by a dedicated security test asserting no PII of any shape survives.
  - Handoff **keeps non-PII query-param values** (`redactParam`): filter/enum/date values an author needs
    for pagination (`paginationType=CLOSE`, `monthFilter=202506`, `from=2026-06-01`) are preserved, while
    ids, tokens, long numbers, emails, and multi-word values are still redacted.
  - Record mode now **captures document (PDF/Excel/CSV) downloads** via a learn-mode `webRequest` watcher
    — a PDF opened by a link/navigation/download bypasses the fetch/XHR hook (so recordings showed 0
    documents); the watcher records document-type responses on the recorded domain into the assets buffer.
- **Handoff collaboration workflow** — a helper can now **send a redacted recording to the Habeas team**
  (not just download it) and collaborate to turn it into a source. The author panel gains a “Send to the
  Habeas team” button + an optional credit handle; submissions are keyed by a **pseudonymous contributor
  id** (`lib/submitter.js`, no PII, no account). Backed by the `api.habeas.dev` handoff endpoints
  (reception, a two-way Q&A thread, status, and attribution) — see the api service.
  - **My contributions** inbox (Settings tab) — the return half of the loop: it polls the contributor's
    own submissions, shows each one's status, and opens the two-way conversation so they can answer the
    team's questions or re-record. An unread-reply badge appears on the tab.
  - **Marketplace attribution** — a source can carry a `contributors` handle list (in the adapter, carried
    into the catalog index); the marketplace card credits them (“🙌 Contributed by …”). Closes the loop:
    record → send → collaborate → published & credited.
  - **Correlation-preserving redaction** — an id VALUE now redacts to a stable `[id#N]` per distinct real
    value across the whole bundle, so a maintainer can trace that a path segment, a header, and a response
    field hold the SAME id (answering “where does this come from?” structurally, no questions, no value
    revealed). Personal values (names/IBANs/cards/emails/phones) are never correlated.
  - **System/operation codes preserved** — short numeric codes (≤4 digits, e.g. an operation-type code
    `0006`/`0019`, a center/department code) are kept verbatim since they identify the system, not the
    person; longer numbers (postcodes, accounts) are still redacted.
  - **Redacted JWT claims** — SPAs often build a path/query id from a claim in the session token, which
    made that id untraceable. The handoff now includes the JWT's decoded PAYLOAD claims (claim names +
    value-redacted, correlated) as `tokenClaims` — so a JWT-derived path id (e.g. `[id#9]`) is traced to
    its claim structurally (decoded from JWTs in both auth headers and response bodies — an SPA often reads
    an id from a JWT the login returns even when the bearer header is opaque). The raw token/signature are
    never included.
  - **Client-storage capture** — record mode now snapshots `localStorage`/`sessionStorage` (learn-mode
    only, debounced), included in the handoff **redacted + correlated**. SPAs stash session/entity ids
    there that never hit the network, so a path/query id can now be traced to the storage key it comes
    from. Values are redacted (JSON deep-redacted, JWTs decoded to claims); keys keep their names with
    id-runs redacted.
  - **Orphan-id review (ask-before-redact)** — an id that appears ONLY in requests and in no source
    (response / JWT claim / storage) can't be traced, so it blocks authoring. Before sending, the author
    panel now surfaces just those un-derivable ids (`findOrphans`) and lets the owner opt in to share the
    real value of the ones that are non-personal system/entity ids (`revealOrphans`) — everything else
    stays redacted. Only the handful of orphans are ever shown, never the hundreds of traceable ids.
  - A submission now carries the contributor's **browser locale** so the team knows which language to reply
    in (shown in the team list / record).
  - **One-click source install** — the team can attach the authored adapter JSON to a handoff (`POST
    /handoff/:id {sourceJson}`); the contributor's *My contributions* inbox then shows an **Install & test**
    button that installs + enables the source (consent + capture perms) with no manual JSON import. So a
    non-technical contributor can test what the team built.
  - **Knowing you have pending messages** — a background poll (every ~20 min + on startup) notifies the
    contributor when the Habeas team replies to one of their handoffs, and the popup shows a notice — no
    need to open Settings. Team side: the admin handoff list now flags `waitingForTeam` + `lastFrom`, so a
    maintainer sees at a glance which submissions need attention.
  - **One-click problem report** — when a List test fails, Habeas remembers the failure (status + the
    server's response snippet + which header NAMES were sent — never values); *My contributions* shows a
    **Report a problem** button that posts that diagnostic (scrubbed) to the team thread. A non-technical
    contributor can send back exactly what a maintainer needs to fix the source, with no DevTools.

- Runtime: **`paramSets` list pager** — replay a FIXED set of disjoint filter-views the SPA uses to load
  "all" (FECI's movements arrive as `monthFilter` N/A/S tabs, not pages) and UNION them, deduped. Derived
  straight from the recording (the exact param sets the app fetched — no guessing).
- Runtime: **per-group header templating** — `api.list.headers` values now resolve `{group.*}` (e.g. a
  card's own `eci-custom-encrypted-pan` header rides that card's movements list).

### Fixed
- **Canonical `account.last4` for grouped card sources** (`lib/normalize.js#acctObj`) — the last-4 is now taken,
  most-reliable first, from the IBAN → the group label's trailing 4 digits (the card number the user
  recognizes) → the account string's own digits. Cards whose `account` field is an opaque internal id, or is
  unmapped, previously produced a wrong or missing `last4`; now every bank/card source derives a correct
  structured `account` through the shared `canonicalize` path with no per-source change.
- Per-group header values are sent **verbatim** — `tmplGroup` URL-encoded the value (via `tid`),
  which corrupted a base64 header like a card's encrypted-PAN (`+`/`=` → `%2B`/`%3D` → server base64 error).
  Headers now use a raw templater.
- Author page no longer fails to load — a duplicate `esc` import (added with the orphan review) was a
  `SyntaxError` that broke the whole module.

## [0.3.0] — 2026-07-16

### Added
- **Download planner** — schedule recurring deliveries from a source to a destination. Versatile
  recurrence: every day; weekly on chosen weekdays; monthly on days-of-month; the nth (or last)
  weekday of the month; the nth (or last) business day (Mon–Fri) — all at a local `HH:MM`. Runs in
  the live browser session (never stores credentials): if not signed in when it fires, it opens the
  source tab + notifies, then retries every 15 min (up to 4×) before deferring to the next
  occurrence; a browser that was closed runs the missed schedule on next start (catch-up). Uses
  `chrome.alarms` (cross-browser). New **Planner** tab in Settings.
- **mtop transport** (`api.mtop`) — a reusable in-tab mechanism for Alibaba's `mtop` gateway (Taobao /
  Tmall / Lazada / 1688 / AliExpress…): reuses the app's own live **signed** request payload
  (`window.__habeas_mtop`, stashed by the page hook) + its `lib.mtop` signing — no hardcoded payload, no
  forged anti-bot signature. Items are read from the DIDA component response via `itemsFromKeys` (a key
  prefix, wildcard-tolerant to component-version bumps); pagination bumps the page field through the seed's
  nested stringified-JSON layers (`pagePath` with `~` markers); the seed is acquired **automatically** (nudge
  the tab — scroll + any "load more" — until the app fires its own signed request).
- Runtime: **mtop detail calls** (`api.detail.mtop` with an explicit `params` payload) and a **declarative
  receipt template** for `renderInvoiceHtml` (`api.detail.template`: title/meta/blocks/items/totals with
  `{dotted.path}` tokens resolved against the detail JSON) — a reusable HTML-invoice layer, data not code.
  The detail call is **locale-global**: params resolve from the user's own session in-page (`@seed:FIELD`
  reuses the app's own request locale, `@tz` the browser offset), dropping unresolved ones so the server
  falls back to the account default — no hardcoded country/language.

### Fixed
- `normalizeDate` handles `DD Mon, YYYY` (e.g. `15 jun, 2025`) — was shifting a day via the
  `Date()` fallback + UTC conversion.

## [0.2.0] — 2026-07-15

### Added
- **WebSocket transport** (`api.ws`, in-tab `makePageWs`) — the first non-HTTP source mechanism: run
  a `connect → sub → paginate → collect` loop inside the site tab so the session cookie rides the
  socket. Optional per-item detail phase.
- Runtime: async document **export job** (`api.pdf.job` — POST start → poll status → download) for
  documents a service generates on demand.
- `synthetic: "months"` now carries per-month `fromDate`/`toDate` bounds.

### Fixed
- Synthetic monthly documents (statements) are no longer marked as *existing* in **All documents**
  until actually delivered — phantom months (before the account opened) don't show a file anymore.

## [0.1.68] — 2026-07-15

### Added
- Runtime: **currency-aware minor-unit scaling** (`minorUnits`, per ISO 4217 exponent); the
  **`cursorFromItem`** pager (next cursor = the oldest row's field); **cookie-source header
  capture/replay** (`auth.replayHeaders` on `mode:cookie`); regex **field extraction**
  (`normalize.fields`, e.g. an ISIN out of an icon path); `api.pdf.poll` (async doc generation).

## [0.1.67] — 2026-07-15

### Added
- Runtime: token-only cookie policy (`auth.cookies:false`, avoids oversized-cookie HTTP 413); array
  `itemsPath` (first non-empty wins); cursor `nextIsUrl` / `stopPath` / `cursorParams`;
  `groups.derive` (split a packed field); session **keep-alive**; `keepRaw` store re-download.

### Dev tooling
- **PII/secret pre-commit guard** (`scripts/scan-pii.mjs` + hook) — blocks committing real account
  numbers, IBANs, live tokens, or raw capture dumps.

## [0.1.54] – [0.1.66] — Public beta — 2026-07-12 … 2026-07-14

Highlights (full detail in [`docs/CHANGELOG.md`](docs/CHANGELOG.md)):

- **Delivery destinations (sinks)**: download, local folder, **Google Drive**, **WebDAV**, **S3**
  (and S3-compatible), **Dropbox**, HTTP — with per-sink dedupe.
- **Automatic mode** (sync new docs on login) + **Sync all** (sweep every source), activity log,
  badge, notifications.
- **Grouped bank sources** + a persistent **per-account filter**; a cross-source **Documents
  browser** + a canonical-store inspector.
- **Declarative normalization** (counterparty extraction + a uniform `canonicalize` output) and
  `record.extra` (`keepRaw`); currency parsed from the amount itself.
- **Community sources system** LIVE: generalized declarative runtime, adapter loader + validator
  with the same-registrable-domain guard, **record mode** + visual mapper, and sharing (export/import
  + prefilled PR). External infra: the `habeas-dev/sources` catalog + the ratings/comments API.
- Published on the **Chrome Web Store** and **Firefox AMO**.

## [0.1.5] – [0.1.53] — Early development — 2026-07-03 … 2026-07-12

- Initial **Manifest V3** extension (Chrome + Firefox) and the **capture → inventory → sinks**
  pipeline. Full history in [`docs/CHANGELOG.md`](docs/CHANGELOG.md) and the git log.
