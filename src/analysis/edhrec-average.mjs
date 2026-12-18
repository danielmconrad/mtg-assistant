// The deck beside its commander's average EDHREC deck: lands, basics and card types, as the cached page
// counts them. EDHREC's averages describe what's popular, not what's right, so this is a comparison, not
// a target.
import { isBasic, isLand } from '../core/card.mjs';
import { AVERAGE_FIELDS } from '../core/edhrec.mjs';

// This deck's count for each of EDHREC's average fields.
function deckCounts(deck, index, stats) {
  let basic = 0;
  for (const entry of deck.mainboard) {
    const { card } = index.lookup(entry);
    if (card && isLand(card) && isBasic(card)) basic += entry.quantity;
  }
  const typeCount = (type) => stats.types.get(type[0].toUpperCase() + type.slice(1)) ?? 0;
  return {
    land: stats.lands,
    basic,
    nonbasic: stats.lands - basic,
    ...Object.fromEntries(
      AVERAGE_FIELDS.filter((field) => !['land', 'basic', 'nonbasic'].includes(field)).map((field) => [
        field,
        typeCount(field),
      ]),
    ),
  };
}

// pages are the commanders' cached EDHREC pages as { commander, page }.
export function averageDeckLines(deck, index, stats, pages, commanderCount) {
  if (!commanderCount) return [];
  if (!pages.length) return ['EDHREC average deck: no page cached for the commanders; refresh_edhrec fetches one.'];
  const counts = deckCounts(deck, index, stats);
  return pages.map(({ commander, page }) => {
    if (!page.averages) {
      return `EDHREC average deck for ${commander}: cached before averages were kept; refresh_edhrec to compare.`;
    }
    const fields = AVERAGE_FIELDS.filter((field) => field in page.averages)
      .filter((field) => page.averages[field] || counts[field])
      .map((field) => `${field} ${counts[field]} (average ${page.averages[field]})`);
    return `This deck beside EDHREC's average ${commander} deck (${page.decks.toLocaleString('en-US')} decks, fetched ${page.fetchedAt.slice(0, 10)}): ${fields.join(', ')}`;
  });
}
