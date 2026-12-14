// What a source calls its groups in the interface (EMAIL-SOURCE.md §13): accounts for a bank, cards for a card
// issuer, contracts for a utility. A source says so with `groupNoun`; the default is "account". Text keys get a
// suffix (`accounts_pick_title` → `accounts_pick_title_contract`) so each language words it properly.
const NOUNS = new Set(['account', 'card', 'contract']);
export const groupNounOf = (adapters) => { for (const a of [].concat(adapters || [])) if (a && NOUNS.has(a.groupNoun)) return a.groupNoun; return 'account'; };
export const nounKey = (key, adapters) => { const n = groupNounOf(adapters); return n === 'account' ? key : key + '_' + n; };
