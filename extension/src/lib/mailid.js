// Message identity for mail collections (EMAIL-SOURCE.md §5). The standard Message-ID header identifies a
// message across webmails and mailboxes; provider-internal ids never do. For the rare message without one,
// a computed id hashes what a resend would keep the same, flagged so it is never taken for a real header.
// Pure: no I/O, no DOM.

// '<local@domain>' with brackets, or null when the value is not a Message-ID at all.
export function normalizeMessageId(v) {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  if (!s.startsWith('<')) s = '<' + s;
  if (!s.endsWith('>')) s = s + '>';
  return /^<[^<>\s]+@[^<>\s]+>$/.test(s) ? s : null;
}

// Lower case, accents removed, runs of whitespace collapsed: the form subjects and keys are compared in.
export function foldText(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// FNV-1a over 64 bits (BigInt): a stable, dependency-free hash. Not a security boundary, only an identity.
function fnv64(str) {
  let h = 0xcbf29ce484222325n;
  const P = 0x100000001b3n, M = 0xffffffffffffffffn;
  for (const ch of String(str)) { h ^= BigInt(ch.codePointAt(0)); h = (h * P) & M; }
  return h.toString(36);
}

const utcSecond = (d) => { const t = typeof d === 'number' ? d : Date.parse(d); return Number.isFinite(t) ? new Date(Math.floor(t / 1000) * 1000).toISOString() : String(d || ''); };

// computed:<hash> over sender, Date (UTC to the second), folded subject, recipient and the attachments'
// names and sizes (which tell apart two near-identical monthly invoices sent the same day).
export function computedMessageId({ from, date, subject, to, attachments } = {}) {
  const atts = (attachments || []).map((a) => String(a.name || '') + ':' + String(a.size ?? '')).sort().join('|');
  const parts = [String(from || '').trim().toLowerCase(), utcSecond(date), foldText(subject), String(to || '').trim().toLowerCase(), atts];
  return 'computed:' + fnv64(parts.join('\n'));
}
