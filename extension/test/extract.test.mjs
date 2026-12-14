// Extraction for mail collections (EMAIL-SOURCE.md §9): structured data first, then the e-invoice XML inside a
// PDF, then text (the body, then the digital PDF's text). No OCR, ever: a PDF without text yields nothing.
// Every input below is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { htmlToText, parseAmount, findMoney, pickTotal, identifierTokens, labelPairs, structuredData, pdfInfo, extractFromMessage, isDateLike } from '../src/lib/extract.js';

test('htmlToText: tags out, blocks as lines, entities decoded, styles dropped', () => {
  const t = htmlToText('<style>.x{color:red}</style><p>Total&nbsp;a&nbsp;pagar:</p><div>12,30&nbsp;&euro;</div><td>A&amp;B &#8364; &#x20AC;</td>');
  assert.doesNotMatch(t, /color/);
  assert.match(t, /Total a pagar:\n12,30 €/);
  assert.match(t, /A&B € €/);
});

test('parseAmount: both decimal conventions and grouping', () => {
  const cases = [['12,30', 12.3], ['12.30', 12.3], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1 234,56', 1234.56], ['1234', 1234], ['-7,50', -7.5], ['1.234', 1234], ['0,5', 0.5]];
  for (const [s, n] of cases) assert.equal(parseAmount(s), n, s);
});

test('findMoney + pickTotal: the amount next to a total-like word wins, in several languages', () => {
  const es = 'Consumo 30,00 € Impuestos 6,30 € Total a pagar: 36,30 €';
  assert.deepEqual(pickTotal(es), { amount: 36.3, currency: 'EUR' });
  const de = 'Zwischensumme 10,00 EUR\nGesamtbetrag 11,90 EUR';
  assert.deepEqual(pickTotal(de), { amount: 11.9, currency: 'EUR' });
  const en = 'Subtotal $8.00 Tax $0.64 Amount due $8.64';
  assert.deepEqual(pickTotal(en), { amount: 8.64, currency: 'USD' });
  const lone = 'Your monthly fee of GBP 4.99 has been charged.';
  assert.deepEqual(pickTotal(lone), { amount: 4.99, currency: 'GBP' });
  assert.equal(pickTotal('No money here, only 2026 and order 123456'), null);
  assert.equal(findMoney('Ref 2026-01-05').length, 0, 'a date is not money');
});

test('identifier tokens and label pairs are collected whatever the language', () => {
  const t = 'Número de contrato: 123456789\nVertragsnummer: DE-55-7788\nInvoice no. INV/2026/0042 issued 2026-03-01 for 12,30 €';
  const tok = identifierTokens(t);
  assert.ok(tok.includes('123456789'));
  assert.ok(tok.includes('DE-55-7788'));
  assert.ok(tok.includes('INV/2026/0042'));
  assert.ok(!tok.includes('2026-03-01'), 'dates are not identifiers');
  const pairs = labelPairs(t);
  assert.deepEqual(pairs.find((p) => p.value === '123456789'), { label: 'Número de contrato', value: '123456789' });
  assert.ok(pairs.some((p) => p.label === 'Vertragsnummer' && p.value === 'DE-55-7788'));
});

test('structuredData: schema.org Invoice/Order in JSON-LD', () => {
  const html = `<script type="application/ld+json">{"@context":"http://schema.org","@type":"Invoice","provider":{"@type":"Organization","name":"Example Energy"},"totalPaymentDue":{"@type":"PriceSpecification","price":"42.17","priceCurrency":"EUR"},"confirmationNumber":"F-0042","paymentDueDate":"2026-04-01"}</script>`;
  assert.deepEqual(structuredData(html), { amount: 42.17, currency: 'EUR', invoiceNumber: 'F-0042', issuerName: 'Example Energy' });
  const order = `<script type="application/ld+json">[{"@type":"Order","merchant":{"name":"Shop"},"orderNumber":"A1","price":"9.99","priceCurrency":"USD"}]</script>`;
  assert.deepEqual(structuredData(order), { amount: 9.99, currency: 'USD', invoiceNumber: 'A1', issuerName: 'Shop' });
  assert.equal(structuredData('<p>nothing</p>'), null);
});

// A minimal digital PDF: one Flate content stream with literal-string text, optionally an embedded XML file.
function makePdf({ text = [], xml = null, image = false } = {}) {
  const parts = ['%PDF-1.7\n'];
  const stream = (body, dict = '') => { const z = deflateSync(Buffer.from(body, 'latin1')); return Buffer.concat([Buffer.from(`<< /Length ${z.length} /Filter /FlateDecode ${dict}>>\nstream\n`, 'latin1'), z, Buffer.from('\nendstream\n', 'latin1')]); };
  const bufs = [Buffer.from(parts[0], 'latin1')];
  if (text.length) bufs.push(Buffer.from('1 0 obj\n', 'latin1'), stream('BT /F1 9 Tf ' + text.map((t) => `(${t.replace(/([()\\])/g, '\\$1')}) Tj`).join(' T* ') + ' ET'), Buffer.from('endobj\n/Font\n', 'latin1'));
  if (image) bufs.push(Buffer.from('2 0 obj\n<< /Subtype /Image /Filter /DCTDecode /Length 4 >>\nstream\n\xff\xd8\xff\xd9\nendstream\nendobj\n', 'latin1'));
  if (xml) bufs.push(Buffer.from('3 0 obj\n', 'latin1'), stream(xml, '/Type /EmbeddedFile /Subtype /text#2Fxml '), Buffer.from('endobj\n', 'latin1'));
  bufs.push(Buffer.from('%%EOF\n', 'latin1'));
  return new Uint8Array(Buffer.concat(bufs));
}

test('pdfInfo: text from a digital PDF; a scanned one yields no text and no attempt to read it', async () => {
  const digital = await pdfInfo(makePdf({ text: ['Contract (C) 778899', 'Total 36,30 EUR'] }));
  assert.equal(digital.hasText, true);
  assert.match(digital.text, /Contract \(C\) 778899/);
  assert.match(digital.text, /Total 36,30 EUR/);
  const scanned = await pdfInfo(makePdf({ image: true }));
  assert.equal(scanned.hasText, false);
  assert.equal(scanned.text, '');
});

test('pdfInfo: an embedded e-invoice (Factur-X / UBL) gives exact figures', async () => {
  const cii = `<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="x" xmlns:ram="y"><rsm:ExchangedDocument><ram:ID>FX-77</ram:ID><ram:IssueDateTime><udt:DateTimeString format="102">20260305</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:GrandTotalAmount>119.00</ram:GrandTotalAmount><ram:DuePayableAmount>119.00</ram:DuePayableAmount></rsm:CrossIndustryInvoice>`;
  const a = await pdfInfo(makePdf({ text: ['x'], xml: cii }));
  assert.deepEqual(a.xml, { amount: 119, currency: 'EUR', invoiceNumber: 'FX-77', date: '2026-03-05' });
  const ubl = `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><cbc:ID>U-9</cbc:ID><cbc:IssueDate>2026-02-01</cbc:IssueDate><cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="CHF">55.50</cbc:PayableAmount></cac:LegalMonetaryTotal></Invoice>`;
  const b = await pdfInfo(makePdf({ xml: ubl }));
  assert.deepEqual(b.xml, { amount: 55.5, currency: 'CHF', invoiceNumber: 'U-9', date: '2026-02-01' });
});

test('extractFromMessage: structured beats xml beats text; nothing found is explicit', () => {
  const body = { html: '<p>Contrato: 556677</p><p>Total: 20,00 €</p>' };
  const t = extractFromMessage(body, null);
  assert.equal(t.extraction, 'text');
  assert.equal(t.amount, 20);
  assert.equal(t.currency, 'EUR');
  assert.ok(t.tokens.includes('556677'));
  assert.ok(t.pairs.some((p) => p.label === 'Contrato' && p.value === '556677'));
  const x = extractFromMessage(body, { xml: { amount: 21, currency: 'EUR', invoiceNumber: 'N1' }, text: '', hasText: true });
  assert.equal(x.extraction, 'xml');
  assert.equal(x.amount, 21);
  const s = extractFromMessage({ html: body.html + '<script type="application/ld+json">{"@type":"Invoice","totalPaymentDue":{"price":"22","priceCurrency":"EUR"}}</script>' }, null);
  assert.equal(s.extraction, 'structured');
  assert.equal(s.amount, 22);
  const none = extractFromMessage({ html: '<p>Hello</p>' }, { hasText: false, text: '' });
  assert.equal(none.extraction, 'none');
  assert.equal('amount' in none, false);
});

// A billing period is not an identifier. Cloudways and DigitalOcean mail carry "2026-04" style periods, the same
// in an invoice and its receipt, which contract discovery then took for one contract per month.
test('periods and dates with a month name are not identifiers either', () => {
  const t = 'Billing period 2026-04 (04/2026, 2026/04, 4.2026) invoice 01-Apr-2026, due Apr-15-2026, ref 2026-Apr-30. Account AC-1234567';
  const tok = identifierTokens(t);
  for (const d of ['2026-04', '04/2026', '2026/04', '4.2026', '01-Apr-2026', 'Apr-15-2026', '2026-Apr-30']) assert.ok(!tok.includes(d), d);
  assert.ok(tok.includes('AC-1234567'), 'a real identifier stays');
  assert.ok(isDateLike('2026-04') && isDateLike('15-Mar-2026') && !isDateLike('2026-0412') && !isDateLike('AB-12-2026'));
  const pairs = labelPairs('Period: 2026-04\nInvoice date: 01-Apr-2026\nContract: AC-1234567');
  assert.deepEqual(pairs.map((p) => p.value), ['AC-1234567']);
});
