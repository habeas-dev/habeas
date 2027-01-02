# Habeas testbench

A page served on localhost that drives an **unpacked** Habeas, so a fix can be reproduced and checked in a real
browser with a real session — by hand, or by an assistant driving the browser (Claude in Chrome cannot script
`chrome-extension://` pages, but it can script this one).

## Use

1. `npm run testbench` → http://localhost:8765/ (bound to 127.0.0.1 only; `TESTBENCH_PORT` to change it).
2. In Habeas: Settings → Advanced → **Let the localhost testbench drive Habeas**. The switch only appears on an
   unpacked install.
3. Open the page, choose the mailbox and the source, run a scenario or **Run all**.
   From the console: `await habeasTest('log', { kind: 'mail-session' })`.

## How it is locked

All three must hold, checked in the background (`extension/src/lib/testbench.js`):

- the install is unpacked (`management.getSelf().installType === 'development'`) — a store install never answers;
- the switch is on (`storage.local['habeas:testbench'] === true`, off by default);
- the message comes from a local origin, taken from the sender, never from the message.

The page reaches the background through the external-hooks bridge (`content/extbridge.js`), which relays test
messages only on localhost. Answers carry no session values and no files: header names, counts, sizes, a hash
prefix, the activity log.

## Commands

| Command | Args | Answer |
|---|---|---|
| `ping` | — | version, install type |
| `log` | `kind?`, `limit?` | newest activity-log entries |
| `datasources` | — | id, adapter, name of each source |
| `collections` | — | each mailbox: whether it has a session, which replayed headers are present or missing |
| `forget-session` | `collection` | drops the mailbox's captured session |
| `stale-session` | `collection` | replaces the replayed header values with junk, as an expired capture |
| `records` | `datasource`, `mail?`, `limit?` | record ids and dates (`mail`: only mailbox records with a file) |
| `open-mail-pdf` | `datasource`, `id` | opens the record's PDF from the mailbox like the Archive does: size, `%PDF` check, hash, any session renewals with their trace |
| `mail-session` | `collection` | runs a session renewal and returns its trace |
| `runs` | `datasource` | the run in flight and its phase, each route's waits, the tabs its requests could go through (host and path only) |
| `failures` | `datasource` | the source's requests that failed lately: step, status, host and path with ids masked |
| `search` | `dateFrom?`, `dateTo?`, `amount?`, `text?`, `source?` | how long the archive search takes, to the first result and in all; sources read and failed; how many entries matched (never which) |
| `sync` | `datasource` | runs the source now to its automatic route's destination — it really delivers; how it ended |
| `recover` | `datasource` | "Recover data from destination": completes the archive from the files already delivered, without the site; how many entries and how long |
| `reload` | — | answers, then reloads the extension |

## Scenarios

`scenarios.js` — data, run by `runner.js`. A step is `{ cmd, args, expect, save }`; `$name` in args takes an input
or a saved value. Add one per bug worth not seeing twice.
