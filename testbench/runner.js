// Runs a testbench scenario: a list of steps, each a command sent to Habeas with what its answer must hold.
// Pure — `call(cmd, args)` is handed in — so the page uses it against the extension and the tests against a fake.
//
// A step: { cmd, args?, expect?, save? }
//   args    values starting with "$" are replaced by an input or a value saved by an earlier step
//   expect  { "dotted.path": value | { exists: true|false } | { min: n } }
//   save    { name: "dotted.path" } — keeps a value from this answer for later steps

export function getPath(obj, path) {
  let v = obj;
  for (const k of String(path).split('.')) { if (v == null) return undefined; v = v[k]; }
  return v;
}

const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

function check(res, expect) {
  for (const [path, want] of Object.entries(expect || {})) {
    const got = getPath(res, path);
    if (want && typeof want === 'object' && !Array.isArray(want)) {
      if ('exists' in want && (got !== undefined) !== want.exists) return `${path}: expected ${want.exists ? 'a value' : 'nothing'}, got ${show(got)}`;
      if ('min' in want && !(typeof got === 'number' && got >= want.min)) return `${path}: expected at least ${want.min}, got ${show(got)}`;
    } else if (got !== want) return `${path}: expected ${show(want)}, got ${show(got)}`;
  }
  return null;
}

function fill(args, vars) {
  const out = {};
  for (const [k, v] of Object.entries(args || {})) out[k] = typeof v === 'string' && v.startsWith('$') ? vars[v.slice(1)] : v;
  return out;
}

export async function runScenario(scenario, call, inputs = {}, onStep = () => {}) {
  const vars = { ...inputs };
  const steps = [];
  for (const st of scenario.steps) {
    const args = fill(st.args, vars);
    const t0 = Date.now();
    let res, why = null;
    try { res = await call(st.cmd, args); } catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
    why = check(res, st.expect);
    if (!why) for (const [name, path] of Object.entries(st.save || {})) {
      const v = getPath(res, path);
      if (v === undefined) { why = `${name}: nothing at ${path}`; break; }
      vars[name] = v;
    }
    const step = { cmd: st.cmd, args, ok: !why, why, res, ms: Date.now() - t0 };
    steps.push(step);
    onStep(step);
    if (why) return { id: scenario.id, ok: false, steps };
  }
  return { id: scenario.id, ok: true, steps };
}
