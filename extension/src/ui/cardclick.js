// What a click on an Archive document card does, and what a document's "⋯" options menu offers. Pure — no DOM —
// so the decisions are testable apart from the page that draws them.

// selecting: the Archive is in multi-selection mode. onMenu: the click landed on the card's "⋯" button.
// → 'menu' (open the card's options), 'toggle' (add/remove it from the selection) or 'open' (its details).
export function cardClickAction({ selecting, onMenu }) {
  if (selecting) return 'toggle';
  return onMenu ? 'menu' : 'open';
}

// The options for ONE document. The same menu is offered wherever the document is shown, minus what would be
// pointless there:
//   where 'card'    → view its file(s), send it, select several (batch actions), details
//   where 'drawer'  → view its file(s), send it                  (the details are already open)
//   where 'preview' → send it                                    (the file is already on screen)
// sinks: the destinations this source can be sent to. files: [{ sink, ext }] — each file of it a destination holds.
export function docMenuItems({ sinks, files, where = 'card' } = {}) {
  const items = [];
  if (where !== 'preview') for (const f of files || []) items.push({ act: 'view', sink: f.sink, ext: f.ext });
  for (const s of sinks || []) items.push({ act: 'send', sink: s.id });
  if (where === 'card') items.push({ act: 'select' }, { act: 'open' });
  return items;
}
