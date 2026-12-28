// Matching an amount across currencies: a purchase of 49.90 $ is the 46 € the bank charged, and 47.85 $ is not a
// 47.85 € charge. The rates come with the request (Habeas asks no third party for them); where one is missing it is
// said, never guessed. Pure.

export const FOREIGN_TOLERANCE = 0.1; // the shop's rate, the card's rate and their fees rarely agree to the cent
const MAX_DAYS = 130, MAX_CURRENCIES = 60, MAX_BYTES = 128 * 1024, MAX_AGE_DAYS = 7;
export const isoCurrency = (c) => { const s = String(c || '').trim().toUpperCase(); return /^[A-Z]{3}$/.test(s) ? s : ''; };

// { base, days: { 'YYYY-MM-DD': { USD: units of base for 1 USD } } }, or undefined when unusable for that charge. Over any
// limit the whole lot is dropped, and the search goes on without rates: half a table would look like a full one.
export function sanitizeRates(raw, currency) {
  const base = isoCurrency(raw && raw.base);
  if (!base || base !== isoCurrency(currency) || !raw.days || typeof raw.days !== 'object') return undefined;
  if (Object.keys(raw.days).length > MAX_DAYS || Object.values(raw.days).some((r) => r && typeof r === 'object' && Object.keys(r).length > MAX_CURRENCIES)) return undefined;
  try { if (new TextEncoder().encode(JSON.stringify(raw)).length > MAX_BYTES) return undefined; } catch (e) { return undefined; }
  const days = {};
  for (const day of Object.keys(raw.days).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) {
    const row = raw.days[day];
    if (!row || typeof row !== 'object') continue;
    const ok = Object.entries(row).filter(([c, v]) => /^[A-Z]{3}$/.test(c) && typeof v === 'number' && isFinite(v) && v > 0);
    if (ok.length) days[day] = Object.fromEntries(ok);
  }
  return Object.keys(days).length ? { base, days } : undefined;
}

// Units of the base for 1 `cur` on that day, or on the last one before it with a rate, up to a week back.
function rateOn(rates, cur, date) {
  if (!rates) return null;
  if (cur === rates.base) return 1;
  const day = String(date || '').slice(0, 10), t = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN;
  if (!isFinite(t)) return null;
  for (let back = 0; back <= MAX_AGE_DAYS; back++) {
    const row = rates.days[new Date(t - back * 86400000).toISOString().slice(0, 10)];
    if (row && Object.hasOwn(row, cur)) return row[cur];
  }
  return null;
}

// null = not a match. Otherwise { kind, off } (off = how far from the amount asked for), where kind is 'any' (no
// amount asked), 'exact', 'converted' (with `value` and `currency`), 'nocurrency' (the number matches, but the entry
// does not say of what) or 'norate' (another currency that cannot be compared: shown as such, never hidden).
export function matchAmount(record, query) {
  const q = query || {}, cur = isoCurrency(record.currency), want = isoCurrency(q.currency);
  if (q.entryCurrency && cur !== q.entryCurrency) return null;
  if (typeof q.amount !== 'number') return { kind: 'any', off: 0 };
  const raw = record.total != null ? record.total : record.amount, n = Number(raw);
  if (raw == null || raw === '' || !isFinite(n)) return null;
  const target = Math.abs(q.amount), tol = typeof q.amountTolerance === 'number' ? Math.abs(q.amountTolerance) : 0.02;
  const off = Math.abs(Math.abs(n) - target), near = off <= tol + 1e-9;
  if (!cur || !want || cur === want) return near ? { kind: !cur && want ? 'nocurrency' : 'exact', off } : null;
  const from = rateOn(q.rates, cur, record.date), to = rateOn(q.rates, want, record.date);
  if (from == null || to == null) return { kind: 'norate', off: 0 };
  const value = (Math.abs(n) * from) / to, gap = Math.abs(value - target);
  const wide = typeof q.foreignTolerance === 'number' ? Math.abs(q.foreignTolerance) : FOREIGN_TOLERANCE;
  return gap <= Math.max(tol, target * wide) + 1e-9 ? { kind: 'converted', value, currency: want, off: gap } : null;
}
