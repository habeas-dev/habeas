// The real browser pieces fetchFromMailbox needs, for extension pages and the background alike: the open
// webmail tab's page-context fetch, that tab (to know its account), the captured session headers, and a way to
// get fresh ones (a background tab of the same webmail page — lib/sessionrefresh.js).
import { chrome } from './ext.js';
import { resolveSiteFetch } from './pagefetch.js';
import { loadAuth } from './authstore.js';
import { refreshMailSession } from './sessionrefresh.js';

const inflight = new Map(); // one refresh per webmail at a time: concurrent callers share it
export function browserRefreshSession(def, { trace } = {}) {
  if (inflight.has(def.id)) return inflight.get(def.id);
  const job = (async () => {
    const net = await resolveSiteFetch(def);
    let tab = null; try { tab = net ? await chrome.tabs.get(net.tabId) : null; } catch (e) { tab = null; }
    return refreshMailSession(def, tab, {
      create: (o) => chrome.tabs.create(o), remove: (id) => chrome.tabs.remove(id),
      getTab: (id) => chrome.tabs.get(id), update: (id, o) => chrome.tabs.update(id, o),
      // The capture scripts, put in directly: their registration may be missing (it was, on a real profile), and
      // this tab is ours. Bridge first (it listens), then the hook in the page's world, which announces itself.
      inject: async (id) => {
        await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/bridge.js'] });
        await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/hook.js'], world: 'MAIN' });
      },
      load: () => loadAuth(def), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), trace,
    });
  })().catch(() => false).finally(() => inflight.delete(def.id));
  inflight.set(def.id, job);
  return job;
}

export const mailDeps = () => ({
  resolveNet: (def) => resolveSiteFetch(def),
  getTab: async (id) => { try { return await chrome.tabs.get(id); } catch (e) { return null; } },
  loadAuth: (def) => loadAuth(def),
  // Run by the background, not this page: the capture happens there, and the worker must be awake for it.
  refreshSession: async (def) => { const r = await chrome.runtime.sendMessage({ type: 'habeas:mail-session', def: def.id }).catch(() => null); return !!(r && r.ok); },
});
