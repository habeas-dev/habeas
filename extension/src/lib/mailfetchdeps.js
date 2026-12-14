// The real browser pieces fetchFromMailbox needs, for extension pages and the background alike: the open
// webmail tab's page-context fetch, that tab (to know its account), and the captured session headers.
import { chrome } from './ext.js';
import { resolveSiteFetch } from './pagefetch.js';
import { loadAuth } from './authstore.js';

export const mailDeps = () => ({
  resolveNet: (def) => resolveSiteFetch(def),
  getTab: async (id) => { try { return await chrome.tabs.get(id); } catch (e) { return null; } },
  loadAuth: (def) => loadAuth(def),
});
