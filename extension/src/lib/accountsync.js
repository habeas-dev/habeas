// The I/O half of account continuity (lib/accountlineage.js is the pure half). A listing hands the accounts the
// site lists now to `select`, which reconciles them with what the datasource remembers, persists what it learned
// (accounts seen, card lineage, a successor joining the selection, new accounts awaiting an answer) and returns
// the accounts to list. Shared by the page-side lister and the background runner so both behave the same.
import { reconcileGroups } from './accountlineage.js';
import { groupLabelOf } from '../sinks/format.js';
import { getConfig, saveConfig } from './config.js';

// ds is updated in place, so a second stream of the same source sees what the first one learned.
// storedLabels() (per call: each stream has its own archive) is only called when an account appears that nothing
// remembers — reading the archive is not free.
export function makeGroupSync(ds, { persist } = {}) {
  const notices = { successors: [], newGroups: [] };
  async function select(live, storedLabels) {
    const L = (live || []).filter((g) => g && g.id != null && g.id !== '').map((g) => ({ id: String(g.id), label: groupLabelOf(g) }));
    const seen = Array.isArray(ds.groupsSeen) ? ds.groupsSeen : null;
    const unfamiliar = !seen || L.some((g) => !seen.some((s) => s.label === g.label));
    let stored = [];
    if (unfamiliar && storedLabels) { try { stored = (await storedLabels()) || []; } catch (e) { stored = []; } }
    const r = reconcileGroups({
      live: L, allowIds: ds.groups, allowLabels: ds.groupLabels, seen: ds.groupsSeen, storedLabels: stored,
      lineage: ds.groupLineage, hidden: ds.groupsHidden, pending: ds.groupsPending,
    });
    if (r.changed) {
      Object.assign(ds, r.patch);
      if (persist) { try { await persist(r.patch); } catch (e) { /* best effort: the next listing learns it again */ } }
    }
    notices.successors.push(...r.successors);
    notices.newGroups.push(...r.newGroups);
    if (!r.include) return live;
    const keep = new Set(r.include.map((g) => g.id + '\u0001' + g.label));
    return live.filter((g) => keep.has(String(g.id) + '\u0001' + groupLabelOf(g)));
  }
  return { select, notices };
}

// Write a patch onto the stored datasource (re-read first, so it does not overwrite other changes).
export async function persistDsPatch(dsId, patch) {
  if (!dsId || !patch) return;
  const cfg = await getConfig();
  const d = (cfg.datasources || []).find((x) => x.id === dsId);
  if (!d) return;
  Object.assign(d, patch);
  await saveConfig(cfg);
}

// The labels the archive holds for a list of stored records.
export const labelsOfRecords = (recs) => [...new Set((recs || []).map((r) => r && r.group).filter(Boolean).map(String))];
