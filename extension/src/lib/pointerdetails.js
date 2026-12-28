// The facts an app may get with the entry a user links to one of its charges (the `query` hook, `details`): title,
// merchant, amount, currency, date, number and type — never the document, the articles, an address or a means of
// payment. Only what the source stated: nothing is filled in by default. Bank accounts, cards and email addresses are
// covered in every text. It can still name a person ("transfer to …"), which the permission says. Pure.
import { canonicalize } from './normalize.js';

const MAX = 255, DOTS = '••••';
const cover = (m) => { const d = m.replace(/\D/g, ''); return DOTS + (d.length >= 4 ? ' ' + d.slice(-4) : ''); };
const RULES = [
  [/[^\s@<>()[\]:;,"']+@[^\s@<>()[\]:;,"']+\.[a-z]{2,}/gi, () => DOTS],
  // IBAN, together or in fours. The country letters and two digits, then at least eleven more with a digit in them.
  [/(?<![a-z0-9])[a-z]{2}\d{2}(?:[ -]?(?=[a-z]*\d)[a-z0-9]{4}){2,7}(?:[ -]?(?=[a-z]*\d)[a-z0-9]{1,3})?(?![a-z0-9])/gi, cover],
  // A card already half covered by the bank: 1234********5678, XXXX XXXX XXXX 5678.
  [/(?<![a-z0-9])(?:\d{1,6}[ -]?)?[*x•]{2}[*x• -]*\d{4}(?!\d)/gi, cover],
  // Spanish account (4-4-2-10), card (4-4-4-4, 4-6-5), or any run that long. An order number like 3-7-7 is neither.
  [/(?<!\d)\d{4}[ -]\d{4}[ -]\d{2}[ -]\d{10}(?!\d)/g, cover],
  [/(?<!\d)\d{4}([ -])\d{4}\1\d{4}\1\d{1,7}(?!\d)/g, cover],
  [/(?<!\d)\d{4}[ -]\d{6}[ -]\d{5}(?!\d)/g, cover],
  [/(?<!\d)\d{13,}(?!\d)/g, cover],
  // A reference mixing letters and that many digits: nobody can tell it from an account.
  [/[a-z0-9]{13,}/gi, (m) => (m.replace(/\D/g, '').length >= 13 ? cover(m) : m)],
];
export const maskText = (s) => RULES.reduce((t, [re, by]) => t.replace(re, by), String(s));

// Plain, bounded text: no control or direction-changing characters. Covered before it is cut, never after.
const clean = (v) => (v == null || typeof v === 'object' ? '' : maskText(String(v).slice(0, 2000).replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()).slice(0, MAX).trim());

export function entryDetails(record) {
  if (!record || typeof record !== 'object') return {};
  const c = canonicalize({ ...record, _schema: undefined }); // an invoice that names its own schema has a merchant too
  const out = {}, put = (k, v) => { if (v) out[k] = v; };
  put('title', clean(record.description));
  put('counterparty', clean(c.counterparty));
  if (typeof c.amount === 'number' && Number.isFinite(c.amount)) out.amount = c.amount;
  if (/^[A-Z]{3}$/.test(record.currency || '')) out.currency = record.currency;
  if (/^\d{4}-\d{2}-\d{2}/.test(record.date || '')) out.date = record.date.slice(0, 10);
  const number = clean(record.number);
  if (String(record.number) !== String(record.internalId) && !number.includes(DOTS)) put('number', number);
  put('type', clean(record.type));
  return out;
}

/** What may be sent of `now` (read again from the archive) given what the user was shown: only what is the same. */
export const sameEntry = (now, shown) => Object.fromEntries(Object.entries(now).filter(([k, v]) => shown && typeof shown === 'object' && shown[k] === v));
