// Safety check for regular expressions that travel as DATA — subject templates of derived sources, which can
// be shared through the catalog (EMAIL-SOURCE.md §10). A shared expression could be crafted to backtrack
// catastrophically and freeze the extension on an ordinary subject line, so only a conservative subset is
// accepted: bounded length, anchored at both ends, no backreferences and no quantified group that itself
// contains a quantifier (the shape behind exponential backtracking). Generated templates always pass.
// Returns null when acceptable, else the reason.
export const MAX_TEMPLATE_LENGTH = 300;

export function unsafeReason(src, { anchored = true } = {}) {
  if (typeof src !== 'string' || !src) return 'empty';
  if (src.length > MAX_TEMPLATE_LENGTH) return 'longer than ' + MAX_TEMPLATE_LENGTH + ' characters';
  try { new RegExp(src); } catch (e) { return 'not a valid regular expression'; }
  if (anchored && (!src.startsWith('^') || !/(^|[^\\])\$$/.test(src))) return 'must be anchored with ^ and $';
  if (/\\[1-9]|\\k</.test(src)) return 'backreferences are not allowed';
  // Walk the groups: a group that contains a quantifier and is itself quantified is refused.
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { const j = src.indexOf(']', i + 2); if (j < 0) break; i = j; continue; } // a class quantifies nothing
    if (c === '(') { stack.push({ q: false }); continue; }
    if (c === ')') {
      const g = stack.pop() || { q: false };
      const next = src[i + 1];
      const quantified = next === '*' || next === '+' || next === '{' || next === '?';
      if (g.q && quantified && next !== '?') return 'nested quantifiers are not allowed';
      if (stack.length && (g.q || quantified)) stack[stack.length - 1].q = true;
      continue;
    }
    if ((c === '*' || c === '+' || c === '{') && stack.length) stack[stack.length - 1].q = true;
  }
  return null;
}
export const isSafeTemplate = (src) => unsafeReason(src) === null;
