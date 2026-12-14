// A small MIME reader for the common mail layer (EMAIL-SOURCE.md §6): some webmails hand an attachment only inside
// the original message (iCloud's message/download returns the .eml). Pure; no I/O. Handles nested multiparts with
// IMAP-style part numbers (1, 1.2, 2…), base64 and quoted-printable, RFC 2047 encoded words in headers and RFC 2231
// filenames. Bodies stay as bytes; `text` is offered for text parts (decoded by their charset).

const latin1Bytes = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
const decodeCharset = (bytes, cs) => { try { return new TextDecoder(cs || 'utf-8').decode(bytes); } catch (e) { return new TextDecoder('utf-8').decode(bytes); } };

function b64Bytes(s) {
  const clean = String(s).replace(/[^A-Za-z0-9+/=]/g, '');
  const bin = typeof atob === 'function' ? atob(clean) : Buffer.from(clean, 'base64').toString('latin1');
  return latin1Bytes(bin);
}
function qpBytes(s) {
  const t = String(s).replace(/=\r?\n/g, '');
  const out = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) { out.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else out.push(t.charCodeAt(i) & 0xff);
  }
  return new Uint8Array(out);
}
// =?charset?B|Q?…?= in header values.
export function decodeWords(v) {
  return String(v || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=(\s+(?==\?))?/g, (m, cs, enc, txt) => {
    const bytes = enc.toUpperCase() === 'B' ? b64Bytes(txt) : qpBytes(txt.replace(/_/g, ' '));
    return decodeCharset(bytes, cs);
  });
}

function splitHead(raw) {
  const i = raw.search(/\r?\n\r?\n/);
  if (i < 0) return { head: raw, body: '' };
  const sep = raw.slice(i).match(/^\r?\n\r?\n/)[0];
  return { head: raw.slice(0, i), body: raw.slice(i + sep.length) };
}
function parseHeaders(head) {
  const h = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const c = line.indexOf(':'); if (c <= 0) continue;
    const k = line.slice(0, c).trim().toLowerCase();
    const v = line.slice(c + 1).trim();
    h[k] = h[k] == null ? v : h[k];
  }
  return h;
}
function param(value, name) {
  const v = String(value || '');
  const star = new RegExp(name + "\\*=([^']*)'[^']*'([^;]+)", 'i').exec(v); // RFC 2231
  if (star) { try { return decodeURIComponent(star[2].trim()); } catch (e) { return star[2].trim(); } }
  const m = new RegExp(name + '\\s*=\\s*("([^"]*)"|[^;\\s]+)', 'i').exec(v);
  return m ? decodeWords(m[2] != null ? m[2] : m[1]) : null;
}

function parseEntity(raw, id) {
  const { head, body } = splitHead(raw);
  const headers = parseHeaders(head);
  for (const k of ['subject', 'from', 'to']) if (headers[k]) headers[k] = decodeWords(headers[k]);
  const ct = headers['content-type'] || 'text/plain';
  const contentType = ct.split(';')[0].trim().toLowerCase();
  const node = { id, headers, contentType };
  if (contentType.startsWith('multipart/')) {
    const boundary = param(ct, 'boundary');
    node.parts = [];
    if (boundary) {
      const chunks = body.split(new RegExp('\\r?\\n?--' + boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:--)?[ \\t]*(?:\\r?\\n|$)'));
      const inner = chunks.slice(1, -1).length ? chunks.slice(1, -1) : chunks.slice(1);
      inner.filter((c) => c.trim()).forEach((c, i) => node.parts.push(parseEntity(c, id ? id + '.' + (i + 1) : String(i + 1))));
    }
    return node;
  }
  const enc = (headers['content-transfer-encoding'] || '').toLowerCase();
  const raw2 = body.replace(/\r?\n$/, '');
  node.bytes = enc === 'base64' ? b64Bytes(raw2) : enc === 'quoted-printable' ? qpBytes(raw2) : latin1Bytes(raw2);
  node.filename = param(headers['content-disposition'], 'filename') || param(ct, 'name') || undefined;
  if (contentType.startsWith('text/')) node.text = decodeCharset(node.bytes, param(ct, 'charset')).replace(/\r\n/g, '\n').trim();
  return node;
}

// The whole message: { headers, contentType, parts | bytes }. A single-part message's own body is part "1".
export function parseMime(raw) {
  const root = parseEntity(String(raw), '');
  if (!root.parts) { const leaf = { ...root, id: '1' }; return { headers: root.headers, contentType: root.contentType, parts: [leaf] }; }
  return root;
}
// A part by its IMAP number ("2", "1.2"), or null.
export function mimePart(msg, id) {
  const walk = (n) => { for (const p of n.parts || []) { if (p.id === String(id)) return p; const r = walk(p); if (r) return r; } return null; };
  return walk(msg);
}
// Every leaf part, in order.
export function mimeLeaves(msg) {
  const out = [];
  const walk = (n) => { for (const p of n.parts || []) { if (p.parts) walk(p); else out.push(p); } };
  walk(msg);
  return out;
}
