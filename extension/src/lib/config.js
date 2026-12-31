import { chrome } from './ext.js';
// Config store: datasources / sinks / routes as a versioned JSON in storage.local.
// Local-first: nothing here leaves the browser. Secrets live elsewhere (secrets.js).
const KEY = 'habeas:config';
const DEFAULT = { version: 1, datasources: [], sinks: [], routes: [], schedules: [] };

export async function getConfig() {
  const o = await chrome.storage.local.get(KEY);
  return o[KEY] || structuredClone(DEFAULT);
}
export async function saveConfig(cfg) {
  await chrome.storage.local.set({ [KEY]: cfg });
}
// What the user took out of this device, by kind, so the copy shared with their other computers (lib/configsync.js)
// does not bring it back. Call with the list as it was before; an id that is in the list again is forgotten.
export function noteRemoved(cfg, kind, before) {
  const has = new Set((cfg[kind] || []).map((x) => x.id));
  const was = ((cfg.removed || {})[kind] || []);
  cfg.removed = { ...(cfg.removed || {}), [kind]: [...new Set([...was, ...(before || []).map((x) => x.id)])].filter((id) => !has.has(id)) };
  return cfg;
}
export const isRemoved = (cfg, kind, id) => (((cfg.removed || {})[kind]) || []).includes(id) && !(cfg[kind] || []).some((x) => x.id === id);

export async function upsert(kind, item) {
  const cfg = await getConfig();
  const arr = cfg[kind];
  const i = arr.findIndex((x) => x.id === item.id);
  if (i >= 0) arr[i] = item; else arr.push(item);
  if (((cfg.removed || {})[kind] || []).includes(item.id)) noteRemoved(cfg, kind, []);
  await saveConfig(cfg);
  return cfg;
}
export async function remove(kind, id) {
  const cfg = await getConfig();
  const before = cfg[kind];
  cfg[kind] = before.filter((x) => x.id !== id);
  noteRemoved(cfg, kind, before);
  await saveConfig(cfg);
  return cfg;
}
