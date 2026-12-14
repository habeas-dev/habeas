// Extraction for mail collections (EMAIL-SOURCE.md §9). Pure and language-agnostic; no AI and NEVER OCR.
// Sources, most reliable first:
//   1. structured data in the email (schema.org Invoice/Order as JSON-LD)
//   2. an e-invoice XML embedded in the PDF (Factur-X/ZUGFeRD CII, UBL)
//   3. text: the email body, then the PDF's DIGITAL text (literal strings in its content streams)
//   4. nothing — stated as `extraction: "none"`; a scanned PDF is never "read"
// Also collects identifier-like tokens and "label: value" pairs, the raw material contract discovery compares.
import { foldText } from './mailid.js';

// ── HTML → text ──────────────────────────────────────────────────────────────────────────────────────────────
const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', pound: '£', yen: '¥', cent: '¢', ordm: 'º', ordf: 'ª', deg: '°', middot: '·', ndash: '–', mdash: '—', laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿' };
const ACC = { aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', Uuml: 'Ü', ouml: 'ö', Ouml: 'Ö', auml: 'ä', Auml: 'Ä', szlig: 'ß', ccedil: 'ç', Ccedil: 'Ç', agrave: 'à', egrave: 'è', ograve: 'ò', ecirc: 'ê', acirc: 'â', ocirc: 'ô' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch (x) { return m; } }
    return NAMED[e] ?? ACC[e] ?? m;
  });
}
export function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s).replace(/ /g, ' ');
  return s.split('\n').map((l) => l.replace(/[ \t\r\f\v]+/g, ' ').trim()).filter(Boolean).join('\n');
}

// ── Money ────────────────────────────────────────────────────────────────────────────────────────────────────
// "12,30" "1.234,56" "1,234.56" "1 234,56" "-7,50" → number. A lone separator followed by exactly three digits
// is grouping ("1.234" = 1234); followed by one or two it is the decimal mark.
export function parseAmount(raw) {
  let s = String(raw).replace(/[\s  ']/g, '').replace(/^[−–]/, '-');
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  let intPart = s, dec = '';
  if (lastDot >= 0 && lastComma >= 0) { const d = Math.max(lastDot, lastComma); intPart = s.slice(0, d); dec = s.slice(d + 1); }
  else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',', d = Math.max(lastDot, lastComma);
    const after = s.slice(d + 1), count = s.split(sep).length - 1;
    if (count === 1 && after.length !== 3) { intPart = s.slice(0, d); dec = after; }
  }
  const n = Number(intPart.replace(/[.,]/g, '') + (dec ? '.' + dec : ''));
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

const SYMBOLS = { '€': 'EUR', '$': 'USD', 'US$': 'USD', '£': 'GBP', '¥': 'JPY', '₹': 'INR', 'R$': 'BRL', 'zł': 'PLN', 'Kč': 'CZK', '₺': 'TRY', '₽': 'RUB', '₩': 'KRW', 'CHF': 'CHF' };
const ISO = 'EUR|USD|GBP|CHF|JPY|SEK|NOK|DKK|PLN|CZK|HUF|RON|BGN|MXN|BRL|CAD|AUD|NZD|ARS|COP|CLP|PEN|UYU|INR|CNY|TRY|ZAR';
const SYM_RE = 'US\\$|R\\$|zł|Kč|[€$£¥₹₺₽₩]';
const NUM = '[-−]?\\d{1,3}(?:[.,\\u00a0\\u202f ]\\d{3})*(?:[.,]\\d{1,2})?(?!\\d)|[-−]?\\d+(?:[.,]\\d{1,2})?(?!\\d)';
const MONEY_RE = new RegExp(`(?:(${SYM_RE}|\\b(?:${ISO})\\b)\\s?(${NUM}))|(?:(?<![\\d.,])(${NUM})\\s?(${SYM_RE}|\\b(?:${ISO})\\b))`, 'g');
const curOf = (c) => SYMBOLS[c] || c;
export function findMoney(text) {
  const out = [];
  for (const m of String(text || '').matchAll(MONEY_RE)) {
    const cur = m[1] || m[4], num = m[2] || m[3];
    const amount = parseAmount(num);
    if (Number.isFinite(amount)) out.push({ amount, currency: curOf(cur), index: m.index, end: m.index + m[0].length });
  }
  return out;
}

// Words that announce a TOTAL, folded (case/accents removed); extendable — a short list, many languages.
export const TOTAL_WORDS = ['total', 'importe', 'a pagar', 'a cobrar', 'amount due', 'balance due', 'amount', 'gesamt', 'betrag', 'endbetrag', 'montant', 'net a payer', 'totale', 'importo', 'valor', 'totaal', 'bedrag', 'summa', 'kwota', 'razem', 'celkem', 'osszesen', 'toplam'];
const NOT_TOTAL = ['subtotal', 'sub-total', 'sub total', 'zwischensumme', 'subtotaal', 'base imponible'];
export function pickTotal(text) {
  const cands = findMoney(text);
  if (!cands.length) return null;
  const s = String(text);
  let best = null;
  for (let i = 0; i < cands.length; i++) {
    const from = i ? cands[i - 1].end : Math.max(0, cands[i].index - 60);
    const before = foldText(s.slice(from, cands[i].index));
    if (NOT_TOTAL.some((w) => before.includes(w))) continue;
    if (TOTAL_WORDS.some((w) => before.includes(w))) best = cands[i]; // the LAST announced amount: totals follow parts
  }
  if (!best) {
    const distinct = [...new Set(cands.map((c) => c.amount))];
    best = distinct.length === 1 ? cands[0] : cands.reduce((a, b) => (Math.abs(b.amount) > Math.abs(a.amount) ? b : a));
  }
  return { amount: best.amount, currency: best.currency };
}

// ── Identifiers ──────────────────────────────────────────────────────────────────────────────────────────────
const DATE_LIKE = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})$/;
// A billing period (2026-04, 04/2026) and a date written with its month as a word (01-Apr-2026, Apr-15-2026,
// 2026-Apr-30), in any language: the word is any 3–9 letters, so the day and year ranges carry the check.
const PERIOD = /^((19|20)\d{2}[-/.](0?[1-9]|1[0-2])|(0?[1-9]|1[0-2])[-/.](19|20)\d{2})$/;
const DAY = '(0?[1-9]|[12]\\d|3[01])', YEAR = '((19|20)\\d{2}|\\d{2})';
const WORD_DATE = new RegExp(`^(${DAY}[-/. ]\\p{L}{3,9}\\.?[-/. ]${YEAR}|\\p{L}{3,9}\\.?[-/. ]${DAY}[-/., ]+${YEAR}|(19|20)\\d{2}[-/.]\\p{L}{3,9}[-/.]${DAY})$`, 'u');
export const isDateLike = (t) => { const s = String(t || '').trim(); return DATE_LIKE.test(s) || PERIOD.test(s) || WORD_DATE.test(s); };
// Tokens that look like an identifier: 5–30 characters of letters, digits, "-" or "/", with at least four
// digits; dates excluded. Language-free on purpose — contract discovery decides which ones matter.
export function identifierTokens(text, max = 60) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/(?<![\p{L}\p{N}/-])[\p{L}\p{N}][\p{L}\p{N}/-]{4,29}(?![\p{L}\p{N}/-])/gu)) {
    const t = m[0].replace(/[-/]+$/, '');
    if ((t.match(/\d/g) || []).length < 4 || isDateLike(t)) continue;
    out.add(t);
    if (out.size >= max) break;
  }
  return [...out];
}
// "label: value" pairs, whatever the label's language. The label is shown verbatim to the user; the value
// must carry a digit (an identifier, not prose). Values made of space-separated digit groups (an IBAN) join.
export function labelPairs(text, max = 40) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    for (const m of line.matchAll(/([\p{L}][\p{L}\p{M} .ºª°#'’-]{1,60}?)\s*[:：]\s*([\p{L}\p{N}][^\s:]{0,40}(?:\s+\d[\d]{1,5})*)/gu)) {
      const label = m[1].trim().split(/\s+/).slice(-5).join(' ').replace(/^[.#-]+/, '');
      const value = m[2].replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, '');
      if (value.length < 3 || !/\d/.test(value) || isDateLike(value) || /^[\d.,]+$/.test(value) && /[.,]\d{1,2}$/.test(value)) continue; // a bare amount is not an identifier
      out.push({ label, value });
      if (out.length >= max) return out;
    }
  }
  return out;
}

// ── Structured data (schema.org JSON-LD) ─────────────────────────────────────────────────────────────────────
export function structuredData(html) {
  const nodes = [];
  for (const m of String(html || '').matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(decodeEntities(m[1]).trim()); } catch (e) { continue; }
    const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { nodes.push(v); if (v['@graph']) walk(v['@graph']); } };
    walk(j);
  }
  const typeOf = (n) => [].concat(n['@type'] || []).map(String);
  const node = nodes.find((n) => typeOf(n).some((t) => /(^|\/)(Invoice|Order)$/.test(t)));
  if (!node) return null;
  const tp = node.totalPaymentDue || {};
  const price = tp.price ?? tp.value ?? node.price ?? node.totalPrice ?? (node.acceptedOffer && node.acceptedOffer.price);
  const currency = tp.priceCurrency ?? tp.currency ?? node.priceCurrency ?? (node.acceptedOffer && node.acceptedOffer.priceCurrency);
  const party = node.provider || node.merchant || node.seller || node.broker || {};
  const r = {};
  const amount = price != null ? parseAmount(String(price)) : NaN;
  if (Number.isFinite(amount)) r.amount = amount;
  if (currency) r.currency = String(currency).toUpperCase();
  const number = node.confirmationNumber ?? node.orderNumber ?? node.identifier;
  if (number != null && typeof number !== 'object') r.invoiceNumber = String(number);
  if (party && typeof party === 'object' && party.name) r.issuerName = String(party.name);
  return Object.keys(r).length ? r : null;
}

// ── PDF (digital text only) ──────────────────────────────────────────────────────────────────────────────────
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new TextDecoder('latin1').decode(out);
}
function unescapePdfString(s) {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (m, c) => {
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8));
    return { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' }[c] ?? '';
  });
}
// Text-showing operators of a content stream: literal strings shown by Tj / TJ / ' / "; line operators break
// lines. Hex strings (CID fonts) are not decoded here — that needs the font's ToUnicode map (open decision).
function textOfContent(c) {
  if (!/\bBT\b/.test(c)) return '';
  let out = '';
  const re = /\((?:\\[\s\S]|[^\\)])*\)|\bT\*|\bT[dDm]\b|\bET\b|'|"/g;
  let m;
  while ((m = re.exec(c))) {
    const t = m[0];
    if (t[0] === '(') out += unescapePdfString(t.slice(1, -1));
    else out += '\n';
  }
  return out;
}
const tag = (xml, name) => { const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*)>([^<]*)<`).exec(xml); return m ? { attrs: m[1], value: m[2].trim() } : null; };
// An embedded e-invoice: CII (Factur-X / ZUGFeRD / XRechnung CII) or UBL. Exact figures, no guessing.
export function invoiceXml(xml) {
  const s = String(xml);
  if (/CrossIndustryInvoice/.test(s)) {
    const amt = tag(s, 'DuePayableAmount') || tag(s, 'GrandTotalAmount');
    const doc = /<(?:[\w-]+:)?ExchangedDocument\b[\s\S]*?<\/(?:[\w-]+:)?ExchangedDocument>/.exec(s);
    const id = doc ? tag(doc[0], 'ID') : null;
    const dt = tag(s, 'DateTimeString');
    const cur = tag(s, 'InvoiceCurrencyCode') || (amt && /currencyID="([A-Z]{3})"/.exec(amt.attrs) ? { value: /currencyID="([A-Z]{3})"/.exec(amt.attrs)[1] } : null);
    const r = {};
    if (amt && Number.isFinite(parseAmount(amt.value))) r.amount = parseAmount(amt.value);
    if (cur) r.currency = cur.value;
    if (id) r.invoiceNumber = id.value;
    if (dt && /^\d{8}$/.test(dt.value)) r.date = dt.value.slice(0, 4) + '-' + dt.value.slice(4, 6) + '-' + dt.value.slice(6, 8);
    return Object.keys(r).length ? r : null;
  }
  if (/<(?:[\w-]+:)?(Invoice|CreditNote)\b/.test(s)) {
    const amt = tag(s, 'PayableAmount') || tag(s, 'TaxInclusiveAmount');
    const id = tag(s, 'ID'), dt = tag(s, 'IssueDate');
    const cm = amt && /currencyID="([A-Z]{3})"/.exec(amt.attrs);
    const cur = cm ? { value: cm[1] } : tag(s, 'DocumentCurrencyCode');
    const r = {};
    if (amt && Number.isFinite(parseAmount(amt.value))) r.amount = parseAmount(amt.value);
    if (cur) r.currency = cur.value;
    if (id) r.invoiceNumber = id.value;
    if (dt) r.date = dt.value.slice(0, 10);
    return Object.keys(r).length ? r : null;
  }
  return null;
}
// { hasText, text, xml } for a PDF's bytes. Only digital text: a PDF made of images has no text operators and
// comes back with hasText:false — nothing is recognised from pictures.
export async function pdfInfo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const s = new TextDecoder('latin1').decode(b);
  let text = '', xml = null;
  const re = /(?<!end)stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    let end = s.indexOf('endstream', start);
    if (end < 0) break;
    while (end > start && (b[end - 1] === 10 || b[end - 1] === 13)) end--;
    const dictStart = s.lastIndexOf('<<', m.index);
    const dict = dictStart >= 0 ? s.slice(dictStart, m.index) : '';
    if (/\/Subtype\s*\/Image|\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode|\/JBIG2Decode/.test(dict)) { re.lastIndex = end; continue; }
    let content;
    try { content = /\/FlateDecode/.test(dict) ? await inflate(b.slice(start, end)) : (/\/Filter/.test(dict) ? '' : s.slice(start, end)); } catch (e) { content = ''; }
    re.lastIndex = end;
    if (!content) continue;
    if (!xml && /^\s*<\?xml|CrossIndustryInvoice|<(?:[\w-]+:)?Invoice\b/.test(content.slice(0, 2000))) { xml = invoiceXml(content); continue; }
    text += textOfContent(content);
  }
  text = text.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
  const hasText = /\p{L}{2}/u.test(text);
  return { hasText, text: hasText ? text : '', xml };
}

// ── Putting it together ──────────────────────────────────────────────────────────────────────────────────────
const INVOICE_NO = /(invoice|factura|rechnung|facture|fattura|fatura|faktura|nota)\b.*\b(no|nr|n[ºo°]|num|numero|number|nummer)\b|^(invoice|factura|rechnung|facture|fattura|fatura|faktura)$/;
// msg: { html?, text? }   pdf: the result of pdfInfo for the entry's attachment, or null.
export function extractFromMessage(msg, pdf) {
  const html = (msg && msg.html) || '';
  const body = (msg && msg.text) || htmlToText(html);
  const pdfText = pdf && pdf.hasText ? pdf.text : '';
  const all = body + '\n' + pdfText;
  const r = { extraction: 'none', tokens: identifierTokens(all), pairs: labelPairs(all) };
  const sd = structuredData(html);
  const xml = pdf && pdf.xml;
  const total = pickTotal(body) || pickTotal(pdfText);
  if (sd && sd.amount != null) Object.assign(r, { extraction: 'structured', ...sd });
  else if (xml && xml.amount != null) Object.assign(r, { extraction: 'xml', ...xml });
  else if (total) Object.assign(r, { extraction: 'text', ...total });
  if (!r.invoiceNumber) { const p = r.pairs.find((x) => INVOICE_NO.test(foldText(x.label))); if (p) r.invoiceNumber = p.value; }
  if (sd && sd.issuerName && !r.issuerName) r.issuerName = sd.issuerName;
  return r;
}
