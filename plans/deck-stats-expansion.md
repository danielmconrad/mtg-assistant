# Plan: deck stats that measure what a deck can actually do

Status: proposed 2026-12-17; being implemented as the PRs at the end.

Source: the "MTG Assistant ramp classification issue" doc (claude.ai artifact `Ff4Q6D7yrFkP1en3B9t8n8`), from a
real game with `kwia-lotus-engine`, plus the research under [Sources](#sources).

## The problem

`deck_stats` counts roles from the `role` labels on deck entries and nothing else. A label says what a card is
_for_, not whether it works without help. On `kwia-lotus-engine` (Kwia Vigorbloom, 6 mana) it reports:

```
Roles: … ramp 14 …
Role targets (Command Zone template): ramp 14 (10–12, over)
Opening 7: … at least one ramp card 67%
```

Only about 9 of those 14 add mana before Kwia is on the battlefield. In a real game the deck never cast Kwia,
and the deck-review pass had already turned down Cultivate because "the deck already has fourteen ramp pieces".

| Card                                                            | What it does without Kwia                                   | Should count as          |
| --------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------ |
| Sol Ring, Arcane Signet, Great Forest Druid, Delighted Halfling | Mana rock or dork                                           | ramp, early              |
| Rampant Growth (Studious First-Year), Nature's Lore             | Land onto the battlefield                                   | ramp, early              |
| Wood Elves, Hot Dog Cart                                        | Land onto the battlefield / 3-mana rock                     | ramp, mid                |
| Elven Chorus                                                    | Gives creatures a mana ability; costs 4 and needs creatures | ramp, mid                |
| Bilbo, Fellow Conspirator                                       | Treasure only when you make Food                            | conditional (Food)       |
| Basking Broodscale                                              | One Spawn for {1}{G} plus {1}{G} to adapt                   | conditional              |
| Soul Warden, Scavenging Ooze                                    | Gains life; mana only through Kwia's Lotus trigger          | commander-dependent      |
| Many Partings                                                   | Basic land to **hand**                                      | land filtering, not ramp |

Three faults sit behind this:

1. **Labels are trusted blindly.** `deckStats` (`src/core/stats.mjs`) adds up `roleLabels(entry)`. Soul Warden
   has no mana text at all.
2. **The ramp regex is too loose.** `ROLE_PATTERNS.ramp` (`src/core/search.mjs:32`) matches "search your library
   for … land" wherever the land goes, and any "create … Treasure", conditional or not.
3. **Nothing asks whether the deck can cast its commander on time** without the commander's own help. The ramp
   target ignores commander cost, and the opening-hand odds use the inflated count.

The same fault shows up in every other role: a count says nothing about speed, reach or dependence. "Draw 12"
mixes engines with cantrips; "removal 13" doesn't say whether anything answers an enchantment; the land count
doesn't say whether the colors are there or how many lands enter tapped.

## What the research settled

The four open questions from the first draft, and the frameworks the new stats lean on.

**Definition of ramp.** A card is ramp if it "increases the amount of mana a player can spend in a turn" and
"the net value of the increase is greater than playing on curve" (EDHREC's ramp guide). The practical test is
Farseek's: "Does this card help me cast my commander on curve if it's the only ramp I draw?" That rules out
mana that only works with the commander in play. The Command Zone's 2025 template, as summarized, also leaves out
temporary mana such as Dark Ritual.

**Q1, a per-card override: yes.** The classifier reads rules text, and Commander is full of odd wordings. Without
an override a misread card keeps the stats wrong until the regex improves. The override is an additive field on
a deck entry; no migration.

**Q2, one-shot ramp: reported, not counted toward the target.** The Command Zone's template excludes temporary
mana. Frank Karsten counts a one-shot Treasure as only a quarter of a colored source. So rituals and single
Treasures show as "one-shot" next to the ramp count, and only permanent ramp (rocks, dorks, lands put onto the
battlefield, Treasure makers that keep making Treasure) meets the target.

**Q3, on the play or on the draw: neither matters in multiplayer.** Comprehensive rule 800.7: in a multiplayer
game the starting player doesn't skip their first draw. Rule 103.4c: the first mulligan is free. Karsten builds
both into his Commander models, and so does the castability simulation. The output says "4-player rules: free
mulligan, everyone draws on turn 1". A deck with `table: 1v1` is simulated on the play with no first draw and no
free mulligan.

**Q4, ramp by commander cost.** Karsten's optimal 99-card decks (July 2022) scale mana rocks with the commander:

| Commander MV | Lands | Mana rocks           |
| ------------ | ----- | -------------------- |
| 2            | 42    | Sol Ring + 0 Signets |
| 3            | 42    | Sol Ring + 0 Signets |
| 4            | 39    | Sol Ring + 7 Signets |
| 5            | 39    | Sol Ring + 8 Signets |
| 6            | 38    | Sol Ring + 9 Signets |

The Command Zone's 2025 template (episode 658, as summarized by three independent write-ups) has 38 lands and
10 ramp, with 12 suggested for a commander of 4 or more. Combining them, the default ramp target becomes:

| Most expensive commander | Ramp target | Basis                                                               |
| ------------------------ | ----------- | ------------------------------------------------------------------- |
| 3 or less                | 6–12        | Karsten: cheap commanders gain little from ramp and want more lands |
| 4                        | 9–12        | Karsten 8 rocks; Command Zone 10, 12 at MV 4+                       |
| 5                        | 10–13       | Karsten 9                                                           |
| 6 or more                | 11–14       | Karsten 10; Farseek: 7+ needs "more than the baseline 10"           |

This is a derived default, labelled as such in the output, and a deck's own `role_targets.ramp` still wins.

**The Command Zone's 2025 template replaces the 2018 one** (episode 379) as the default: lands 38, ramp 10 (now
scaled as above), card advantage 12, targeted disruption 12, mass disruption 6. The three summaries agree on
those numbers. Card advantage there means "two or more cards from one card": cantrips don't count. Mass disruption
includes board-wide stax such as Propaganda, which this project labels `wipe` only when it is a wipe, so the
`wipe` target stays at 3–4 from the old template, and the output says why.

**Colored sources.** Karsten's 2022 tables give the sources a 99-card deck needs to cast a spell on curve
(89 + MV percent of the time, given enough lands), with Commander's free mulligan and first draw:

| Cost | Sources | Cost | Sources | Cost | Sources | Cost  | Sources |
| ---- | ------- | ---- | ------- | ---- | ------- | ----- | ------- |
| C    | 19      | CC   | 30      | CCC  | 36      | CCCC  | 39      |
| 1C   | 19      | 1CC  | 28      | 1CCC | 33      | 1CCCC | 36      |
| 2C   | 18      | 2CC  | 26      | 2CCC | 30      |       |         |
| 3C   | 16      | 3CC  | 23      | 3CCC | 28      |       |         |
| 4C   | 15      | 4CC  | 22      | 4CCC | 26      |       |         |
| 5C   | 14      | 5CC  | 20      |      |         |       |         |

How Karsten counts sources: gold cards need one more source per color; hybrid counts either color; only untapped
sources count for turn 1, all sources after; a dork is half a source for spells of MV 2+; a mana rock three
quarters for MV 3+; two-mana land ramp three quarters for MV 3+; three-mana land ramp half for MV 5+; a one-shot
Treasure a quarter for MV 3+; a non-mythic spell//land MDFC 0.8 of a source and a mythic one a full source. He
recommends no more than nine tapped lands in a 60-card midrange deck and counts a conditional tapped land (a check
land) as a quarter, but gives no Commander number, so the tapped count is reported, not judged; the castability
simulation charges for it.

**Karsten's land formula already uses rules text**, not labels: a "cheap" spell is a nonland card of MV 2 or less
whose text has "add " (not "add its ability", "add a lore counter", or a creature's "dies") or searches the
library for a land (not "sacrifice"), or draws a card in his listed wordings. A land search to hand counts for
the land formula, because it helps hit land drops, even though it isn't ramp. MDFCs count as 0.38 of a land
(0.74 if mythic). Today `countCheapRampAndDraw` counts labels; it moves to Karsten's own definition.

**Curve against the commander.** In Karsten's optimal decks an N-mana commander means zero other N-drops ("you
already start the game with a free spell of that mana value"), and the bulk of the curve sits at 2–4.

**Draw.** The Command Zone counts only 2+ cards from one card; Draftsim and Farseek separate cantrips (replace
themselves) from card advantage; EDHREC's cEDH guide names four kinds: impulse draw, wheels, burst draw and
engines. Draftsim suggests 15–20 draw when the commander rewards drawing.

**Interaction.** The Command Zone's targeted disruption covers removal, counterspells, bounce and graveyard hate.
EDHREC (Aug 2025): most of Commander's 100 most-played cards are artifacts and enchantments, so run "at least two
or three" single-target answers to them, and "you shouldn't spend more than two mana to destroy one". Farseek
says to count instant and sorcery speed separately; sorcery-speed removal is weaker in multiplayer.

**EDHREC averages are already in the page we fetch.** `json.edhrec.com/pages/commanders/<slug>.json` carries
the average deck's type counts at the top level (for Kwia: land 36, basic 21, nonbasic 15, creature 31, instant
10, sorcery 7, artifact 7, enchantment 7, planeswalker 1). `parsePage` throws them away today.

## Where the code goes

`src/core/` is ported mtg-manager logic, so AGENTS.md asks for small changes there. New analysis goes in
`src/analysis/`:

- `mana-sources.mjs`: the ramp classifier and Karsten's source weights.
- `card-flow.mjs`: the draw classifier.
- `interaction.mjs`: what removal answers, at what speed and cost.
- `castability.mjs`: the seeded simulation.
- `deck-profile.mjs`: puts them together for a deck, and its lines for `deck_stats`.

`tests/core` is mtg-manager's own suite and pins today's behavior: the loose ramp regex (a land search with no
destination is ramp), Karsten's cheap count by label, and the 2018 template. So `src/core` keeps all three, and
`deck-profile.mjs` computes the new numbers and replaces the core ones on the stats object before they're
formatted (`measuredStats(deck, index)`). The one core change is that `verifyDeck` takes a `measure` function,
so verify judges the same numbers `deck_stats` shows. Everything must still run in workerd (`tests/node/runtime-boundaries.test.mjs`) and fit the Worker CPU
budget: `get_cards` hit the CPU limit once (PR #69), so the simulation is timed.

## Phase 1: classify ramp

**Regex.** `ROLE_PATTERNS.ramp` stays loose: it's a search lead ("read the list before quoting a count"), role
search isn't part of the SQL prefilter, and narrowing it would break mtg-manager's own role test. The precise
reading lives in the classifier.

**Classifier.** `manaSource(card, { commanders })` returns `null` for a card that makes no mana, else:

```js
{
  kind: 'ramp' | 'one-shot' | 'conditional' | 'commander' | 'filtering',
  speed: 'early' | 'mid' | 'late',   // MV ≤2, 3–4, 5+
  colors: ['W', 'G'],                 // producedMana clipped to the commanders' identity
  dork: true | false,                 // a creature's own mana ability (summoning sick, fragile)
  landRamp: true | false,             // puts a land onto the battlefield
  condition: 'Food' | null,
  via: 'Kwia Vigorbloom' | null,
}
```

Rules, on the card's text, in order:

1. Lands aren't ramp. A spell//land MDFC is reported with the lands (Phase 3).
2. **ramp**: a mana ability with no trigger on the card ("{T}: Add", "Add {", "Add one mana of any", a granted
   one like Elven Chorus's), or a land put onto the battlefield on cast or on entering, or a Treasure maker whose
   Treasure keeps coming without a condition. A spending restriction that still casts a commander (Delighted
   Halfling's "legendary spell") counts.
3. **one-shot**: rituals ("Add" on an instant or sorcery) and a single entering Treasure.
4. **conditional**: mana only after something else: "whenever" or "if you would" triggers, landfall, an extra
   activation first (Broodscale's adapt). `condition` names the trigger.
5. **commander**: no mana text of its own, but a commander makes mana and the card feeds one of that commander's
   themes (`THEMES[].feeds` in `src/core/commander-themes.mjs`). Only reported when the card is labelled ramp.
6. **filtering**: a land search to hand, or landcycling.

**Override.** A deck entry may set `mana: ramp | one-shot | conditional | commander | filtering | none`
(`schemas/deck.schema.json`, then `mise run generate:validator`). `update_deck`'s add op and a new `set_mana`
op accept it (a swap's new entry starts without one, as with any override).

## Phase 2: ramp, lands and castability in `deck_stats`

```
Ramp by rules text: 9 (early 6, mid 3) · one-shot 0 · conditional 2 (Bilbo: Food; Basking Broodscale)
  · commander-dependent 2 (Soul Warden, Scavenging Ooze → Kwia Vigorbloom) · filtering 1 (Many Partings)
Labelled ramp but not ramp by rules text: …
Makes mana but isn't labelled ramp: …
Role targets (Command Zone 2025, ramp scaled for a 6-mana commander): ramp 9 (11–14, under), …
Opening 7: … early ramp 52%; lands + early ramp ≥ 3: 61%
Kwia Vigorbloom (6) without its own help, 4-player rules: turn 5 18%, turn 6 41%, turn 7 63%; median turn 7
```

**Castability simulation.** Seeded (a small xorshift PRNG; no `Math.random`), 2,000 games by default:

- Karsten's Commander mulligan policy: keep a first 7 with 3–5 lands, a second 7 with 2–5, then bottom toward
  three lands; the first mulligan is free and everyone draws on turn 1 (4-player rules).
- Each turn: play an untapped land if there is one, else a tapped one; cast the cheapest affordable ramp. A rock
  or land put untapped makes mana at once, a dork and a tapped land next turn. One-shot, conditional and
  commander-dependent mana is ignored.
- Success on turn T: at least the commander's mana value in mana, including its colored pips, with tapped lands
  and colors honored.

Tests pin results on tiny decks worked by hand (all lands, no lands, one Sol Ring). The 99-card case must run in
a few milliseconds; cut the game count if not.

**Karsten's land count** switches to his own text definition of cheap ramp and draw, and credits MDFCs as 0.38
or 0.74 of a land, so the suggestion stops depending on labels.

## Phase 3: mana base quality

```
Lands: 35 (2 spell//land MDFCs count 0.8 land); tapped: 4 always, 3 conditional; untapped turn 1: 28
Colored sources (lands + Karsten's partial credit for ramp): W 22.5, G 23.0
Needs (Karsten, 99 cards): W 30 for Kwia Vigorbloom {3}{G}{W}{W} (gold, +1) → short 7.5; G 19 → met
```

- Tapped lands: always (no condition in "enters tapped"), conditional ("enters tapped unless", "if you control",
  and the like), untapped. Reported, not judged (see research).
- Sources per color with Karsten's weights, against the most demanding cost in the deck for that color, the
  commander included; gold costs add one. A NOTE when a color is short by 2 or more.

## Phase 4: card flow and interaction

**Draw** (`card-flow.mjs`): engine (repeatable: "at the beginning of", "whenever", an activated draw), burst (2+
cards at once), impulse (exile the top and you may play it), wheel, cantrip (draws one and isn't a creature ETB
for value), selection (scry, surveil, look at the top), conditional and commander-dependent as with ramp. The
card advantage count is engine + burst + impulse + wheel; cantrips and selection are listed apart.

**Interaction** (`interaction.mjs`): what each removal or wipe can hit (creature, artifact, enchantment,
planeswalker, land, any nonland permanent, spell, graveyard), instant speed or not, MV 2 or less or not, and for
wipes whether they spare your own creatures.

```
Card advantage: 10 (engine 4, burst 4, impulse 1, wheel 1) · cantrips 3 · selection 2
Interaction: 13 targeted (instant 7, MV ≤2 8) · answers creature 11, artifact 4, enchantment 3, planeswalker 6,
  spell 0, graveyard 1 · wipes 3 (one-sided 1)
```

A NOTE when artifacts or enchantments have fewer than two answers (EDHREC's "two or three").

## Phase 5: the plan around the commander

- **Curve against the commander**: the number of nonland cards at the commander's mana value, against
  Karsten's optimum of zero, and plays on turns 2–3.
- **Commander protection**: protection and recursion that can target the commander ("target creature you
  control", equipment, "return target commander", "from your graveyard to the battlefield" for creatures).
- **Tutors**: a count, since tutors bear on brackets.
- **Engine enablers and payoffs**: the plan line splits each engine tag and theme into cards that feed it and
  cards that care about it (`THEMES[].cares`).

Combos stay with `find_combos`: it calls Commander Spellbook, and `deck_stats` shouldn't make outbound calls.

## Phase 6: verify, swaps, reports and playbooks

- `verify_deck` NOTEs: entries labelled ramp that aren't ramp by rules text; unlabelled mana makers; true ramp
  under target; commander castability under 50% by its mana value + 1; a color short of Karsten's number; fewer
  than two artifact or enchantment answers.
- `swap_impact`/`upgradeChanges` gain `ramp_true`, `ramp_early` and `card_advantage`; a swap that trades true ramp
  for conditional or commander-dependent ramp is flagged even when the label count holds. Older upgrades pick the
  keys up on their next save.
- `src/report/upgrade-html.mjs` shows true ramp and the castability line before → after.
- Playbooks (`deckbuilding-strategy`, `deck-review`, `deck-upgrades`, `new-deck`, `bracket-check`): label a card
  `ramp` only if it makes mana without the commander; the 2025 template with the ramp scale; never reject true
  ramp because "the deck already has X ramp" when X includes conditional or commander-dependent cards.

## Phase 7: EDHREC averages and shorter output

- `parsePage` keeps the top-level average counts (lands, basics, types). Migration `0020` adds an `averages`
  JSON column to `edhrec_pages` (additive). `EDHREC_CACHE_VERSION` stays at 1: it versions mtg-manager's old
  file cache, which the D1 rows don't use. A page cached before 0020 has no averages, and `deck_stats` says
  to refresh it. `deck_stats` adds a line comparing the deck with the average deck for its commander when the
  page is cached.
- `deck_stats` takes an optional `sections` array (`basics`, `ramp`, `draw`, `interaction`, `mana`,
  `commander`, `plan`, `edhrec`). The default is still everything, so nothing breaks, and the castability
  simulation runs only when `commander` is asked for.

## PRs

| PR                                                            | Contents                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [#72](https://github.com/danielmconrad/mtg-assistant/pull/72) | This plan, Phase 1 (classifier, `mana` override)                                     |
| [#73](https://github.com/danielmconrad/mtg-assistant/pull/73) | Phase 2 (ramp lines, scaled target, 2025 template, Karsten cheap count, castability) |
| [#74](https://github.com/danielmconrad/mtg-assistant/pull/74) | Phase 3 (mana base)                                                                  |
| [#75](https://github.com/danielmconrad/mtg-assistant/pull/75) | Phase 4 (card flow, interaction)                                                     |
| [#76](https://github.com/danielmconrad/mtg-assistant/pull/76) | Phase 5 (curve, protection, tutors, enablers and payoffs)                            |
| [#77](https://github.com/danielmconrad/mtg-assistant/pull/77) | Phase 6 (verify, swap_impact, upgrade report, playbooks)                             |
| This PR                                                       | Phase 7 (EDHREC averages, sections)                                                  |

Each runs `mise run fix` and `mise run ci`. No route, rate limiter, secret or infra change; PR 7 has one additive
migration.

## Sources

Read 2026-12-17.

- Frank Karsten, [How Many Sources Do You Need to Consistently Cast Your Spells? A 2022 Update](https://www.tcgplayer.com/content/article/How-Many-Sources-Do-You-Need-to-Consistently-Cast-Your-Spells-A-2022-Update/dc23a7d2-0a16-4c0b-ad36-586fcca03ad8/), 2 Aug 2022.
- Frank Karsten, [What's an Optimal Mana Curve and Land/Ramp Count for Commander?](https://www.tcgplayer.com/content/article/What-s-an-Optimal-Mana-Curve-and-Land-Ramp-Count-for-Commander/e22caad1-b04b-4f8a-951b-a41e9f08da14/), 15 Jul 2022.
- Frank Karsten, [How Many Lands Do You Need in Your Deck? An Updated Analysis](https://www.tcgplayer.com/content/article/How-Many-Lands-Do-You-Need-in-Your-Deck-An-Updated-Analysis/cd1c1a24-d439-4a8e-b369-b936edb0b38a/), 29 Jul 2022.
- The Command Zone 658, [Commander Deckbuilding Template for the New Era](https://edhrec.com/articles/the-command-zone-commander-deckbuilding-template-for-the-new-era-the-command-zone-658-mtg-edh-magic-gathering), Feb 2025. The show notes have no numbers; they come from three summaries that agree: [Farseek](https://farseek.ai/blog/how-to-analyze-your-commander-deck), [OlliTapio/mtg-deck-optimizer](https://github.com/OlliTapio/mtg-deck-optimizer/blob/main/command_zone_template.md), [note.com](https://note.com/black777cat/n/n588a5c571b7d?hl=en).
- John Sherwood, [The EDHREC Guide to Ramp in Commander](https://edhrec.com/guides/the-edhrec-guide-to-ramp-in-commander), 26 Jan 2026.
- Michael Celani, [Which Disenchant Should I Run in Commander?](https://edhrec.com/articles/which-disenchant-should-i-run-in-commander), 1 Aug 2025.
- Harvey McGuinness, [EDHREC Guide to Card Advantage in cEDH](https://edhrec.com/guides/edhrec-guide-to-card-advantage-in-cedh), 25 Nov 2025.
- Kendra Snead, [How Much Card Draw Should You Really Play in Commander?](https://draftsim.com/edh-how-much-card-draw/), Draftsim, updated 17 Jan 2025.
- Comprehensive Rules 103.4c (free first mulligan in multiplayer) and 800.7 (the starting player draws), as quoted by Karsten.
- EDHREC's commander page JSON for Kwia Vigorbloom (`json.edhrec.com/pages/commanders/kwia-vigorbloom.json`), for the average-deck fields.
