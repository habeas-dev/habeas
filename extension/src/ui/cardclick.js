// What a click on an Archive document card does. Pure — no DOM — so the decision is testable apart from the page.
// selecting: the Archive is in multi-selection mode. onCheckbox: the click landed on the card's checkbox, which
// is always on show. → 'toggle' (add/remove it from the selection, starting one if needed) or 'open' (details).
export function cardClickAction({ selecting, onCheckbox }) {
  return selecting || onCheckbox ? 'toggle' : 'open';
}
