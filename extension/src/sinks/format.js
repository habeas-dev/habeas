// Shared formatting helpers used by every sink.
import { renderPath } from '../lib/naming.js';
import { canonicalize } from '../lib/normalize.js';
import { itemsFromDetail } from '../lib/orderitems.js';

export function pathFor(sink, d, opts, ext) {
  ext = ext || (opts && opts.ext) || 'pdf';
  const group = groupDir(d); // grouped source (bank account/card) → a subfolder under the service
  const tpl = sink.pathTemplate || ('{service}/' + (group ? '{group}/' : '') + '{yyyy}/{date}-{internalId}.{ext}');
  return renderPath(tpl, {
    service: (opts && opts.service) || 'documents',
    date: (d.date || '').slice(0, 10),
    internalId: d.internalId, ext, group,
  });
}
// A friendly label for a group (bank account / card): product name + last 4 (e.g. "WiZink Oro 8765").
// One source of truth, reused by the folder name, the normalized record, and the popup's Group column.
export function groupLabelOf(g) {
  if (!g) return '';
  const last4 = String(g.mask || g.iban || g.id || '').match(/(\d{4})\s*$/);
  return [g.name || g.alias, last4 ? last4[1] : ''].filter(Boolean).join(' ').trim() || String(g.id || g.accountNumber || '').slice(-8);
}
const groupDir = (d) => groupLabelOf(d && d._group);
// A mapped doc already carries its normalized record (built at inventory time, where the
// adapter is known). toRecord returns it; the legacy fallback keeps receipt shape for callers
// that pass a bare doc.
export function toRecord(d) {
  return d.record || buildRecord(d, null);
}

// Bake the REAL values learned by fetching a document's DETAIL at download time (date/amount/return status)
// into its normalized record, so the CANONICAL STORE carries the truth — not the list-time placeholder. Some
// sources (Amazon) only expose the year in their listing; the true date + total come from the order detail,
// which is fetched at delivery. Called at write-through so the store, and every consumer of it, sees reality.
export function bakeLearned(d) {
  const r = { ...(d.record || {}) };
  if (/^\d{4}-\d{2}-\d{2}/.test(d.date || '')) r.date = d.date;
  if (typeof d.total === 'number') r.total = d.total;
  if (d.returnStatus) r.returnStatus = d.returnStatus;
  if (Array.isArray(d.items)) r.items = d.items;
  return r;
}

// A source whose list HIDES/encrypts the real date + amount (Amazon exposes only a year in the list) carries
// them in a JSON DETAIL artifact fetched at download time. Adopt them onto the doc — only over a missing /
// year-only value — so the file names, the manifest record, AND the canonical store all get the real date, not
// "YYYY-01-01". Shared by the popup's send and the Archive's Save/Send so all download paths behave the same.
export async function adoptDetailMeta(d, arts) {
  for (const a of (arts || [])) {
    if (!a || a.ext !== 'json' || !a.blob) continue;
    try {
      const r = JSON.parse(await a.blob.text());
      if (/^\d{4}-\d{2}-\d{2}/.test(r.date || '')) { d.date = r.date; if (d.record) d.record.date = r.date; } // the detail is authoritative
      if (typeof r.total === 'number') { d.total = r.total; if (d.record) d.record.total = r.total; }        // a stale learned total must not stick (0 € charged ≠ order total)
      // Multi-currency sources (a generic Amazon billing US$/€/£/¥): the detail's amount string carries the
      // currency, but `total` is normalized to a bare number → adopt the currency the detail reported too, so a
      // non-EUR order isn't mislabelled EUR by the default. curOf maps a symbol/code; a bare ISO code is kept.
      if (r.currency) { const c = curOf(String(r.currency)) || (/^[A-Z]{3}$/.test(String(r.currency)) ? String(r.currency) : null); if (c) { d.currency = c; if (d.record) d.record.currency = c; } }
      if (r.returnStatus) { d.returnStatus = r.returnStatus; if (d.record) d.record.returnStatus = r.returnStatus; }
      const items = itemsFromDetail(r); // what was bought (lib/orderitems.js)
      if (items.length) { d.items = items; if (d.record) d.record.items = items; }
    } catch (e) { /* not JSON */ }
    break; // the first JSON detail wins
  }
}

// Schema-aware normalized record. `receipt@1` is byte-identical to the historical shape so
// existing manifests do not change. New schemas (invoice/transaction/investment) shape the
// same mapped doc differently. Currency defaults to EUR unless the adapter overrides it.
// Field keys the schemas already consume (directly OR into a nested object like issuer{name,address}, and a
// few intentionally-dropped ones). Everything ELSE an adapter maps is preserved under record.extra.
const RESERVED = new Set([
  'internalId', 'date', 'amount', 'total', 'currency', 'category', 'description', 'label', 'counterparty', 'party',
  'direction', 'type', 'number', 'group', 'storeName', 'storeAddress', 'issuer', 'issuerAddress', 'instrument',
  'isin', 'units', 'price', 'operation', 'location', 'card', 'source', 'account', 'pdfUrl', 'returnStatus',
  'refundTotal', 'paymentMethod', 'paymentLast4',
  // bank movement extras promoted to first-class canonical fields (transaction@1)
  'valueDate', 'balanceAfter', 'dateTime',
  // broker (investment@2) trade/cash fields
  'recordType', 'side', 'kind', 'ticker', 'mic', 'instrumentName', 'assetClass', 'grossAmount', 'commission',
  'taxWithheld', 'netAmount', 'exchangeRate', 'settlementAccount',
  // investment@2 cash, kind term_deposit: the deposit's terms
  'interestRate', 'rateKind', 'termMonths', 'maturityDate',
  // invoice@2 (received invoices: issuer as a party, billed period, tax breakdown, the account it came from)
  'issueDate', 'operationDate', 'periodStart', 'periodEnd', 'reverseCharge', 'corrected', 'recipientTaxId',
  'issuerName', 'issuerTaxId', 'issuerCountry', 'subtotal', 'taxes', 'correctsNumber', 'correctsDate',
  'accountId', 'accountLabel',
  // invoice@2 issued (self-billing): the flow and the platform as recipient {name,taxId,country,address}
  'flow', 'recipientName', 'recipientCountry', 'recipientAddress',
]);

export function buildRecord(d, adapter) {
  const schema = (adapter && adapter.schema) || 'receipt@1';
  const kind = String(schema).split('@')[0];
  const ver = Number(String(schema).split('@')[1]) || 1;
  // Currency, most-authoritative first: a symbol/ISO code embedded in the amount itself (e.g. Hover's
  // "$9.00" → USD), then a per-document currency the source mapped, then the adapter default, then EUR.
  // Never force EUR onto a source that bills in another currency.
  const amtField = d.total != null && d.total !== '' ? d.total : d.amount;
  const currency = curOf(amtField) || d.currency || (adapter && adapter.currency) || 'EUR';
  // `number` = the public receipt/invoice number the user sees (distinct from the internal
  // internalId). Added only when mapped, so receipt@1 stays byte-identical when absent.
  const withNumber = (r) => (d.number != null ? { ...r, number: d.number } : r);
  // `group` = the account/card a grouped source's row belongs to (e.g. "WiZink Oro 8765"). Persisted so a
  // row loaded from the store still shows its group (the transient _group enrichment is lost on round-trip).
  // Omitted when the source isn't grouped, so ungrouped records stay byte-identical.
  // Grouped source → the account label from _group. An UNGROUPED source can still give a row an account
  // name by mapping a `group` field directly (e.g. a deposit that IS its own account → "Depósito <bank>").
  const gl = d._group ? groupLabelOf(d._group) : (d.group != null && d.group !== '' ? String(d.group) : '');
  const withGroup = (r) => (gl ? { ...r, group: gl } : r);
  // `pdfUrl` = the absolute document URL for `pdf.urlField` sources (CaixaBank's statement `Url`), which
  // lives only on the raw list item. Persisting it lets a row loaded from the store (no `_raw`) still fetch
  // the PDF. Omitted otherwise, so records for non-urlField sources stay byte-identical.
  const uf = adapter && adapter.api && adapter.api.pdf && adapter.api.pdf.urlField;
  const pdfUrl = uf && d._raw ? uf.split('.').reduce((o, k) => (o == null ? o : o[k]), d._raw) : null;
  const withPdfUrl = (r) => (pdfUrl != null && pdfUrl !== '' ? { ...r, pdfUrl: String(pdfUrl) } : r);
  // `groupFields` = the group's (account/contract/…) SCALAR fields, persisted so a grouped source whose pdf/detail
  // path uses `{group.*}` can still build the URL when the row is re-downloaded from the store (no `_group`). Only
  // added when a `{group.*}` token is actually used, so records for other sources stay byte-identical.
  const usesGroupToken = (obj) => !!obj && JSON.stringify(obj).indexOf('{group.') >= 0;
  const needsGroupFields = usesGroupToken(adapter && adapter.api && adapter.api.pdf) || usesGroupToken(adapter && adapter.api && adapter.api.detail);
  const withGroupFields = (r) => {
    if (!needsGroupFields || !d._group || typeof d._group !== 'object') return r;
    const gf = {};
    for (const [k, v] of Object.entries(d._group)) if (k[0] !== '_' && (v == null || typeof v !== 'object')) gf[k] = v;
    return Object.keys(gf).length ? { ...r, groupFields: gf } : r;
  };
  // `extra` = any field the adapter mapped that the schema didn't already place in the record (e.g. a bank
  // movement's concept, balance, reference, issuer, "more info" from a detail fetch). Carried verbatim under
  // record.extra so no captured detail is lost. Keyed off "not already in r" so it's per-schema automatically;
  // sources that only map standard fields get no `extra` → records stay byte-identical. `label` is display-only.
  const withExtra = (r) => {
    const extra = {};
    for (const k of Object.keys((adapter && adapter.fields) || {})) {
      if (k[0] === '_' || RESERVED.has(k)) continue; // internal or already consumed by the schema
      if (d[k] != null && d[k] !== '') extra[k] = d[k];
    }
    // keepRaw: carry EVERY field from the raw list item that the schema didn't already place in the record,
    // so nothing at all is lost — a bank movement's issuer / reference / "more info" that the adapter didn't
    // explicitly map. Dedupes scalars already represented (date/type/amount) and the internalId's raw source.
    if (adapter && adapter.keepRaw && d._raw && typeof d._raw === 'object' && !Array.isArray(d._raw)) {
      const seen = new Set(Object.values(r).filter((v) => v != null && typeof v !== 'object'));
      for (const [k, v] of Object.entries(d._raw)) {
        if (k[0] === '_' || RESERVED.has(k) || k in extra) continue;
        if (v == null || v === '' || typeof v === 'function' || v === d.internalId) continue;
        if (typeof v !== 'object' && seen.has(v)) continue; // already in the record (e.g. transactionDate = date)
        extra[k] = v;
      }
    }
    return Object.keys(extra).length ? { ...r, extra } : r;
  };
  // `idStable: false` — the source has DECLARED that it regenerates its identifier on each sync and that no
  // natural key covers it (see `unstableId`). The consumer dedupes by internalId because that is what the
  // contract promises; where the promise cannot be kept, say so in the record itself so the consumer can
  // fall back to its own composite key instead of filing the same movement again on every pass. Omitted
  // entirely for every other source, so their records stay byte-identical.
  const unstable = !!(adapter && adapter.unstableId);
  const withIdStable = (r) => (unstable ? { ...r, idStable: false } : r);
  const done = (r) => withIdStable(withExtra(withGroupFields(withPdfUrl(withGroup(withNumber(r))))));
  if (kind === 'transaction') {
    const r = { internalId: d.internalId, date: d.date, amount: money(d.amount ?? d.total), currency, category: d.category, description: d.description ?? d.label ?? '', counterparty: d.counterparty ?? d.party ?? '', direction: d.direction ?? dirOf(d.amount ?? d.total), source: d.source, type: d.type };
    // Carry any extra per-movement data a card source captures (merchant city, card mask…) so nothing is lost.
    if (d.location != null && d.location !== '') r.location = d.location;
    if (d.card != null && d.card !== '') r.card = d.card;
    // A traded instrument's ISIN when the source has one (Trade Republic's timeline mixes transfers with
    // ETF/stock trades) — added only when present, so records without it stay byte-identical.
    if (d.isin != null && d.isin !== '') r.isin = d.isin;
    // Bank movement detail promoted to first-class fields for the canonical finance shape (Cuéntamo): the
    // account/card the row belongs to (structured downstream in canonicalize), and value date / running
    // balance when the source captures them. All added only when present, so records without them stay
    // byte-identical.
    if (d.account != null && d.account !== '') r.account = d.account;
    if (d.valueDate != null && d.valueDate !== '') r.valueDate = d.valueDate;
    if (d.dateTime != null && d.dateTime !== '') r.dateTime = d.dateTime; // full timestamp with offset (source timeZone)
    if (d.balanceAfter != null && d.balanceAfter !== '') r.balanceAfter = money(d.balanceAfter);
    return done(r);
  }
  if (kind === 'investment') {
    // investment@2 — broker trade/cash records (Cuéntamo broker contract): a `recordType` discriminator,
    // a structured `instrument`, and settlement breakdown (gross/commission/tax/net). investment@1 keeps
    // its historical flat shape.
    if (ver >= 2) return done(buildInvestment2(d, currency));
    return done({ internalId: d.internalId, date: d.date, instrument: d.instrument ?? d.label ?? '', isin: d.isin ?? '', units: num(d.units), price: money(d.price), amount: money(d.amount ?? d.total), currency, category: d.category, operation: d.operation ?? d.type, source: d.source });
  }
  if (kind === 'invoice' && ver >= 2) return withIdStable(withExtra(withPdfUrl(buildInvoice2(d, adapter, gl))));
  if (kind === 'invoice') {
    const r = { internalId: d.internalId, date: d.date, total: money(d.total), currency, category: d.category, issuer: { name: d.issuer ?? d.storeName ?? d.party ?? '', address: d.issuerAddress ?? d.storeAddress ?? '' }, number: d.number ?? d.internalId, source: d.source, type: d.type };
    // A human display label (e.g. "Extracto 2026-06-23") when the source provides one — carried so a
    // row loaded from the store shows it instead of the opaque internalId. Omitted when absent so
    // existing invoice records stay byte-identical.
    if (d.description != null && d.description !== '') r.description = d.description;
    return withIdStable(withExtra(withGroupFields(withPdfUrl(withGroup(r)))));
  }
  // receipt@1 (default) — unchanged shape (number appended only when present).
  return done({ internalId: d.internalId, date: d.date, total: money(d.total), currency, category: d.category, store: { name: d.storeName, address: d.storeAddress }, source: d.source, type: d.type });
}
function num(v) { if (v == null || v === '') return v; const n = Number(v); return Number.isFinite(n) ? n : v; }
// Parse a possibly currency-formatted amount into a Number: strips symbols/codes and normalizes the decimal
// separator (both "9.00" and "9,00", and grouped "1.234,56" / "1,234.56"). A clean number passes through
// unchanged (byte-identical); an unparseable value is kept as-is so nothing is silently lost.
function money(v) {
  if (v == null || v === '' || typeof v === 'number') return v;
  const s = String(v).replace(/[\u2212\u2013]/g, '-'); // a typographic minus is a minus
  // Accountants' negative: the whole amount in parentheses, with at most its currency beside it ("(12.50) USD").
  const inParens = /^[^\p{L}\d()]*\([^\p{L}\d()-]*\d[\d.,\s]*[^\p{L}\d()]*\)[^\p{L}\d()]*$/u.test(s.replace(/\b[A-Z]{3}\b/g, ''));
  let t = (inParens ? '-' : '') + s.replace(/[^\d.,-]/g, '');
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (t.includes(',')) t = /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : v;
}
// Currency code embedded in an amount string: an explicit ISO code wins, else a common symbol. null if none.
function curOf(v) {
  if (typeof v !== 'string') return null;
  const iso = v.match(/\b(USD|EUR|GBP|JPY|CHF|CAD|AUD|MXN|BRL|INR|SEK|NOK|DKK|PLN)\b/); if (iso) return iso[1];
  if (v.includes('€')) return 'EUR';
  if (v.includes('£')) return 'GBP';
  if (v.includes('¥')) return 'JPY';
  if (v.includes('$')) return 'USD';
  return null;
}
function dirOf(v) { const n = typeof v === 'number' ? v : Number(money(v)); return Number.isFinite(n) ? (n < 0 ? 'debit' : 'credit') : undefined; }

// investment@2 — a broker record is either a `trade` (buy/sell/dividend/split/transfer of an instrument) or a
// `cash` movement (interest/deposit/withdrawal/fee/tax on the settlement account). The discriminator is the
// adapter's `recordType`; when absent it is inferred (an instrument/units/isin present ⇒ trade, else cash).
// `side`/`kind` are normalized to the contract enums when they match (spaces/hyphens → underscore, lower-cased);
// an unrecognized value is kept verbatim so nothing captured is silently dropped.
const TRADE_SIDES = new Set(['buy', 'sell', 'dividend', 'split', 'transfer_in', 'transfer_out']);
// `term_deposit` is money placed in a fixed-term deposit: an investment the consumer registers as fixed
// income, never a movement. Distinct from `deposit` (cash paid INTO the account).
const CASH_KINDS = new Set(['interest', 'deposit', 'withdrawal', 'fee', 'tax', 'term_deposit', 'other']);
const enumOf = (set, v) => { if (v == null || v === '') return undefined; const s = String(v).toLowerCase().replace(/[\s-]+/g, '_'); return set.has(s) ? s : v; };
// invoice@2 — a RECEIVED invoice (documents from services with no API, such as Stripe's monthly fee invoices),
// or an ISSUED one when the source declares `flow: 'issued'` (a self-billing invoice a platform issues in the
// user's name: the platform goes in `recipient`, the user in `issuer` only if the dashboard states it). Shape agreed with Cuéntamo: `_schema` on every record so the consumer never guesses
// from the shape; amounts, currency and taxes only when the source has them (absent, never zero or a default
// EUR — the consumer reads them from the PDF otherwise); the billed period with an INCLUSIVE end.
function buildInvoice2(d, adapter, groupLabel) {
  const issueDate = d.issueDate ?? d.date;
  const g = d._group && typeof d._group === 'object' ? d._group : null;
  const accId = d.accountId ?? (g ? g.id : undefined);
  const accLabel = d.accountLabel ?? (g ? (g.label ?? groupLabel) : undefined);
  const account = pruneScalars({ id: accId != null ? String(accId) : undefined, label: accLabel });
  const issuer = pruneScalars({ name: d.issuerName ?? (typeof d.issuer === 'string' ? d.issuer : undefined), taxId: d.issuerTaxId, country: d.issuerCountry, address: d.issuerAddress });
  const amt = d.total ?? d.subtotal;
  const currency = d.currency || (adapter && adapter.currency) || curOf(amt) || undefined;
  const flow = d.flow === 'issued' ? 'issued' : 'received';
  const recipient = flow === 'issued' ? pruneScalars({ name: d.recipientName, taxId: d.recipientTaxId, country: d.recipientCountry, address: d.recipientAddress }) : {};
  const r = pruneScalars({
    _schema: 'invoice@2', internalId: d.internalId, flow,
    number: d.number ?? d.internalId, issueDate, date: issueDate,
    operationDate: d.operationDate != null && d.operationDate !== '' ? dayOf(d.operationDate) : undefined,
    recipientTaxId: flow === 'received' ? d.recipientTaxId : undefined,
    currency, subtotal: money(d.subtotal), total: money(d.total), exchangeRate: num(d.exchangeRate),
    correctsNumber: d.correctsNumber, correctsDate: d.correctsDate != null && d.correctsDate !== '' ? dayOf(d.correctsDate) : undefined,
    description: d.description, category: d.category, source: d.source, type: d.type,
  });
  if (Object.keys(issuer).length) r.issuer = issuer;
  if (Object.keys(recipient).length) r.recipient = recipient;
  if (typeof d.reverseCharge === 'boolean') r.reverseCharge = d.reverseCharge;
  if (typeof d.corrected === 'boolean') r.corrected = d.corrected;
  if (Array.isArray(d.taxes) && d.taxes.length) r.taxes = d.taxes;
  const sp = servicePeriodOf(d.periodStart, d.periodEnd);
  if (sp) r.servicePeriod = sp;
  if (account.id || account.label) r.account = account;
  return r;
}
// A date-ish value (epoch s/ms, or a string starting YYYY-MM-DD) → its UTC day "YYYY-MM-DD".
function dayOf(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const n = Number(v); if (!Number.isFinite(n)) return String(v);
  return new Date(n < 1e12 ? n * 1000 : n).toISOString().slice(0, 10);
}
// {start, end} with an INCLUSIVE end. Services state the end either as the last billed day or as the start of the
// next one (an exclusive bound: midnight of the 1st). Only that exact shape — 00:00 UTC on the first of a month,
// after the start — steps back one day; a plain last-day date ("2026-09-30") is kept. Both seen shapes are covered by invoice2-received.test.
function servicePeriodOf(start, end) {
  if (start == null || start === '' || end == null || end === '') return null;
  const s = dayOf(start);
  const ms = (typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end)) ? Date.parse(end + 'T00:00:00Z') : (Number(end) < 1e12 ? Number(end) * 1000 : Number(end));
  if (!Number.isFinite(ms)) return null;
  let e = new Date(ms).toISOString().slice(0, 10);
  if (ms % 86400000 === 0 && e.slice(8) === '01' && e > s) e = new Date(ms - 86400000).toISOString().slice(0, 10);
  return { start: s, end: e };
}
function pruneScalars(o) { const r = {}; for (const [k, v] of Object.entries(o)) if (v != null && v !== '') r[k] = v; return r; }
function instrumentOf(d) {
  const base = d.instrument && typeof d.instrument === 'object' ? d.instrument : {};
  const name = base.name ?? d.instrumentName ?? (typeof d.instrument === 'string' ? d.instrument : undefined) ?? d.label;
  return pruneScalars({ isin: base.isin ?? d.isin, ticker: base.ticker ?? d.ticker, mic: base.mic ?? d.mic, name, assetClass: base.assetClass ?? d.assetClass });
}
function buildInvestment2(d, currency) {
  const declared = String(d.recordType ?? '').toLowerCase();
  const rt = declared === 'cash' ? 'cash' : declared === 'trade' ? 'trade'
    : (d.isin != null || d.units != null || d.instrument != null || d.ticker != null || d.side != null ? 'trade' : 'cash');
  if (rt === 'cash') {
    return pruneScalars({
      internalId: d.internalId, recordType: 'cash', date: d.date,
      amount: money(d.amount ?? d.total), currency,
      kind: enumOf(CASH_KINDS, d.kind ?? d.operation ?? d.type),
      direction: d.direction ?? dirOf(d.amount ?? d.total),
      description: d.description ?? d.label ?? '',
      counterparty: d.counterparty ?? d.party,
      account: d.account ?? d.settlementAccount,
      category: d.category, source: d.source,
      // A term deposit's terms, only when the source maps them (absent → the historical cash shape). The rate
      // is a percentage (2.65, not 0.0265); `rateKind` says whether it is nominal (tin) or effective (tae).
      interestRate: num(d.interestRate), rateKind: d.rateKind != null && d.rateKind !== '' ? String(d.rateKind).toLowerCase() : undefined,
      termMonths: num(d.termMonths), maturityDate: d.maturityDate,
    });
  }
  const out = pruneScalars({
    internalId: d.internalId, recordType: 'trade', date: d.date,
    side: enumOf(TRADE_SIDES, d.side ?? d.operation ?? d.type), currency,
    units: num(d.units), price: money(d.price),
    grossAmount: money(d.grossAmount ?? d.gross), commission: money(d.commission ?? d.fee),
    taxWithheld: money(d.taxWithheld ?? d.tax), netAmount: money(d.netAmount ?? d.net ?? d.amount ?? d.total),
    exchangeRate: num(d.exchangeRate ?? d.fxRate), assetClass: d.assetClass,
    settlementAccount: d.settlementAccount ?? d.account,
    category: d.category, source: d.source,
  });
  const instrument = instrumentOf(d);
  if (Object.keys(instrument).length) out.instrument = instrument;
  return out;
}

// Source-level compatibility: does this sink accept documents from this source at all?
// A sink with no `accepts` takes everything (download/local/drive). A sink may restrict by
// category and/or an explicit source-id allowlist.
// The schema KIND of a schema string ('invoice@1' → 'invoice'); the document TYPE a sink can filter by.
export const schemaKind = (s) => String(s || '').split('@')[0];
// Every document kind a source produces (base schema + each stream's) — so a sink can accept only transactions.
export function sourceSchemaKinds(adapter) {
  const set = new Set();
  if (adapter && adapter.schema) set.add(schemaKind(adapter.schema));
  for (const s of (adapter && adapter.streams) || []) if (s && s.schema) set.add(schemaKind(s.schema));
  return [...set];
}
// Whether a sink (with an optional `accepts` filter) will take documents from this source. `accepts` has three
// axes — categories (grocery/fuel…), sources (explicit source ids), schemas (document TYPE: invoice/transaction/
// receipt/investment). A bare `accepts.sources` id is an explicit allow; otherwise EVERY axis that's set must pass
// (so a transactions-only sink `{schemas:['transaction']}` is NOT offered an invoice source). No `accepts` → all.
export function sinkAcceptsSource(sink, adapter) {
  const a = sink && sink.accepts;
  if (!a) return true;
  if (a.sources && a.sources.length && a.sources.includes(adapter.id)) return true; // explicit per-source allow
  const checks = [];
  if (a.categories && a.categories.length) checks.push(a.categories.some((c) => (adapter.categories || []).includes(c)));
  if (a.schemas && a.schemas.length) { const kinds = sourceSchemaKinds(adapter); checks.push(a.schemas.some((s) => kinds.includes(schemaKind(s)))); }
  if (!checks.length) return !(a.sources && a.sources.length); // only `sources` set (and unmatched) → reject; nothing set → accept
  return checks.every(Boolean);
}
// Artifact filter: which artifact kinds ('data' | 'document') this sink takes. No `accepts.artifacts`
// → all (generic file sinks store both the JSON and the presentable HTML/PDF).
export function sinkAcceptsArtifact(sink, artifact) {
  // Accepts the full artifact {kind, ext} (preferred) or a bare kind string (back-compat).
  const kind = artifact && typeof artifact === 'object' ? artifact.kind : artifact;
  const ext = artifact && typeof artifact === 'object' ? artifact.ext : undefined;
  const acc = (sink && sink.accepts) || {};
  // Array.isArray, not a truthy length: an EMPTY list is a statement, not an omission — "I accept these
  // artifact kinds, and there are none of them". That is a consumer which wants the records and not the
  // files: Cuentamo needs the list of Amazon invoices to reconcile against, and emphatically does not
  // want five thousand PDFs. It can ask Habeas to display one when the user wants to see it.
  if (Array.isArray(acc.artifacts) && !acc.artifacts.includes(kind)) return false;
  // accepts.formats: file formats the sink takes (e.g. ['pdf'] or ['xls','csv']). Absent → any.
  if (acc.formats && acc.formats.length && ext != null && !acc.formats.includes(ext)) return false;
  return true;
}
// The distinct file formats a source produces (json | pdf | xls | html | …), from its artifact kinds.
export function sourceFormats(artifactKinds) {
  return [...new Set((artifactKinds || []).map((k) => k.ext).filter(Boolean))];
}
// Document-level filter: only send docs whose category the sink accepts.
export function acceptsDoc(sink, doc) {
  const a = sink && sink.accepts;
  if (!a || !(a.categories && a.categories.length)) return true;
  return a.categories.includes(doc.category);
}
// A document (PDF, Excel, printed page) as opposed to the structured data saved next to it. A file read back from a
// destination carries no kind, only its extension.
const isDocument = (a) => !!a && (a.kind ? a.kind === 'document' : a.ext !== 'json');
export function toRecords(docs, files, opts) {
  const norm = opts && opts.normalize; // sink opted into the uniform canonical shape (consumers)
  return docs.map((d) => {
    const rec = toRecord(d);
    const has = files.has(d.internalId) && [...(files.get(d.internalId) || [])].some(isDocument);
    return norm ? { ...canonicalize(rec), pdf: has } : { ...rec, pdf: has };
  });
}
// Merge new records into an existing manifest array by internalId (new wins), newest first.
export function mergeRecords(existing, incoming) {
  const map = new Map();
  for (const r of existing || []) if (r && r.internalId) map.set(r.internalId, r);
  for (const r of incoming) map.set(r.internalId, r);
  return [...map.values()].sort((a, b) => ((a.date || '') < (b.date || '') ? -1 : (a.date || '') > (b.date || '') ? 1 : 0)); // oldest → newest
}
// Remove retired ids from a destination's cumulative index. mergeRecords only ever ADDS, so an id retired
// in the canonical store goes on being listed in the destination for ever unless the index is REPLACED —
// and replacing is the one operation here that can lose an archive, so it is guarded rather than trusted:
//
//   • nothing matched → no write at all (no needless rewrite of someone's archive, no round trip per source)
//   • everything matched → REFUSE. An emptied index is indistinguishable from a wiped archive, and no
//     cleanup is worth that risk; better to leave duplicates than to leave nothing.
//   • a record with no id is preserved — it cannot be matched, so it is none of this operation's business
//
// Returns { records, removed, changed, refused? } and never mutates the input.
export function purgeRecords(existing, retiredIds) {
  const src = Array.isArray(existing) ? existing : null;
  if (!src || !src.length || !retiredIds || !retiredIds.size) return { records: src || [], removed: 0, changed: false };
  const kept = src.filter((r) => !(r && r.internalId != null && retiredIds.has(String(r.internalId))));
  const removed = src.length - kept.length;
  if (!removed) return { records: src, removed: 0, changed: false };
  if (!kept.length) return { records: src, removed: 0, changed: false, refused: 'would-empty' };
  return { records: kept, removed, changed: true };
}

export function buildManifest(docs, files, opts) {
  return JSON.stringify(toRecords(docs, files, opts), null, 2);
}
export function jsonBlob(s) { return new Blob([s], { type: 'application/json' }); }
export function today() { return new Date().toISOString().slice(0, 10); }
