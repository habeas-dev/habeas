// The testbench page: sends commands to Habeas through its content-script bridge (window.postMessage, localhost
// only) and runs the scenarios. `window.habeasTest(cmd, args)` is there for driving it from the console.
import { runScenario } from './runner.js';
import { SCENARIOS } from './scenarios.js';

const $ = (id) => document.getElementById(id);
const pending = new Map();
let seq = 0;

window.addEventListener('message', (ev) => {
  const d = ev.data;
  if (ev.source !== window || !d || d.__habeasTest !== 'res' || !pending.has(d.id)) return;
  pending.get(d.id)(d.response);
  pending.delete(d.id);
});

// Long timeout: a session renewal alone may take a minute.
export function call(cmd, args = {}, timeoutMs = 150000) {
  const id = 'tb' + (++seq) + '-' + Date.now();
  return new Promise((resolve) => {
    const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'no answer from Habeas (bridge missing, or the extension is reloading)' }); }, timeoutMs);
    pending.set(id, (r) => { clearTimeout(timer); resolve(r); });
    window.postMessage({ __habeasTest: 'req', id, cmd, args }, location.origin);
  });
}
window.habeasTest = call;

const out = (label, value) => { $('out').textContent = `${new Date().toISOString()} ${label}\n` + JSON.stringify(value, null, 2) + '\n\n' + $('out').textContent; };

function fillSelect(sel, items, pick) {
  const keep = sel.value;
  sel.textContent = '';
  for (const it of items) { const o = document.createElement('option'); o.value = it.id; o.textContent = it.label; sel.append(o); }
  if (keep && items.some((i) => i.id === keep)) sel.value = keep;
  else { const p = items.find(pick); if (p) sel.value = p.id; }
}

async function connect() {
  const st = $('status');
  const r = await call('ping', {}, 4000);
  if (!r.ok) { st.textContent = 'Habeas is not answering: ' + (r.error || 'unknown'); st.className = 'bad'; return false; }
  st.textContent = `Habeas ${r.version} (${r.installType})`; st.className = 'ok';
  const [c, d] = await Promise.all([call('collections'), call('datasources')]);
  const boxes = [
    ...(c.collections || []).map((x) => ({ id: x.id, label: `${x.id} — ${x.provider}${x.session ? '' : ' (no session)'}` })),
    ...(c.webmails || []).map((x) => ({ id: x.id, label: `${x.id} (webmail)${x.session ? '' : ' (no session)'}` })),
  ];
  fillSelect($('in-collection'), boxes, (x) => /gmail/.test(x.id));
  fillSelect($('in-datasource'), (d.datasources || []).map((x) => ({ id: x.id, label: `${x.name || x.id} — ${x.id}` })), (x) => /curenerg/i.test(x.label));
  return true;
}

const inputs = () => ({ collection: $('in-collection').value, datasource: $('in-datasource').value });

function renderScenarios() {
  const tb = $('scenarios');
  for (const s of SCENARIOS) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><b>${s.id}</b><br><span class="muted"></span></td><td class="res" data-id="${s.id}">—</td><td><button>Run</button></td>`;
    tr.querySelector('.muted').textContent = s.title;
    tr.querySelector('button').addEventListener('click', () => runOne(s));
    tb.append(tr);
  }
}

async function runOne(s) {
  const cell = document.querySelector(`.res[data-id="${s.id}"]`);
  cell.className = 'res run'; cell.textContent = 'running…';
  const r = await runScenario(s, call, inputs(), (step) => { cell.textContent = `running… ${step.cmd} ${step.ok ? '✓' : '✗'}`; });
  const last = r.steps[r.steps.length - 1];
  cell.className = 'res ' + (r.ok ? 'pass' : 'fail');
  cell.textContent = r.ok ? `PASS (${r.steps.length} steps)` : `FAIL at ${last.cmd}: ${last.why}`;
  out(`scenario ${s.id} → ${r.ok ? 'PASS' : 'FAIL'}`, r);
  return r;
}

$('run-all').addEventListener('click', async () => { for (const s of SCENARIOS) await runOne(s); });
$('refresh').addEventListener('click', connect);
$('reload').addEventListener('click', async () => {
  out('reload', await call('reload'));
  $('status').textContent = 'Reloading Habeas…'; $('status').className = '';
  setTimeout(async () => { for (let i = 0; i < 20 && !(await connect()); i++) await new Promise((r) => setTimeout(r, 1000)); }, 2000);
});
$('send').addEventListener('click', async () => {
  let args = {};
  try { args = $('args').value.trim() ? JSON.parse($('args').value) : {}; } catch (e) { out('bad JSON in args', String(e)); return; }
  out(`${$('cmd').value} ${JSON.stringify(args)}`, await call($('cmd').value.trim(), args));
});

renderScenarios();
// The bridge is injected at document_idle, after this module may have run: retry a few times.
(async () => { for (let i = 0; i < 10 && !(await connect()); i++) await new Promise((r) => setTimeout(r, 500)); })();
