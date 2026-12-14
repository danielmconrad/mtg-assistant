// How a card fits a deck's commanders by their cached EDHREC pages: the share of each commander's decks
// that play it, and its lift (how much more often than in other decks that could play it; 1 is chance)
// or, on pages cached before lift was read, its synergy. Evidence of fit with this commander, not a verdict.
import { normalizeName } from '../core/card.mjs';

// One entry per page: { commander, listed, inclusion, lift, synergy }.
export function cardFit(pages, card) {
  return pages.map(({ commander, page }) => {
    const listing = page.cards.find((candidate) => normalizeName(candidate.name) === normalizeName(card.name));
    if (!listing) return { commander, listed: false };
    const inclusion = listing.potential ? listing.decks / listing.potential : null;
    return { commander, listed: true, inclusion, lift: listing.lift ?? null, synergy: listing.synergy };
  });
}

const percent = (value) => `${Math.round(value * 100)}%`;

// e.g. "in 30% of Kwia decks, lift 1.72", or "not on Kwia's page".
export function fitText({ commander, listed, inclusion, lift, synergy }) {
  if (!listed) return `not on ${commander}'s page`;
  const share = inclusion === null ? 'in an unknown share' : `in ${percent(inclusion)}`;
  const strength = lift === null ? `synergy ${percent(synergy)}` : `lift ${lift.toFixed(2)}`;
  return `${share} of ${commander} decks, ${strength}`;
}

// The best fit across a deck's pages, for sorting: lift, else 1 + synergy (synergy is centered on 0, lift
// on 1), and -Infinity for a card no page lists.
export const fitScore = (fits) =>
  Math.max(
    -Infinity,
    ...fits.filter(({ listed }) => listed).map(({ lift, synergy }) => (lift === null ? 1 + synergy : lift)),
  );
