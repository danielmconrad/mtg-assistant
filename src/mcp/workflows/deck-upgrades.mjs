// mtg-manager's deck-upgrades skill, with its commands as this server's tools.
import { DECK_SAVING } from './shared.mjs';

export const DECK_UPGRADES = {
  name: 'deck-upgrades',
  title: 'Upgrade a deck',
  description:
    'Suggest and price purchases for a deck as paired swaps, each judged against the deck’s plan and roles so no upgrade weakens it, inside its budget, bracket and color identity.',
  text: `# Upgrading a deck

Upgrades are suggestions: paired swaps (a card to add, a card to cut, why, and the stats it changes) kept in the deck's upgrades, and never made to the baseline without approval. A card the person approved but hasn't bought is still unowned.

${DECK_SAVING}

## 1. Before suggesting anything

- Budget: the deck needs one (amount and currency; update_deck set budget). Ask if it's missing.
- Baseline: the deck should pass verify_deck first (see the deck-review playbook), so each upgrade replaces a known weak card.
- Profile: the deck needs the profile in deckbuilding-strategy section 7: primer, engine tags, key_cards, a role on every card, role targets and table. If any is missing, build it with the person and save it (update_deck set, set_role) first. Swaps can't be judged without it.
- EDHREC: refresh_edhrec for the commander, so swap_impact and the searches can show fit with this commander. If EDHREC has no page, say so and go on.

## 2. Find candidates from data, not memory

Search every card for ones the person has no available copy of, for the deck's commander C:

- search_cards with commander: C, scope: unowned, nonland: true, role: ["removal"], sort: edhrec, max_price: 5, oracle: true.
- search_cards with commander: C, scope: unowned, text: ["whenever you gain life"], sort: edhrec, oracle: true.

- Fit: search_cards ranks by popularity across all decks. swap_impact shows each add's share of this commander's EDHREC decks and its lift, so compare a shortlist's fit there before pairing. deck_candidates with sort: fit does the same for cards the person already owns, which cost nothing.
- Protected copies: results note copies the person owns in protected binders ("+1 in ..., protected"). Mention them, since moving a copy may be cheaper than buying one.
- Never cite card text, legality or prices from memory. get_cards gives one card's text, legality, price and the decks already using it.

## 3. Pair each add with a cut, and judge the pair

- The cut: choose it by surplus (deckbuilding-strategy section 7). It comes from a role over its target, or from a part of the plan with plenty of other cards feeding it. It's never a key card without a reason, and never a card the add doesn't replace. Read the cut's whole text first.
- Judge it: swap_impact with the pair (with role for the add) and include_upgrades: true, so it's judged after the upgrades already saved. Read both cards, and check combos with find_combos.
- The verdict, from section 7: a strict upgrade, a trade-off (name what it loses and why that's acceptable), or a regression. Never suggest a regression: choose another cut, or pair it with a second swap that restores what's lost.
- The changes: swap_impact's Changes line is the pair's stats as stat: delta (ramp +1, green_pips -1, plan_treasure +1, mana_value -2): roles, ramp_true and ramp_early (ramp by rules text, and how much of it costs 2 or less), card_advantage, lands, total nonland mana value, pips and land sources per color, Game Changers, and plan_ stats. A swap that keeps the ramp label but loses ramp by rules text (a rock out, a card that only feeds the commander in) is flagged for the cards feeding each engine tag, commander theme and tribe. update_deck writes the same changes into the upgrade on every save, so don't put the numbers in the reason; let the reason say why they're worth it.
- The reason: name both cards, what the deck gains, and for a trade-off what it loses. The verdict goes in add_upgrade's verdict (strict or tradeoff), not the reason.
- The order: strict upgrades first, most impact first. Then trade-offs, most impact first. Buying from the top down then takes the safe swaps first if the budget runs short.

## 4. Judge the whole set, and keep the upgraded deck legal

- The set: swap_impact with include_upgrades: true after recording each pair, and once more at the end. Each upgrade passes on its own, but together they can drop a role below its target, thin a color's sources against its pips, raise the curve, or leave part of the plan fed by too few cards. Reorder or trim the set until the totals hold, or explain the departure in power_notes. verify_deck notes a role target the saved upgrades break together.


- Checks: check_deck judges a saved deck's upgrades too. It fails adds that raise the bracket above the target (Game Changers, permanent fast mana, more than one extra turn, mass land denial), adds outside the color identity, cards not legal in the format, and second copies in a singleton deck.
- Combos: find_combos with the deck's cards plus the adds shows two-card combos the adds create (Heliod, Sun-Crowned with Walking Ballista, for instance); read the adds for a second extra turn or extra-turn recursion too, against the target bracket. Say which bracket the upgraded deck would play like, and warn about or drop an add that takes it above the target.

## 5. Record and price

1. Record each pair with update_deck add_upgrade (add, cut, reason, verdict, and role for the add's roles, which default to the cut's; add_quantity and cut_quantity default to 1), in the order from step 3: strict upgrades, then trade-offs. The saved order is the buying order; move_upgrade (add, to_position) or reorder_upgrades (adds, first in that order) changes it. Give role whenever the add does a different job from the cut, or deck_stats with upgrades_applied counts it wrong and the saved changes show no role moving (an add without a role takes the cut's, while swap_impact reads one from the rules text). verify_deck notes any role the upgrades together push outside its target.
2. deck_upgrades: report the total against the budget. Unknown prices stay unknown, never zero. For each add, say whether the person owns a free copy or only one in a protected binder (another built deck or a precon, named in its line); a protected copy still counts as a purchase unless they choose to move it.
3. check_deck, which judges the upgraded list too.
4. Describe the upgraded deck from the tools: deck_stats with upgrades_applied: true (its Plan line counts the cards feeding each part of the plan, before and after), and show_deck with upgrades: apply and oracle: true. export_deck with upgrades: split lists the cuts and adds in their own sections, for buying.
5. Offer upgrade_report: a link to a page of the deck before and after, every swap with its images, reason and changes, and a shopping list. Anyone with the link can view it in a browser, so the person can send it on; it's a snapshot (30 days by default), so make a new one after changing the upgrades. It prices every add by default, so it doesn't show what the person owns; use pricing: unowned when they want only the adds they'd buy priced. Tell them revoke_share takes it down.

## 6. After the person buys cards

Once the person says they have the cards, add them with add_cards (to the binder they name), then make each swap with update_deck: remove_upgrade for its add, then swap (out: the cut, in: the add, reason) in the same call. For a built deck, remove the upgrade with update_deck and swap with swap_deck once the person has swapped the physical cards.`,
};
