// Preloaded by `npm test`: the default pause between requests would only slow down the simulated sites. Its own tests
// (pacing.test.mjs) set it back.
import { pacing } from '../src/lib/pacing.js';
pacing.default = null;
pacing.busy = { max: 4, baseMs: 1 }; // nor wait for a busy site
