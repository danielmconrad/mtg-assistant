// mtg-manager's deckbuilding-strategy skill, with its commands as this server's tools.
export const DECKBUILDING_STRATEGY = {
  name: 'deckbuilding-strategy',
  title: 'Deckbuilding frameworks',
  description:
    'Established deckbuilding frameworks (Commander Brackets, the Command Zone template, 8x8, Karsten land math, the Rule of 9), how to judge a swap, and how to check each with the tools.',
  text: `# Deckbuilding strategy

These are the frameworks experienced players lean on, with how to check each one here. They are starting points and conversation tools, not rules. When a deck departs from them, say why. When you cite a number, name the framework it comes from. Researched October 2026; the sources are at the end. For format names and rules, see the formats playbook.

## 1. Start from the plan, not the card pool

- Say how the deck wins in one sentence before picking cards. That's the deck's primer.
- Split the strategy cards using the Command Zone's 2025 framework, roughly 40% enablers, 35% payoffs and 25% enhancers, adjusted to the deck:
  - Enablers make the plan work, e.g. sacrifice outlets in Aristocrats.
  - Payoffs reward it, e.g. Blood Artist.
  - Enhancers improve it but aren't required, e.g. a tribal lord.
- Know your role in each game ("Who's the Beatdown?", Mike Flores): being the aggressor or the controller depends on the matchup and the table, not on a fixed label. Decide which you are early, and play to it. Combo decks still need a backup plan.

## 1a. Map the engine, then find every card that feeds it

Theme words find the obvious cards. The ones that get missed feed the engine one step removed, so search by resource rather than by theme.

- List the resources: what the commander and the key engine cards use up and produce: life-gain events, Food, Treasure, Clues, any token, counters, spells cast, cards drawn, creatures dying. Note every owned card that turns one into another, e.g. "each token also makes a Food" or "each Food also makes a Treasure".
- Search each resource both ways: find its makers and its payoffs. A card that makes a converted resource feeds the whole chain, even when its text never mentions the theme. In a Food-and-life-gain deck where Food becomes Treasure and every token brings a Food, a card that makes Treasure belongs on the shortlist.
- Artifact tokens are tokens: Treasure, Food, Clue, Blood and Map tokens count for token doublers, "whenever you create a token" triggers and "for each artifact" payoffs.
- Count triggers off other players: "whenever an opponent…" fires up to three times as often as "whenever you…" in a four-player game.
- Read every ability, and every target: "two target players", "target player" and "each player" can include you. A symmetrical or group-hug effect is often a one-sided engine when you aim it at yourself, or when it hits opponents only off their turn. Weigh the help it gives opponents against what you get; don't skip it on reflex.

### Price and EDHREC rank

search_cards with sort: edhrec or sort: price shows each card's EDHREC rank (how often Commander decks play it; 1 is the most played) and cheapest USD price.

- Use them to flag cards for a second look, not to judge fit. A popular or pricey card the deck leaves out needs a one-line considered reason.
- Price is a noisy signal: cEDH demand (fast tutors and free spells), collectors, foils and scarcity all inflate it. Rank is the better signal for Commander, but it's still popularity across all decks, not fit for this one.
- Ignore rarity: plenty of mythics are weak, so it adds little beyond price.

## 2. Agree on power level: Commander Brackets

Wizards' Commander Brackets (beta) exist to guide the pregame conversation with a playgroup. They aren't a matchmaking law. Set the deck's target bracket when it's created, and change it only when the person asks.

| Bracket | Game Changers | Mass land denial | Extra turns | Two-card combos | Games last about |
| --- | --- | --- | --- | --- | --- |
| 1 Exhibition | None (thematic exceptions agreed pregame) | No | No more than one | No | 9+ turns |
| 2 Battlecruiser | None | No | No more than one | No | 8+ turns |
| 3 Clash | Up to 3, none of them permanent fast mana | No | No more than one | No | 7+ turns |
| 4 High-Power | Up to 6, at most 3 of them permanent fast mana | No | Yes | Yes | 5+ turns |
| 5 Unlimited | Any | Yes | Yes | Yes | Any turn |

These definitions date from Wizards' December 14, 2026 update, which renamed Core, Upgraded and Optimized, merged the old Brackets 4 (Optimized) and 5 (cEDH) into Unlimited, and made High-Power a new Bracket 4 for decks at the top of the old Bracket 3. Every bracket's limits hold unless the table agrees otherwise. Tutors are unrestricted in every bracket, and every deck may run Sol Ring, which isn't a Game Changer.

- Extra turns: Wizards asks whether the deck intends to take more than one additional turn. One extra-turn card (a single Time Warp) is fine through Bracket 3; two, a card that grants several, or one with heavy recursion is not.
- Two-card combos: none at all in Brackets 1 to 3 (the old "before turn six" is gone). Running into a combo an opponent enables isn't barred; just don't win with one by accident.
- Permanent fast mana: the Game Changers Wizards lists as permanents that accelerate mana: Ancient Tomb, Chrome Mox, Gaea's Cradle, Gemstone Caverns, Grim Monolith, Lion's Eye Diamond, Mana Vault, Mishra's Workshop, Mox Amber, Mox Diamond, Mox Opal and Serra's Sanctum.

A deck carries three brackets:

- Target bracket: the bracket agreed with the playgroup, set at creation and changed only when the person asks.
- Lowest legal bracket: the lowest bracket the cards allow. Game Changers (Scryfall's game_changer flag) raise it to 3; more than three, or any permanent fast mana, to 4; more than six, or more than three permanent fast mana, to 5. More than one extra turn in the cards raises it to 4, and mass land denial found in rules text to 5. A deck at 1 can still play like a 3.
- Plays-like bracket: how the deck actually plays, judged from the whole list. Weigh speed (how many turns to the win, by the bracket table), fast mana, tutors, how consistently the engine assembles, combos and near-combos, interaction and resilience, and explain the call. A deck built from a thin pool usually plays below the bracket its cards allow; one with tight synergy and cheap interaction plays above.

check_deck fails a deck whose cards need a higher bracket than its target, upgrade adds included. Without a target, it notes the bracket the cards set.

- Check the other bracket rules with find_combos (two-card combos Commander Spellbook knows) and by reading the list. No tool detects extra-turn recursion, uncatalogued combos or land denial that the rules-text tests miss.
- See what's owned: search_cards with game_changers: true and include_protected: true.

## 3. Fill the roles: pick one template as a checklist

Give every mainboard card a role (land, ramp, draw, removal, wipe, protection, wincon, synergy), then compare with deck_stats. A card that does two jobs, like ramp that draws, gets both roles and counts toward both.

deck_stats compares the counts with the deck's role targets (e.g. ramp: 10 to 12), or, for a Commander deck without them, with the Command Zone template below. Set role targets when the plan departs from the template, and say why.

Ramp and draw are counted by rules text, not by label. Ramp is a card that adds mana or puts lands onto the battlefield every turn on its own. One-shot ramp (a ritual, a single Treasure), conditional ramp, ramp that only works with the commander, and filtering are listed apart and don't count. Draw counts card advantage, two or more cards from one card: engines, burst draw, impulse draw and wheels. Cantrips and selection are listed apart. The role label still says what a card is there for. When the rules-text reading is wrong for a card, set its mana kind with update_deck set_mana. verify_deck notes labelled ramp that isn't ramp, and mana makers that aren't labelled.

Command Zone template, 2025 version (episode 658), for Commander:

| Role | Count | Notes |
| --- | --- | --- |
| land | 38 | check against Karsten (section 4) |
| ramp | 10, 12 for a commander at mana value 4+ | deck_stats scales the range by the commander's mana value (section 4) |
| draw | 12+ | card advantage only; 15–20 if the commander rewards drawing |
| removal | 12+ | targeted; at least two or three answers to artifacts and to enchantments, at 2 mana or less where you can (EDHREC) |
| wipe | 3–4 | the episode says about 6 mass disruption; fewer wipes in go-wide creature decks |
| strategy | rest | enablers, payoffs and enhancers (section 1) |

The episode's show notes have no numbers. These come from three summaries that agree. The earlier template (episode 379) was 36–38 lands, 10–12 ramp, 10 draw and 10–12 removal.

8x8 alternative: 35 lands plus the commander, then 8 effects of 8 cards each. Ramp, draw and removal are usually the first three; the other five suit the deck's theme. It's useful when a theme has several distinct pieces, e.g. tokens, sacrifice outlets and recursion.

## 4. Size the mana base: Karsten's math

Frank Karsten fit land counts to tens of thousands of winning decklists. deck_stats prints his suggestion using:

- Commander: (99/60) × (19.59 + 1.90 × avg MV + 0.27) − 0.28 × cheap − 1.35, which works out to about 31.42 + 3.13 × avg MV − 0.28 × cheap.
- 60-card: 19.59 + 1.90 × avg MV − 0.28 × cheap.

Here avg MV is the average mana value of nonland mainboard cards. cheap is Karsten's own rule: nonland cards at mana value 2 or less whose text adds mana, searches for a land, or draws. deck_stats then takes off his credit for spell//land double-faced cards. Each cheap ramp or draw spell is worth about a quarter of a land.

- Explain any gap of more than a land between the deck and the suggestion. Low curves and heavy cheap ramp justify fewer lands.
- Lands and ramp together: Karsten's optimal Commander curves pair 42 lands with no rocks for a commander at mana value 2–3, Sol Ring and 7 Signets with 39 lands at 4, 8 with 39 at 5, and 9 with 38 at 6, with no other spells at the commander's mana value. deck_stats scales the ramp target from this: commander at 3 or less 6–12, at 4 9–12, at 5 10–13, at 6 or more 11–14.
- Casting the commander: deck_stats simulates 2,000 games with Karsten's mulligan policy (keep a first seven with 3–5 lands, a second with 2–5, a free first mulligan in multiplayer, and everyone draws on turn 1 unless the deck's table is 1v1). It reports how often lands and ramp alone cast each commander by each turn. verify_deck notes a commander cast by the turn after its mana value in under half of games.
- Color sources: deck_stats compares each color's sources with Karsten's 99-card table for the hardest spell in that color. A gold card needs one more source per color. Only untapped lands count for one-drops. Ramp counts in part: a dork 0.5, a rock 0.75, a two-mana land search 0.75, a one-shot Treasure 0.25. A spell//land double-faced card counts 0.8, or 1 if mythic, and a fetch land two-thirds once it can find three colors. verify_deck notes a color 2 or more sources short.
- Tapped lands: deck_stats counts lands that always enter tapped and those that do so only conditionally. Karsten puts the limit at about 9 in a 60-card midrange deck and gives no Commander number, so explain a high count rather than holding it to one.

## 5. Casual 60-card decks: the Rule of 9

- Skeleton: pick 9 cards to build around and run 4 copies of each (36 spells), plus 24 lands. Then check with Karsten's 60-card formula in deck_stats.
- Land count by curve: low-curve aggressive decks often run 20–22 lands; decks full of 4–5 drops want 24 or more.
- Copies: fewer than 4 copies is fine for legendary cards, situational answers, or expensive finishers.

## 5a. 60-card Commander (Custom Dollar Brawl)

No published template covers 60-card singleton decks with a commander, so there's nothing to cite.

- A starting point: scale the Command Zone counts by 59/99. That gives roughly 6–7 ramp, 6 draw, 6–7 removal and 2 wipes. Say it's arithmetic, not a framework, and record the numbers as the deck's role targets.
- Lands: deck_stats applies Karsten's Commander adjustment to 60 cards, which is also an extrapolation rather than one of his fits.
- Price cap: every search for this format needs max_price: 1.

## 6. Reviewing or tuning a deck

Go through these in order and report what you find. The deck-review playbook runs them with the tools.

1. Plan: can the deck's plan be said in one sentence, and do the cards support it?
2. Bracket: judge the plays-like bracket again, and check it against the target. check_deck compares the bracket the cards set (Game Changers, permanent fast mana, more than one extra turn, mass land denial), upgrades included. Run find_combos on the deck, and on the upgrade adds with the list, for two-card combos; read the list for extra-turn recursion.
3. Roles: compare role counts with the targets. Name the weakest role.
4. Mana: compare lands with Karsten's suggestion, look at the curve shape, and compare color sources with pips.
5. Win conditions: are there enough, and are they owned? Can the deck still win if the commander is removed?
6. Resilience: protection for key pieces, recursion, and how the deck recovers after a wipe.
7. Left-out cards: every strong owned card the deck leaves out needs a place or a considered reason. A strong left-out card means a weak inclusion should go.
8. Cuts: remove the cards that serve no role or the weakest role first, and judge every swap as section 7 says. Purchases are upgrade swaps (the deck-upgrades playbook).

Base claims on deck_stats output and card text from the tools, never on memory. A few games or goldfishing don't establish win rates.

## 7. Judging a swap

A swap that looks like an upgrade can still weaken the deck. The cut may be doing a quiet job: its creature type, an artifact type line, a death trigger, the Treasure it makes. Or it may leave a role short, or keep the ramp label while swapping ramp that works on its own for ramp that only works with the commander (swap_impact flags that). Swaps also add up: each passes on its own while five together drop draw below its target or thin a color's sources. Judge every swap, whether it's a review swap, an upgrade or a bracket cut, against the deck's profile, with swap_impact, before making or recording it.

### The deck profile comes first

You can't judge a swap without a stated plan. Before suggesting any swap, the deck needs:

- A primer.
- engine: tags for what the plan runs on. Use a theme name (swap_impact's description lists them, e.g. tokens, sacrifice, treasure), "type: X", "creature type: X", "keyword: X", or a phrase from rules text.
- key_cards: the cards the plan can't lose, each with why. Write down the quiet mechanic here ("each death makes a Treasure").
- A role on every mainboard card, checked by reading it. check_deck notes unlabelled cards.
- Role targets, or the Command Zone template, which deck_stats applies to Commander decks.
- table: multiplayer or 1v1.
- The commander's EDHREC page (refresh_edhrec). This is preferred, not required.

If any of these is missing, build it with the person and save it with update_deck set before suggesting anything. verify_deck reports a deck with upgrades but no engine or key_cards as incomplete.

### Pick the cut by surplus

- Cut from a role that's over its target, or from an engine resource with plenty of other cards feeding it.
- Never cut a role that's already at its minimum.
- Never cut a key card without a stated reason.
- Cards that underperformed in recorded playtests are the best cuts.
- Read the cut's whole text before cutting: its type line, creature types, triggers and what it makes.

### Run swap_impact

Run it with the proposed swaps. For upgrades, set include_upgrades as well, so the new swaps are judged after the saved ones. Give each swap the in card's role, or swap_impact takes the in card's roles from its rules text. For each swap it shows:

- both cards' mana value, types and keywords
- the roles, engine tags, commander themes and tribes the out card covers and the in card doesn't
- a cut key card, more mana, or an added Game Changer
- EDHREC's inclusion and synergy for both cards with this commander.

It then compares the whole set with the deck before it.

It reports facts and flags, not a verdict, and its tests are rough. Read both cards, and check combos with find_combos.

### The verdict

Lead each swap's reason with one of these:

- **Strict upgrade:** the in card covers every role and every part of the plan the out card did, at the same or lower mana value and pips, and is no less flexible: instant speed, repeatable, unconditional. Safe to suggest.
- **Trade-off:** better on some axis, but it loses something. Name what it loses, and why that's acceptable: a role surplus, or the engine having other cards that feed it. It may be recorded as an upgrade, but only after every strict upgrade.
- **Regression:** it loses a role that falls below its minimum, cuts a key card, or loses the only card feeding part of the plan. Don't suggest it. Choose another cut, or pair it with a second swap that restores what's lost.

Then judge the whole set. If swap_impact's totals put a role outside its target, or color sources below their pips, or the bracket above the target, reorder or trim the set, or explain why in power_notes. verify_deck notes a role target the saved upgrades break together.

EDHREC rank and price only flag a card for a second look. Inclusion and synergy with this commander are better evidence of fit, but they're still evidence, not a verdict. A popular staple can be a regression in this deck.

## Sources

- Commander Brackets: Wizards, December 14, 2026 brackets update (https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026) and banned and restricted update (https://magic.wizards.com/en/news/announcements/commander-banned-and-restricted-december-14-2026); earlier, the February 2026 update (https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-february-9-2026); bracket rules as summarized by scrollvault.net (https://scrollvault.net/guides/commander-brackets.html) and commanderbrackets.com (https://commanderbrackets.com/changelog).
- Command Zone template: episode 658 (https://edhrec.com/articles/the-command-zone-commander-deckbuilding-template-for-the-new-era-the-command-zone-658-mtg-edh-magic-gathering), with numbers from summaries by Farseek (https://farseek.ai/blog/how-to-analyze-your-commander-deck) and others; the earlier version at https://commanderdeckmaker.com/learn/deckbuilding/command-zone-template.
- 8x8: TappedOut, 8x8Theory (https://tappedout.net/users/8x8Theory/).
- Karsten's land formula: "How Many Lands Do You Need in Your Deck? An Updated Analysis" (https://www.tcgplayer.com/content/article/How-Many-Lands-Do-You-Need-in-Your-Deck-An-Updated-Analysis/cd1c1a24-d439-4a8e-b369-b936edb0b38a/), as adapted by Canadian Highlander (https://canadianhighlander.ca/2023/07/17/how-to-build-a-manabase-for-singleton-formats/) and FreeMully (https://freemully.com/how-many-lands).
- Karsten's colored sources: "How Many Sources Do You Need to Consistently Cast Your Spells? A 2022 Update" (https://www.tcgplayer.com/content/article/How-Many-Sources-Do-You-Need-to-Consistently-Cast-Your-Spells-A-2022-Update/dc23a7d2-0a16-4c0b-ad36-586fcca03ad8/).
- Karsten's Commander curves: "What's an Optimal Mana Curve and Land/Ramp Count for Commander?" (https://www.tcgplayer.com/content/article/What-s-an-Optimal-Mana-Curve-and-Land-Ramp-Count-for-Commander/e22caad1-b04b-4f8a-951b-a41e9f08da14/).
- Card advantage kinds: EDHREC's guide to card advantage (https://edhrec.com/guides/edhrec-guide-to-card-advantage-in-cedh) and Draftsim on card draw (https://draftsim.com/edh-how-much-card-draw/). Artifact and enchantment answers: EDHREC, "Which Disenchant Should I Run in Commander?" (https://edhrec.com/articles/which-disenchant-should-i-run-in-commander). Ramp: EDHREC's guide to ramp (https://edhrec.com/guides/the-edhrec-guide-to-ramp-in-commander).
- "Who's the Beatdown?": Mike Flores, discussed at Star City Games (https://articles.starcitygames.com/articles/eight-core-principles-of-whos-the-beatdown/).
- Rule of 9: https://casualplaneswalker.com/tag/casual-mtg/.
- Judging swaps (section 7): EDHREC on cutting cards (https://edhrec.com/articles/new-player-guide-how-to-cut-cards-from-your-commander-decks) and on synergy and lift (https://edhrec.com/articles/from-synergy-to-lift-the-math-behind-edhrecs-new-era); Card Kingdom, "5 ways to cut cards easier in commander" (https://blog.cardkingdom.com/5-ways-to-cut-cards-easier-in-commander/); Star City Games, "Tuning Commander Decks" (https://articles.starcitygames.com/articles/tuning-commander-decks/).`,
};
