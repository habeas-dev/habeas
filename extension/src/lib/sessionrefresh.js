// Fresh webmail session headers, without touching the user's own tab. The headers a webmail's page sends (and
// Habeas replays) are captured only when that page makes a request; they are gone after the extension reloads
// and they expire. So: open the same page in a BACKGROUND tab, let it load and make its requests, wait until the
// capture holds headers different from the ones we had, and close the tab. Never reloads the user's tab (they may
// be in the middle of writing). Pure orchestration: the browser calls come in `io`.
import { hasSession } from './collection.js';

const snapshot = (def, auth) => {
  const need = ((def && def.auth && def.auth.replayHeaders) || []).map((h) => String(h).toLowerCase());
  const m = {};
  for (const [k, v] of Object.entries((auth && auth.merged) || {})) m[k.toLowerCase()] = v;
  return need.map((h) => String(m[h] ?? '')).join('\u0000');
};

// A webmail whose first page sends no request worth capturing (Gmail renders it from embedded data) declares
// `session.nudge`: fragments that make its page search, set on the background tab once loaded (no reload).
// io: create({url, active}) → {id}, remove(id), load() → auth, sleep(ms), getTab(id)?, update(id, {url})?,
//     inject(id)? (puts the capture scripts in the tab once it has loaded: never rely on their registration),
//     trace(report)? (how far it got: loaded, injected/injectError, nudges, captured, ms — for the activity log),
//     now()?, timeoutMs?, nudgeEvery? (ms between searches, default 2000: time for the page to answer)
export async function refreshMailSession(def, tab, io) {
  if (!tab || !tab.url) return false;
  let url;
  try { const u = new URL(tab.url); u.hash = ''; url = u.toString(); } catch (e) { return false; }
  const now = io.now || (() => Date.now());
  // Generous: a background tab is throttled, and Gmail ignores searches until it has finished starting up.
  const limit = io.timeoutMs || 60000;
  const before = snapshot(def, await io.load());
  const created = await io.create({ url, active: false });
  const start = now();
  const nudges = (def.session && def.session.nudge) || [];
  let n = 0, lastNudge = -Infinity, injected = false;
  const rep = { loaded: false, injected: false, injectError: null, nudges: 0, captured: false };
  const done = (ok) => { if (io.trace) io.trace({ ...rep, ok, ms: now() - start }); return ok; };
  const every = io.nudgeEvery ?? 2000;
  try {
    while (now() - start < limit) {
      await io.sleep(500);
      const auth = await io.load();
      if (hasSession(def, auth) && snapshot(def, auth) !== before) { rep.captured = true; return done(true); }
      if (nudges.length && io.update && io.getTab && created && created.id != null) {
        const t = await io.getTab(created.id).catch(() => null);
        if (t && t.status === 'complete') rep.loaded = true;
        if (t && t.status === 'complete' && !injected && io.inject) { injected = true; try { await io.inject(created.id); rep.injected = true; } catch (e) { rep.injectError = String((e && e.message) || e).slice(0, 200); } }
        if (t && t.status === 'complete' && now() - lastNudge >= every) {
          lastNudge = now();
          rep.nudges++;
          await io.update(created.id, { url: url + nudges[n++ % nudges.length] }).catch(() => {});
        }
      }
    }
    return done(false);
  } finally {
    if (created && created.id != null) await io.remove(created.id).catch(() => {});
  }
}
