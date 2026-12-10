// The Archive's notice for accounts a grouped source lists that the saved selection leaves out (a new card, a
// new account): announced instead of silently skipped, with the two possible answers. Pure: returns HTML.
export function accNoticeHtml(ds, name, t, esc) {
  const pending = (ds && Array.isArray(ds.groupsPending) ? ds.groupsPending : []).filter((g) => g && g.label);
  if (!pending.length) return '';
  return `<div class="accnotice" role="status">${pending.map((g) =>
    `<div class="accrow"><span class="grow">🆕 ${esc(t('archive_acc_new_banner', [name, g.label]))}</span>`
    + `<button class="savebtn" data-accinc="${esc(g.label)}">${esc(t('archive_acc_include'))}</button>`
    + `<button class="refbtn" data-accout="${esc(g.label)}">${esc(t('archive_acc_ignore'))}</button></div>`).join('')}</div>`;
}

// One line saying what account continuity did during a listing (a card followed to its successor, new accounts
// left out of the selection), for the page's status bar. '' when it did nothing.
export function accountNoticeText(accounts, name, t) {
  if (!accounts) return '';
  const parts = (accounts.successors || []).map((s) => t('notify_card_successor', [name, s.to, s.from]));
  const fresh = (accounts.newGroups || []).map((g) => g.label).filter(Boolean);
  if (fresh.length) parts.push(t('notify_account_new', [name, fresh.join(', ')]));
  return parts.join(' ');
}
