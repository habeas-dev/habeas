// Testbench scenarios — data, run by runner.js. `inputs` are chosen on the page (a mailbox, a source).
// Read-only in the mailbox: they search, read and download; the only thing they change is Habeas's own
// captured session, which the webmail tab captures again on its next request.

export const SCENARIOS = [
  {
    id: 'status',
    title: 'Habeas answers and says what it sees',
    inputs: [],
    steps: [
      { cmd: 'ping', expect: { ok: true, installType: 'development' } },
      { cmd: 'collections', expect: { ok: true } },
      { cmd: 'log', args: { limit: 10 }, expect: { ok: true } },
    ],
  },
  {
    id: 'gmail-stale-session',
    title: 'A stale webmail session is renewed and the PDF opens',
    inputs: ['collection', 'datasource'],
    steps: [
      { cmd: 'stale-session', args: { collection: '$collection' }, expect: { ok: true, keys: { min: 1 } } },
      { cmd: 'records', args: { datasource: '$datasource', mail: true, limit: 1 }, expect: { ok: true }, save: { rec: 'records.0.id' } },
      { cmd: 'open-mail-pdf', args: { datasource: '$datasource', id: '$rec' }, expect: { ok: true, pdf: true, 'renewals.0.captured': true } },
      { cmd: 'collections', expect: { ok: true } },
    ],
  },
  {
    id: 'gmail-missing-session',
    title: 'With no captured session, it gets one and the PDF opens',
    inputs: ['collection', 'datasource'],
    steps: [
      { cmd: 'forget-session', args: { collection: '$collection' }, expect: { ok: true } },
      { cmd: 'records', args: { datasource: '$datasource', mail: true, limit: 1 }, expect: { ok: true }, save: { rec: 'records.0.id' } },
      { cmd: 'open-mail-pdf', args: { datasource: '$datasource', id: '$rec' }, expect: { ok: true, pdf: true, 'renewals.0.captured': true } },
    ],
  },
  {
    id: 'mail-session-renewal',
    title: 'The background tab captures fresh session headers',
    inputs: ['collection'],
    steps: [
      { cmd: 'mail-session', args: { collection: '$collection' }, expect: { ok: true, 'trace.injected': true, 'trace.captured': true } },
    ],
  },
];
