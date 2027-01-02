// The pause between two requests to the same site. Habeas asks for what a person would open by hand, so it must not
// ask at machine speed: a site that sees hundreds of requests back to back may cut the session off. EVERY source is
// paced; one that needs another rhythm declares `throttle: { minMs, jitterMs }` (`minMs: 0` = no pause at all).
// Counted from one request's start to the next, so a site that takes longer than the pause to answer loses no time.
export const pacing = { default: { minMs: 250, jitterMs: 150 } };
export const paceOf = (adapter) => (adapter ? adapter.throttle || pacing.default : null);

const NEXT = new Map(); // host → the last turn given out (ms)
export async function pace(throttle, url) {
  if (!throttle || !(throttle.minMs > 0)) return;
  let host = ''; try { host = new URL(url).host; } catch (e) {}
  const gap = throttle.minMs + (throttle.jitterMs > 0 ? Math.random() * throttle.jitterMs : 0); // no tell-tale exact cadence
  const now = Date.now();
  // The turn is taken before waiting: requests made at the same time queue up instead of leaving together.
  const turn = NEXT.has(host) ? Math.max(now, NEXT.get(host) + gap) : now;
  NEXT.set(host, turn);
  if (turn > now) await new Promise((r) => setTimeout(r, turn - now));
}
