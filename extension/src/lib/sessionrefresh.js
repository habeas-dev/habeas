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

// io: create({url, active}) → {id}, remove(id), load() → auth, sleep(ms), now()? , timeoutMs?
export async function refreshMailSession(def, tab, io) {
  if (!tab || !tab.url) return false;
  let url;
  try { const u = new URL(tab.url); u.hash = ''; url = u.toString(); } catch (e) { return false; }
  const now = io.now || (() => Date.now());
  const limit = io.timeoutMs || 25000;
  const before = snapshot(def, await io.load());
  const created = await io.create({ url, active: false });
  const start = now();
  try {
    while (now() - start < limit) {
      await io.sleep(500);
      const auth = await io.load();
      if (hasSession(def, auth) && snapshot(def, auth) !== before) return true;
    }
    return false;
  } finally {
    if (created && created.id != null) await io.remove(created.id).catch(() => {});
  }
}
