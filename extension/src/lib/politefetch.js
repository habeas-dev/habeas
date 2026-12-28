// A fetch that goes no faster than the service allows. At most `max` requests are in the air; a 429 (or 503) makes
// EVERY request wait what the service says (Retry-After), since refused ones count against the limit too, and the
// refused one is asked again a few times. What still fails is returned as it came: the caller decides what it means.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function politeFetch(fetcher, { max = 8, retries = 3, maxWaitMs = 15000 } = {}) {
  let inAir = 0, resumeAt = 0;
  const queue = [];
  const enter = () => (inAir < max ? (inAir++, Promise.resolve()) : new Promise((r) => queue.push(r)));
  const leave = () => { const next = queue.shift(); if (next) next(); else inAir--; }; // hand the place over, or free it
  return async (url, init) => {
    for (let n = 0; ; n++) {
      await enter();
      let r;
      try {
        while (resumeAt > Date.now()) await sleep(resumeAt - Date.now());
        r = await fetcher(url, init);
      } finally { leave(); }
      if ((r.status !== 429 && r.status !== 503) || n >= retries) return r;
      const said = Number((r.headers && r.headers.get && r.headers.get('Retry-After')) || NaN);
      const wait = (said > 0 ? said * 1000 : said === 0 ? 0 : 1000 * 2 ** n) + 50 + Math.random() * 200; // not all back at once
      if (wait > maxWaitMs) return r;
      resumeAt = Math.max(resumeAt, Date.now() + wait);
    }
  };
}
