# Plan: judging swaps so upgrades don't weaken a deck

Status: implemented 2026-12-14. Phase 0 is PR #51, Phase 1 is #52, Phase 2 is #53, Phase 3 is #54 and Phase 4
is #55.
One part was deferred: ranking unowned cards by EDHREC fit inside `search_cards` (see Phase 4).

## The problem

Today a suggested swap is judged by one line in the deck-upgrades playbook ("the weakest card in the same role,
or the one the add makes redundant") and by `check_deck` (legality, color identity, bracket floor, budget).
Nothing checks whether the deck still does what it did before the swap. Three things go wrong:

1. **The cut was doing a hidden job.** A card can look weak on its own but feed the engine: its creature type,
   an artifact type line, a death trigger, a Treasure it makes, its power for a "power 4 or greater" payoff.
   The playbook asks for a comparison "in the same role", and roles don't capture any of this.
2. **The deck loses a role it needed.** Swapping a draw-and-ramp card for a better removal spell leaves the deck
   short on draw and ramp, and every playbook judges swaps one at a time.
3. **Swaps add up.** Each swap can pass on its own, while five swaps together drop draw below its target, raise
   the curve or thin out a color's sources. Both the review loop and the upgrade loop add swaps one by one, and
   nothing re-measures the whole set.

The code makes the third problem worse than it looks:

- `add_upgrade` (`src/mcp/tools/deck-writes.mjs:234`) saves the add with **no role**. So
  `deck_stats upgrades_applied: true` counts every upgrade as losing the cut's roles and gaining nothing. Our one
  tool for measuring the upgraded deck undercounts roles whenever there are upgrades.
- A `swap` gives the in card **the out card's role** (`withMainboardSwaps`, `src/core/deck.mjs:130`), whatever
  the in card does. If you swap a draw spell for a removal spell, stats still count it as draw.
- Role counts in `deck_stats` come only from the `role` labels on entries. A card with no label counts toward
  nothing, and `verify_deck` doesn't flag unlabelled cards.

## Workflows and loops that suggest or make swaps

| Where                                                                       | What it does now                                                                                                                                            | What has to change                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deck-upgrades` playbook, steps 2–5 (`src/mcp/workflows/deck-upgrades.mjs`) | Search for unowned cards, pair each with "the weakest card in the same role", add with `add_upgrade` one at a time, then price and check.                   | Choose cuts from a protected-card list and a measured role surplus. Run each pair, then the whole set, through the swap evaluation before recording. Re-measure after every `add_upgrade` (a **loop**). |
| `deck-review` playbook, "The loop" steps 4 and 6                            | Repeats verify → read → measure → candidates → checklist → change. "A strong left-out card means a weak inclusion should go", made with `update_deck swap`. | **Main loop.** Every swap it makes, and every one-for-one it implies, goes through the same evaluation. The loop's exit condition gains "no role or engine regression since the last pass".             |
| `new-deck` playbook, steps 3, 5, 6 and 8                                    | Writes the engine map as free-text `notes`; assembles; hands off to deck-review and deck-upgrades.                                                          | Step 3 records the deck profile (below) in structured fields, which everything else depends on. Step 5's "considered" close calls use the same comparison.                                              |
| `bracket-check` playbook, step 4                                            | "If it plays above the target, name the cards to cut."                                                                                                      | Cutting to lower a bracket must also keep roles and engine whole: name a replacement, or accept the regression and say so.                                                                              |
| `deckbuilding-strategy` playbook, section 6 item 8 ("Cuts") and section 1a  | Says to cut from the weakest role first.                                                                                                                    | Add the evaluation as a new section, "Judging a swap", which the other playbooks cite (the way they cite section 2 for brackets).                                                                       |
| `update_deck` ops `swap`, `add_upgrade`, `remove`                           | Role inheritance and role-less adds, described above.                                                                                                       | Take an explicit role for the in or add card.                                                                                                                                                           |
| `swap_deck` (`src/mcp/tools/physical.mjs`)                                  | Moves the real cards for a built deck and records the swap.                                                                                                 | Same role fix. It runs after the person has already chosen, so the evaluation happens earlier, at `add_upgrade` time, and isn't repeated here.                                                          |
| `verify_deck` / `check_deck` (`src/core/verify.mjs`, `rules.mjs`)           | Upgrade findings cover budget and legality only.                                                                                                            | Add NOTEs for role targets broken by the upgraded list, cuts of protected cards, and unlabelled mainboard cards.                                                                                        |
| `deck_candidates`                                                           | Ranks left-out cards by EDHREC rank or price.                                                                                                               | Show what each card feeds on the engine map, so "strong" doesn't just mean "popular".                                                                                                                   |

`collection-survey` and `commander-scout` don't swap anything, so they stay as they are.

## Prerequisites: what we must know about a deck first

A swap can only be judged against a stated plan. Before any upgrade or review swap, the deck needs:

1. **A primer.** One sentence on how the deck wins. This exists, and `verify_deck` already enforces it.
2. **An engine map, stored as data instead of free text.** It lists the resources the commander and key cards
   use up and produce (tokens, Treasure/Food/Clue, +1/+1 counters, death triggers, ETBs, spells cast, cards
   drawn, life gained, graveyard), plus any type-line or attribute payoffs (a creature type, artifact count,
   power ≥ N, mana value, colors). Today this lives in `notes`, so no tool can check a cut against it.
3. **Key cards.** The cards the plan can't lose, each with one line saying why. This is where the "innocuous
   mechanic" gets written down ("Pitiless Plunderer: each death makes a Treasure, which feeds X"). A cut of a key
   card should never come out of a suggestion pass. It needs an explicit reason.
4. **Accurate multi-role labels on every mainboard card**, checked by reading the card. The regex role tests
   in `search.mjs` overcount, so they're only leads. Without labels, role deltas mean nothing.
5. **Role targets.** Either the deck's own, or the Command Zone template, which `deck_stats` already applies.
   We also need the current counts against those targets, to know which roles have surplus to cut from and
   which are already at their minimum.
6. **A mana baseline.** The curve, average MV, Karsten's suggestion, and pips against sources. `deck_stats` has
   all of this; the evaluation needs it before and after.
7. **Brackets.** The target bracket, the lowest legal bracket, and a plays-like bracket judged for the current
   list. These exist.
8. **Constraints.** Budget, price cap and proxies (these exist), plus the table size (a four-player pod or 1v1),
   which changes what "whenever an opponent" and symmetric effects are worth. Table size is asked in new-deck's
   brief but never stored.
9. **The commander's EDHREC page, cached (optional but strongly preferred).** Its inclusion and synergy/lift
   numbers are the only outside evidence of fit we have. `refresh_edhrec` fetches it. Without it the evaluation
   still works, but it says the evidence is missing.
10. **Playtest notes (optional).** Cards that underperformed in real games are the best cut candidates. Store
    them as they're stored now (`add_playtest`), and have the playbooks read them before choosing cuts.

The upgrade and review playbooks should start with a **"deck profile" gate**: if items 2–5 are missing, build
them first (with the person's input on key cards) and save them before suggesting anything.

## How to make the judgement call

Research summary (sources at the end): experienced players cut by role. Synergy beats raw efficiency when the
efficient card doesn't fit, a "staple" isn't automatically right, and play reveals weak cards better than
abstract ranking. EDHREC's own fit metric has moved from _synergy_ (inclusion with this commander minus
inclusion in the color identity) to _lift_ (inclusion with this commander ÷ inclusion in potential decks; 1 =
random), because synergy over-rewarded staples. No published rule settles every swap, so the plan pairs a
**computed comparison** with a **written judgement**, the same split the repo already uses for brackets
(`lowest_legal_bracket` is computed, `plays_like_bracket` is judged).

### The comparison, per swap (computed by a tool)

For the out card A and the in card B, in this deck:

1. **Roles.** A's labels and B's labels, which role counts move, and whether any role falls below its target
   minimum.
2. **Engine contribution.** For each resource and attribute on the deck's engine map, does A produce, consume
   or match it, and does B? This reuses the `THEMES` tests in `src/core/commander-themes.mjs` (`feeds`), plus
   attribute matches: creature types, card types (an artifact creature counts for artifacts), MV, power and
   toughness, keywords, colors, legendary. Anything A gives the engine that B doesn't is flagged as lost.
3. **Efficiency.** MV and colored pips, instant speed or not, whether the effect repeats, one-sided or
   symmetric, whether it's conditional, card advantage (whether it replaces itself), and permanent or spell
   (which matters for recursion and blink). The tool reports the raw facts (MV, pips, type, keywords) and
   leaves the text-level calls to the reader. It never claims "same effect".
4. **Mana.** The change in average MV, curve buckets, Karsten's suggestion (cheap ramp and draw count), and
   pips against land sources per color.
5. **Bracket.** Game Changer added, extra turns, mass land denial (`bracketFloor` already does these), and a
   pointer to run `find_combos` with the add.
6. **Evidence of fit.** EDHREC inclusion and synergy/lift for both cards from the cached commander page, if
   there is one, or "no page cached".
7. **Key card.** Whether A is on the key-card list.

It also gives the **cumulative** result for the whole set of swaps: the deck before against the deck with
every proposed swap made, by role counts against targets, curve, Karsten, sources against pips, and bracket
floor.

### The verdict, per swap (written by Claude, recorded in the reason)

Classify each pair and lead the upgrade's `reason` with the class:

- **Strict upgrade:** B covers every role and every engine contribution of A, at the same or lower MV and pips,
  and is no less flexible. This is safe to suggest.
- **Trade-off:** B is better on some axis and loses something. Name what's lost and why it's acceptable (a role
  surplus, or the engine having enough redundancy). It can be recorded as an upgrade, with the loss stated in
  its reason, but always after every strict upgrade in the list, so buying from the top down takes the safe
  swaps first.
- **Regression:** B loses a role that would fall below its minimum, a key card, or an engine contribution with
  no other source. **Don't suggest it.** Pick a different cut, or pair the add with a second swap that restores
  what's lost.

Rules the playbooks state outright:

- **Pick the cut by surplus.** Cut from a role that's over target or a resource with redundancy, never from
  something at its minimum, and never a key card without a reason.
- **Measure every set before you record it.** Run the cumulative check before recording a set of upgrades and
  again after each later `add_upgrade`. A set that breaks a target gets reordered or trimmed, or the target
  change is explained.
- **Treat popularity and price as leads, not proof.** EDHREC rank and price flag cards for a second look, as the
  strategy playbook already says. Lift or synergy with _this_ commander is better evidence, but it's still
  evidence, not a verdict.
- **Read the cut's whole text before cutting.** The tool's attribute list is the prompt for this: "A is a
  Zombie, an artifact, makes a token on death: does the plan use any of that?"

## Proposed changes

### Phase 0: fix role bookkeeping (small, do first)

- `update_deck` `add_upgrade`: add an optional `role` for the add. Store it on the add entry, which the schema
  already allows on `card`. Without one, default to the cut's role and say so in the result, so stats stop
  dropping roles silently.
- `update_deck` `swap` and `swap_deck`: add an optional `role` for the in card, overriding the inherited one.
  `withMainboardSwaps` is in `src/core`, so keep the change minimal (an optional `role` on each swap).
- `check_deck` (which `verify_deck` includes): add a NOTE listing mainboard cards with no role label.
- `verify_deck`: add a NOTE when the upgraded list
  (`applyUpgrades`) is outside a role target the baseline met.
- Tests: deck-writes tests for the role options. Add a stats test that `upgrades_applied` counts an add's role.

### Phase 1: deck profile fields (schema, additive)

Add to `schemas/deck.schema.json`, all optional so existing decks stay valid:

- `engine`: `[text]`, a tag list of the resources and attributes the plan runs on (e.g. `treasure`, `death
triggers`, `creature type: Zombie`, `artifacts`, `power 4+`). It can grow into a structured form (makers and
  consumers per resource) later, once `swap_impact` shows what it needs. _Decided: tag list._
- `key_cards`: `[{ name, why }]`.
- `table`: `"multiplayer" | "1v1"`.

Then:

- Add them to `update_deck`'s `SETTABLE_FIELDS`, and run `mise run generate:validator`.
- Decks are stored as JSON in `decks.doc`, so no D1 migration is needed.
- How hard the checks push (_decided 2026-12-14_):
  - `check_deck` raises only NOTEs about the profile, because it gates `build_deck` and built-deck swaps, and a
    missing profile must never block moving real cards. It notes:
    - an upgrade that cuts a key card (marked as coming from upgrades, like the other upgrade findings)
    - mainboard cards with no role (added in Phase 0).
      `verify_deck` includes `check_deck`'s findings, so these appear there too.
  - `verify_deck`:
    - an INCOMPLETE when the deck has upgrades but no `engine` tags or no `key_cards`, since those upgrades
      weren't judged against a profile
    - a NOTE for the same gap when the deck has no upgrades.
  - No grace period: a deck's saved data has no creation date, so the requirement depends on whether the deck
    has upgrades, not on how old it is. Existing decks with saved upgrades will show "incomplete" until they get
    a profile, which is expected.
  - The real enforcement is the profile gate in the deck-upgrades and deck-review playbooks (Phase 3).
- _Decided:_ the fields live in this repo's `schemas/deck.schema.json` only, not upstream in mtg-manager.

### Phase 2: a `swap_impact` tool (read-only)

Input: `slug`, `swaps: [{ out, in, quantity? }]` (bounded, say 15), and `include_upgrades: boolean` (evaluate
the deck's saved upgrades). Output: the per-swap comparison above, then the cumulative before and after
comparison.

- **Where it lives:** the logic goes in a new module outside the port, `src/analysis/swap-impact.mjs`. It
  reuses `deckStats`, `bracketFloor`, `THEMES` and `edhrecFit`-style lookups, and leaves `src/core` close to
  mtg-manager. The tool goes in `src/mcp/tools/decks.mjs` with a strict zod schema and a `TOOLS` entry. It's MCP
  only, so it needs no route and no rate limiter.
- **Cards:** load them through `personalIndex` with the deck's names plus the swap names (just what the request
  needs). Load the commander's EDHREC page from `edhrec_pages` by name. EDHREC pages are shared data, not user
  data.
- **Engine tests:** start from `THEMES[].feeds`. Add resource tests (Treasure/Food/Clue makers, death and ETB
  triggers, "whenever you cast") as data in the same style. Like the role tests, they're described as rough
  leads.
- **Errors:** throw `ToolError` for unknown cards and cuts the deck doesn't hold.
- **Tests:** a unit test per comparison axis, using small fixture cards. A cumulative test (three swaps, each
  fine alone, together drop draw below target and get flagged). A row in the isolation table in
  `tests/worker/tools.test.mjs`. A test that it works with and without a cached EDHREC page.
- The `deck_upgrades` and `deck_stats upgrades_applied` output could point to it ("run swap_impact with
  include_upgrades").

### Phase 3: rewrite the playbooks

- **`deckbuilding-strategy`:** add a new section, "Judging a swap": the axes, the three verdicts, the rules above
  and the sources. Section 6 item 8 points to it.
- **`deck-upgrades`:**
  - Step 1 becomes the deck-profile gate (primer, engine, key cards, labels, targets, EDHREC page refreshed).
  - Step 3: choose cuts by surplus and key cards, then run `swap_impact` per pair.
  - Step 4: run `swap_impact include_upgrades` on the full set, and again after every addition.
  - Step 5: reasons lead with the verdict. Record every strict upgrade first (most impact first), then the
    trade-offs after them (most impact first), each stating what it loses. Never record a regression.
- **`deck-review`:**
  - Before the loop: the profile gate.
  - Step 4: "a strong left-out card means a weak inclusion should go" now runs through `swap_impact`.
  - Step 6: every swap passes it, and `update_deck swap` carries the in card's role.
  - Exit condition: no regression flagged since the last pass.
- **`new-deck`:** step 3 saves `engine`, `key_cards` and `table` instead of free-text notes. Step 5 labels every
  card's roles when adding it.
- **`bracket-check`:** cuts that lower a bracket go through `swap_impact` too.
- Update the README tool list and the server instructions in `src/mcp/server.mjs` to mention `swap_impact`.

### Phase 4: better fit evidence from EDHREC

- **Check the JSON shape first:** confirm against a live `json.edhrec.com` commander page whether cardviews now
  carry `lift` alongside, or instead of, `synergy`.
  - If they do, parse it in `parsePage`, keeping synergy for old cached pages.
  - An unexpected shape still fails loudly, as it does now.
  - Update `tests/worker/edhrec.test.mjs` fixtures.
- **`deck_candidates`:** with the deck's commander page cached, show each card's inclusion and synergy/lift, and
  allow `sort: fit`.
- The **upgrade search** in deck-upgrades step 2 can then rank unowned cards by fit with this commander instead
  of by global EDHREC rank.

_Done:_

- A live page (checked 2026-12-14) carries both `lift` and `synergy` on every cardview, so `parsePage` reads
  `lift`. It's null on older cached pages, which show synergy until refreshed.
- `deck_candidates` shows fit and has `sort: fit`, and `swap_impact` shows lift.

_Deferred:_ `search_cards` doesn't know a deck, so it can't rank unowned cards by fit yet. Instead, the
deck-upgrades playbook compares a shortlist's fit in `swap_impact`.

### Considered and deferred

- **Scryfall Tagger oracle tags** (`otag:`), for functional tags like "ramp" or "sacrifice outlet". These would
  replace much of the regex work, but I couldn't confirm they're in Scryfall's bulk files or a documented API.
  Using the search API would add `api.scryfall.com` to the outbound allowlist and a per-request dependency.
  Revisit if Scryfall publishes tags in bulk data.
- **A numeric "card score".** It's tempting, but it would hide exactly the context-dependent calls this plan is
  about. The tool reports facts and flags, and Claude writes the verdict.
- **Automatically re-judging `plays_like_bracket`.** It's already removed on every list change, and judged
  again by the playbooks.

## Order of work and checks

1. Phase 0. It fixes wrong stats today and is useful on its own.
2. Phase 1. Settle the schema decision first.
3. Phase 2.
4. Phase 3, which depends on 1 and 2.
5. Phase 4, independent; it can go any time after the EDHREC check.

For each phase: `mise run fix`, then `mise run ci`. Tests stay offline, and EDHREC fixtures are mocked.

## Decisions (2026-12-14)

1. **The engine field:** a tag list to start.
2. **Where the fields live:** `engine`, `key_cards` and `table` go in this repo's schema only.
3. **Trade-off swaps:** recorded as upgrades, ordered after every strict upgrade.
4. **Profile gate:** `check_deck` only NOTEs. In `verify_deck`, a missing profile is INCOMPLETE when the deck
   has upgrades and a NOTE when it doesn't, and unlabelled cards are a NOTE. The playbooks enforce the gate
   before suggesting swaps. See Phase 1.

## Sources

- EDHREC, "From Synergy to Lift: The Math Behind EDHREC's New Era of Recommendations":
  https://edhrec.com/articles/from-synergy-to-lift-the-math-behind-edhrecs-new-era
- EDHREC, "Changelog: Replacing Synergy with Lift":
  https://edhrec.com/articles/changelog-replacing-synergy-with-lift-on-edhrecs-card-pages
- EDHREC FAQ (inclusion and potential decks): https://edhrec.com/faq
- EDHREC, "New Player Guide – How to Cut Cards From Your Commander Decks":
  https://edhrec.com/articles/new-player-guide-how-to-cut-cards-from-your-commander-decks
- Card Kingdom, "5 ways to cut cards easier in commander":
  https://blog.cardkingdom.com/5-ways-to-cut-cards-easier-in-commander/
- Star City Games, "Tuning Commander Decks": https://articles.starcitygames.com/articles/tuning-commander-decks/
- Star City Games, "Building For Synergy In Commander":
  https://articles.starcitygames.com/articles/building-for-synergy-in-commander/
- Scryfall bulk data and search syntax (Tagger tags): https://scryfall.com/docs/api/bulk-data,
  https://scryfall.com/docs/syntax
