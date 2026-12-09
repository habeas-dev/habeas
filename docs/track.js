// habeas.dev conversion events that Umami's data attributes cannot express on their own, because an
// attribute fires one event per click. Named like every other project's site, so one Umami view reads all:
//   store    {store, item}  a click towards an extension store. Sent ALONGSIDE `install` (which the
//                           data attributes still send): the per-guide funnel is keyed on `install`.
//   outbound {domain}       a link that leaves the site and has no event of its own. Only the domain:
//                           the path of a GitHub file says nothing worth keeping.
// Nothing here runs unless Umami itself loaded; a blocked tracker means no events, never an error.
(function () {
  function onClick(ev) {
    if (ev.type === 'auxclick' && ev.button !== 1) return; // middle click opens the link; right click does not
    const a = ev.target && ev.target.closest && ev.target.closest('a[href]');
    const umami = window.umami;
    if (!a || !umami || typeof umami.track !== 'function') return;
    const own = a.getAttribute('data-umami-event');
    if (own === 'install') { umami.track('store', { store: a.getAttribute('data-umami-event-store') || '', item: 'habeas' }); return; }
    if (own) return; // already measured by its own event
    let url;
    try { url = new URL(a.href, window.location.href); } catch (e) { return; }
    if (!/^https?:$/.test(url.protocol) || url.host === window.location.host || /(^|\.)habeas\.dev$/.test(url.hostname)) return;
    umami.track('outbound', { domain: url.hostname });
  }
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
})();
