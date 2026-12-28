// Wait for a page of the browser context whose URL matches. TEST ONLY.
// Polls instead of waitForEvent('page', { predicate }): that event fires once, when the window opens, and its
// URL may still be about:blank then, so the predicate says no and the window is never looked at again.
export async function waitForPage(context, matches, { timeout = 15000, every = 50 } = {}) {
  const until = Date.now() + timeout;
  for (;;) {
    const page = context.pages().find(matches);
    if (page) return page;
    if (Date.now() >= until) throw new Error(`No matching page opened within ${timeout} ms`);
    await new Promise((r) => setTimeout(r, every));
  }
}
