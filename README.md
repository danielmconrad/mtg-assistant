# MTG Assistant

A private, invite-only remote MCP server for managing Magic: The Gathering collections and building decks,
usable from the Claude mobile, web and desktop apps and from Claude Code. It replaces the local
[mtg-manager](https://github.com/danielmconrad/mtg-manager) CLI with a Cloudflare Worker at
`https://mtg-assistant.conrad.tools`, whose homepage (`src/home.mjs`, public) explains how to connect Claude.

**Status:** Milestone 1 (read-only) is complete. Every card on Scryfall is loaded into D1 nightly, mtg-manager's
logic is ported to `src/core`, each person's collections and decks live in D1, and these read-only tools are
live: `search_cards`, `get_cards`, `collection_summary`, `rank_commanders`, `list_decks`, `show_deck`,
`deck_stats`, `check_deck`, `export_deck`, `get_download_link`, `get_workflow` and `whoami`. Milestone 2 (writes)
is complete: decks can be created, edited, verified and priced, collections changed by text list or by
uploading a file, and decks built, torn down and swapped physically. Since then: combos from Commander
Spellbook (`find_combos`), judging swaps against a deck's plan (`swap_impact`), and upgrade reports as pages
anyone with the link can view (`upgrade_report`).

**Terms** follow ManaBox, Moxfield and Archidekt. A person's **collection** is every card they own, kept in
**binders**: named sets of cards, each either an ordinary binder or a **deck binder** holding a built deck's
cards, and each optionally **protected** (reported, but never used by other decks, as for precons). A **deck**
is a list with its own structure (`schemas/deck.schema.json`); building one moves its cards into its deck
binder. In D1 each binder is a row of `collections`, with `kind` and `protected`.

## Tools

Each tool is mtg-manager's command of the same purpose, and answers with that command's text output:

- **`search_cards`** (`collection:search`): searches the person's collection by default. It can also search
  cards they don't own (`scope: unowned`) or every card (`scope: all`), using the same filters, `count` and
  `group_by`. Unowned and all-cards searches are narrowed in SQL first, by a filter that may only keep more
  cards than the search would, never fewer. It reads plain text out of the name, type and text regexes,
  one piece per alternative, so `fight|deals damage` narrows to cards containing either. A test checks
  that on 8,640 filter combinations. Mtg-manager's own filters then decide. If SQL leaves over 4,000
  cards, the regexes run on pages of cards and only the matches are loaded. A search that still matches
  over 4,000 cards asks for narrower filters. With `set`, `rarity` or `collector_number` (which needs `set`),
  each card shows a printing in them that the person owns if there is one, and lists their copies by
  binder, printing and finish; `printings: true` lists the copies on any search.
- **`get_cards`** (`card:show`): shows any card by name, owned or not. Misspellings get suggestions from every
  card's name. It counts each card's official rulings, from Scryfall's Rulings bulk file, and lists them with
  `rulings: true`, so rules questions are answered from them rather than from memory. It lists the person's
  copies of each card by binder, printing (`(SET) NUMBER`) and finish.
- **`collection_summary`** (`collection:check`): the collection's totals and each binder (deck binders and
  protected ones marked), how fresh the card data is, and any rows that match no printing.
- **`update_binder`**: renames a binder, protects or unprotects it, or deletes it once empty. A built deck's
  binder changes only through the physical-deck tools.
- **`rank_commanders`** (`collection:commanders`): ranks every Commander-legal commander, owned or not, by how much
  of the collection feeds its themes, compared with an average collection.
  - **What gets precomputed:** that comparison needs every Commander-legal card (about 32,000). The nightly
    ingest stores what each one adds (its themes and creature types) in `commander_pool`, and the creature-type
    list in `card_data_meta`.
  - **What a call loads:** that compact table, plus full card data only for the candidates and the person's own
    cards.
  - **Parity:** a test checks that the result equals mtg-manager's ranking over the full card set.
- **`refresh_edhrec`** (`edhrec:refresh`): fetches EDHREC's commander pages, named or the top of
  `rank_commanders`, at most 10 a call and one a second (`RL_EDHREC` spaces them across every caller). Pages are
  shared, kept in D1's `edhrec_pages` for 30 days, and `rank_commanders` then shows how much of each the person
  owns. EDHREC's JSON is undocumented, so an unexpected shape stops the refresh and caches nothing.
  - **Outbound requests** go through `src/outbound.mjs`: HTTPS to `json.edhrec.com`, `archidekt.com`,
    `backend.commanderspellbook.com` and `cards.scryfall.io` (card images for upgrade reports) only, each redirect checked against the same list, and responses capped at
    4 MB. No tool fetches an arbitrary URL.
- **`find_combos`**: the combos [Commander Spellbook](https://commanderspellbook.com) knows among a deck's cards,
  a list of cards, or a deck plus cards (such as planned adds), and those one card away, sorted so the ones whose missing card the person has free (then
  protected) come first. Each shows what it produces, its colors, Commander Spellbook's bracket tag and a link;
  `steps: true` adds how it works. Only card names are sent, at most 10 requests a minute per person
  (`RL_COMBOS`), and an answer in an unexpected shape is refused.
- **`list_decks`**, **`show_deck`**, **`deck_stats`**, **`check_deck`** and **`export_deck`** (`deck:show`,
  `deck:stats`, `deck:check`, `deck:export`): the person's decks. `export_deck` also has a `manabox` format
  (Arena's layout, which ManaBox's deck import reads). `show_deck` ends with the saved upgrades in buying
  order, each with its reason, verdict and `changes`. `deck_stats` also counts the cards feeding each part of
  the plan (engine tags, commander themes and tribes), and with `upgrades_applied` shows them before and after.
- **`verify_deck`**, **`deck_candidates`** and **`deck_upgrades`** (`deck:verify`, `deck:candidates`,
  `deck:upgrades`): whether a deck is ready to hand off, the strong cards it leaves out, and what it still needs
  to buy against its budget. With no decklist files on the server, `verify_deck` skips that check. With the
  commander's EDHREC page cached, `deck_candidates` shows each card's share of that commander's decks and its
  lift (EDHREC's measure of fit, where 1 is chance), and `sort: fit` ranks by it. Pages cached before lift was
  read show synergy instead until they're refreshed.
- **`swap_impact`**: what proposed swaps, or a deck's saved upgrades, would change before any is made. Each
  swap shows both cards' facts and flags what the out card covered that the in card doesn't: roles, the deck's
  `engine` tags, its commanders' themes and tribes, a key card, more mana, a Game Changer, plus EDHREC's
  numbers for both when the commander's page is cached, and its changes as `stat: delta` (roles, lands, mana
  value, pips and sources per color, Game Changers, the plan's feeders). Then the whole set, before and after: role targets,
  curve, Karsten, pips and sources, the plan's feeders and the lowest legal bracket. It reports facts and flags;
  the playbooks turn them into a verdict.
- **`draft_deck`** and **`update_deck`** (`deck:new`, `deck:swap` and hand edits to `deck.yaml`): a new draft
  from the brief, and changes as a list of operations (add, remove, swap, set_role, set_commanders, consider,
  upgrades, history, playtests, and `set` for the deck's fields), all saved together or not at all.
  - **Upgrades** are kept in buying order: `add_upgrade` appends one, with an optional `verdict` (`strict` or
    `tradeoff`; older upgrades carry it as a prefix of their reason), and `move_upgrade` and `reorder_upgrades`
    change the order.
  - **Card names** are checked against the card data and saved in its spelling; unknown ones get suggestions.
  - **Swaps** go through mtg-manager's own `withMainboardSwaps`, so the reason and history are recorded as
    `deck:swap` recorded them. The in card takes the out card's role unless the swap gives one, and an upgrade's add takes
    its cut's role the same way, so `deck_stats` with upgrades applied counts it.
  - **The deck profile** (`engine` tags for what the plan runs on, `key_cards` with why each matters, and
    `table`) is what swaps are judged against. `check_deck` notes an upgrade that cuts a key card, and
    `verify_deck` reports a Commander deck with upgrades but no profile as incomplete (only a note without
    upgrades).
  - **Every save** is validated against the deck schema (and the upgrades must still apply), records
    `lowest_legal_bracket` and each upgrade's `changes` (the stats it moves, as `swap_impact` measures them,
    with an add taking its cut's role unless it has one) from the cards, and removes a `plays_like_bracket` judged for an older card list,
    as `deck:files` did.
  - **Built decks** keep their card list; only `build_deck` makes a deck built, and `swap_deck` changes its list.
- **`import_deck`**: a draft deck from a public Archidekt link (its JSON API, through `src/outbound.mjs`, at most
  10 a minute per person with `RL_IMPORT`) or a pasted Moxfield, Archidekt or Arena text export. Moxfield links
  can't be fetched, since Moxfield refuses requests that don't come from a browser. Commander sections and
  Archidekt's Commander category become commanders, and sideboard and maybeboard cards are left out. `mode: new`
  saves a draft as `draft_deck` does; `merge` and `replace` change an existing draft's cards through
  `update_deck` (merging keeps its commanders). Built decks' cards change only through `swap_deck`. With
  `binder`, a deck binder (such as a ManaBox deck) becomes a built deck whose cards are that binder; without
  `commanders`, its only card that can be a commander is taken, and otherwise the candidates are listed.
  - **Concurrent edits:** a save is refused if the deck changed since it was read, so two edits can't
    silently overwrite each other.
- **`add_cards`**, **`remove_cards`** and **`collection_changes`**: change one binder from a short text list
  (`2 Sol Ring (C21) 263 *F*`), and see what changed since a date (`collection:diff`, from a log rather than Git).
  - **Lines** must each match a card, and a set and number pin the printing; with them the name may be left
    out (`1 (TRK) 363`). Adding joins a row of the same printing and finish; removing by name alone works
    only when the binder holds one printing of it. Nothing changes unless every line can be applied, and a
    refusal lists the printings the binder holds. Replies and `collection_changes` name each copy's
    printing and finish.
  - **New binders** start with `create: true`, unprotected unless `protected: true`. Names are what ManaBox
    allows ("Turtle Power!"), with `/` for folders. A built deck's binder changes only with its deck.
  - **One transaction per change:** each change is one D1 batch. A guard moves every touched binder from
    the revision it was read at to a new one, and each other statement applies only if all the guards did,
    so two changes at once can't both apply to the same starting point.
  - **The log:** each change writes one `collection_events` row per card, with the tool, an optional note and
    a batch ID. Purchase prices are never logged.
- **`move_cards`**: moves copies from one binder to another from the same kind of text list, matched as
  `remove_cards` matches them, with `create` and `protected` for a new destination. Each copy keeps its
  printing, finish, proxy flag and stored ManaBox columns (condition, language, purchase price), joining a
  row only if that row's columns match. Both binders change in one guarded batch, logged as a `-` and a `+`
  under `move_cards`. Built decks' binders are refused; their cards move only through the physical-deck tools.
- **`build_deck`**, **`teardown_deck`** and **`swap_deck`** (`deck:build`, `deck:teardown`, `deck:swap` on a
  built deck): move a deck's real cards when the person says they've sleeved, unsleeved or swapped them.
  - **Plan first:** each shows the copies it would move and changes nothing unless called with `apply: true`.
  - **Building** needs the deck to pass `check_deck` with non-proxy copies. It takes them with mtg-manager's
    `planBuild` (pinned printing, then nonfoil, then the most-held printing) into a new protected deck binder,
    named after the deck by default, and names drafts that may come up short. Untracked basics are listed by name.
  - **Tearing down** returns the deck binder's cards to `to` (lands to `lands_to`), deletes it and makes the deck
    a draft again. **Swapping** moves each in card from the other binders into the deck binder and each out card
    back to `to`, recording the swap as `update_deck` does; the swapped deck must still pass `check_deck`.
  - **One transaction:** every touched binder and the deck itself are guarded by revision in one D1 batch,
    so a move applies whole or not at all, and the log records it under the tool's name.
- **`get_download_link`**: a link to the whole collection, as a zip with a file per binder and a `manifest.json`
  or (`combine`) as one file, or to one binder, as a text list (the default, since ManaBox imports text as a
  collection or a deck), a ManaBox CSV (every column it was imported with, so it reads back, with `Binder Name`
  and `Binder Type` from the binder) or a Moxfield CSV. Purchase
  prices are left out unless asked for. The link (`/download?token=...`) is HMAC-signed with
  `DOWNLOAD_SIGNING_KEY` (`src/links.mjs`), expires after 15 minutes and works three times, counted in D1's
  `link_uses`. Cloudflare Access guards it, and the Access identity must be the link's own person. The file is
  built when the link is opened and never stored. Each download or refusal is written to `auth_events`.
- **`upgrade_report`**: a link to one self-contained HTML page of a deck before and after its saved upgrades
  (`src/report/`), with the headline numbers as text. The page shows the curve, roles against targets, pips and land sources, opening-hand odds, plan coverage, the lowest legal bracket and
  the two-card combos the upgrades remove or add (Commander Spellbook, asked once when the page is built, and
  left out if it can't be reached), every swap in buying order with its verdict, reason, `changes`, price and
  card images, and a shopping list with a copy button. Every number comes from the code the other tools use
  (`deck_stats`, `swap_impact`'s plan counts, `deck_upgrades`'s pricing), and unknown prices stay unknown.
  Card images are fetched once at small size from Scryfall's image files (never its API, whose rate limit
  stops a page of images partway), kept in the Worker's cache and inlined. It shares mtg-manager's look with
  the Worker's own pages through `src/theme/`. A report is never a download: the link is what people pass on,
  so it's a shared page, below.
- **Shared pages** (`upgrade_report`, `list_shares`, `revoke_share`): anyone with the link can view the page in a
  browser, without an account (`src/shares.mjs`). `upgrade_report` renders the page once, with its images
  embedded, and stores it in the private R2 bucket under `shares/`; `/share?key=...` serves that snapshot, so viewers never reach the person's
  data, Commander Spellbook or Scryfall, and later edits don't change it. `pricing` defaults to `all`, so the
  page doesn't show which adds the person owns.
  - **The key** is 256 random bits and only its SHA-256 is stored (`report_shares`), so the table can't give a
    link back; `list_shares` shows each share's id, expiry and views, and `revoke_share` deletes the row and the
    stored page at once. A link lasts 30 days by default (1 to 90), a person has at most 25, and expired ones
    are deleted when the person next shares or lists, or when the link is opened.
  - **Viewing** needs no sign-in, so `/share` is outside Access; it's limited per IP (`RL_SHARE`), every view
    and refusal goes to `auth_events`, and a wrong, revoked or expired key and a disabled owner all get the
    same 404. The page is served with `Content-Security-Policy: sandbox allow-scripts` (an opaque origin, with no
    access to this site's cookies or storage), `script-src` allowing only the page's own two scripts by hash,
    images only as data URIs, styles inline or from Google Fonts, no forms and no framing.
  - **Keys in logs:** like download tokens, the key is in the URL, so it appears in Cloudflare's request logs
    (seen only by the account), and the page sends no referrer.
- **Importing** is one tool per kind of thing, each merging or replacing:
  - **`import_collection`**: a link to `/upload` for a ManaBox CSV export of everything. Each ManaBox binder
    becomes a binder (unprotected) and each ManaBox deck a protected deck binder; lists (wishlists) are left
    out. `replace` (the default) makes the collection exactly the file, removing binders it doesn't have;
    `merge` adds to the binders of the same names. Built decks' binders are never changed by an import.
  - **`import_binder`**: a pasted list (Moxfield, Archidekt, Arena or ManaBox text) merged into or replacing
    one binder, or without one, a link to `/upload` for a ManaBox CSV or text file for that binder.
  - **`import_deck`** (above): a deck from Archidekt or a pasted list, as a new draft or merged into or
    replacing an existing draft's cards, or a deck binder saved as a built deck.
- **The upload page** (`/upload`): the person picks a file (5 MB at most), the whole collection or one binder,
  and merge or replace.
  - **The link** is signed with `UPLOAD_SIGNING_KEY`, lasts 10 minutes and allows three previews. Access guards
    the page, and the Access identity must be the link's person. Posts must come from the page's own origin.
  - **Preview first:** the page lists every card whose count would change and the decks naming them. The raw
    file is kept in the private R2 bucket (`UPLOADS`; no public access, no r2.dev URL), and a row in `uploads`
    holds the preview with its own CSRF token.
  - **Applying** works once per preview. It replans from the stored file and applies only if every binder it
    touches is still at the revision it was previewed at (`uploads.base_revisions`), so what applies is what
    was shown; binders a refused apply would have created are removed again. ManaBox's other columns are
    kept for downloads, and the log records the net change per card (`source: upload`), never prices.
  - **Large files:** rows are written as JSON chunks through SQLite's `json_each`, so thousands of rows take a
    handful of D1 statements.
- **`get_workflow`**: mtg-manager's skills as playbooks rewritten for these tools (`src/mcp/workflows/`):
  `new-deck`, `collection-survey`, `commander-scout`, `deck-review`, `deck-upgrades`, `bracket-check`,
  `deckbuilding-strategy` and `formats`. Each is also an MCP prompt, and the server instructions point Claude to them.

How the tools handle safety and input:

- **The user:** every tool takes the user from the verified token, never from its arguments.
- **Argument checks:** arguments are validated strictly, with unknown fields refused and every string and list
  bounded. Request bodies over 64 KB are refused.
- **Regexes:** user regexes are capped at 200 characters, and nested quantifiers and backreferences are
  refused.
- **Isolation:** `tests/worker/tools.test.mjs` calls every tool as a second person and requires that they see
  none of the first person's data. It fails if a tool is added without that check.

## How it fits together

```
Claude (any app) ──MCP over HTTPS──▶ Cloudflare edge (WAF, rate limit) ──▶ Worker /mcp
                                                                            │ OAuth 2.1 bearer token
Your browser ──▶ Cloudflare Access (Google) ──▶ Worker /authorize, /callback│ Google sign-in
                                                 Worker /download, /upload  │ signed link
Anyone with a share link ─────────────────────▶ Worker /share               │ unguessable key
                                                                            ▼
                              D1 (users, audit log), KV (OAuth state), R2 (uploads, shared pages)
```

- **One Worker** (`src/index.mjs`) serves the OAuth endpoints from
  [`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider) and a stateless
  MCP endpoint from the MCP SDK's web-standard Streamable HTTP transport.
- **Signing in** takes three independent checks against the same allowlist: Cloudflare Access in front of the
  browser pages, Google sign-in (whose OAuth app is in Testing mode, with only invited test users), and the
  Worker's own `ALLOWED_EMAILS`. The Google account must be the same person Access let in, and its Google ID is
  pinned at first sign-in.
- **Every `/mcp` call** re-checks that the token's user is still invited and active, so removing an email takes
  effect on the next call.

## Setup

Everything runs through [mise](https://mise.jdx.dev); nothing else is installed globally.

```sh
mise trust && mise install        # node, gh, wrangler, OpenTofu and the scanners, at pinned versions
mise run setup                    # npm ci and the pre-commit hook (gitleaks, eslint, prettier)
cp .env.example .env              # then follow the instructions inside to fill it in
mise run infra:bootstrap          # once: the private R2 bucket for OpenTofu's encrypted state
mise run setup:secrets -- --apply # the Access Google login first, since infra/ puts it in front of Access
mise run infra:apply              # shows OpenTofu's plan, and applies it once you confirm
mise run infra:sync-wrangler      # writes the new resource IDs into wrangler.jsonc
```

Then:

1. Commit the `wrangler.jsonc` changes and merge to `main`. CI deploys once lint, tests and scans pass.
2. Run `mise run setup:secrets -- --apply` again. Worker secrets can only be set once the Worker exists.
3. In Claude (Settings → Connectors → Add custom connector), add `https://mtg-assistant.conrad.tools/mcp`, sign
   in, and ask Claude to run `whoami`.

### Infrastructure

[OpenTofu](https://opentofu.org) manages the Cloudflare and GitHub configuration in `infra/`: the D1
database, KV namespace and private R2 bucket, the Access policy and application, the zone's HTTPS settings,
the WAF and edge rate-limit rulesets, and GitHub's production environment, main-branch ruleset and Actions
variables. `infra/routes.json` lists the paths the WAF lets through and the ones Access guards.

- **State** is in the private R2 bucket `mtg-assistant-tfstate`, encrypted on the laptop with
  `TOFU_STATE_PASSPHRASE` before it's uploaded, so Cloudflare only ever holds ciphertext. Plans are encrypted
  the same way.
- **Secrets stay out of state.** `scripts/setup-secrets.mjs` (`mise run setup:secrets`) sets the Worker's
  secrets, the Actions secrets and the Access Google login, which holds a client secret. It also turns on
  Dependabot and secret scanning, which OpenTofu could only manage by taking over every repository setting.
- **Only from a laptop.** `infra:plan` and `infra:apply` use the admin token in `.env`, which never leaves the
  machine. CI runs `infra:check` instead: `tofu fmt`, `validate`, and `tofu test` against mocked providers
  (`infra/tests/`), with no credentials.
- **Adopting what exists.** Resources made before OpenTofu managed them are imported on the first apply:
  `mise run infra:adopt` looks up their IDs (only reading) and writes `infra/adopt.auto.tfvars.json`, which
  `infra/imports.tf` reads. Check that the next `infra:plan` imports them and changes little else.

## Local development

```sh
cp .env.worker.example .env.worker   # local Worker secrets; see the comments inside
mise run db:migrate:local
mise run ingest:local              # every Scryfall card into the local database (about 180 MB download)
mise run dev                      # http://localhost:8787
mise run inspector                # MCP Inspector, to call the tools
```

wrangler is configured (in `mise.toml`) never to load `.env` into the local Worker, so admin tokens stay out of
it.

## Tasks

| Task                        | What it does                                                                   |
| --------------------------- | ------------------------------------------------------------------------------ |
| `mise run test`             | Unit, integration and security tests: workerd for the Worker, Node for scripts |
| `mise run lint` / `fix`     | ESLint, Prettier, actionlint, zizmor and `infra:check`                         |
| `mise run scan`             | npm audit and signatures, OSV-Scanner, lockfile-lint, Semgrep, gitleaks        |
| `mise run ci`               | lint, test and scan, as CI runs them                                           |
| `mise run infra:plan`       | What OpenTofu would change in Cloudflare and GitHub                            |
| `mise run infra:apply`      | Shows the plan, then applies it once you confirm                               |
| `mise run infra:check`      | `tofu fmt`, `validate` and `test` with mocked providers (part of `lint`)       |
| `mise run setup:secrets`    | Plans (or with `-- --apply`, sets) the secrets OpenTofu doesn't hold           |
| `mise run dev`              | Local Worker with local D1, KV and rate limiters                               |
| `mise run ingest:local`     | Load every Scryfall card into the local database                               |
| `mise run check:production` | The post-deploy security checks, run against production                        |
| `mise run auth:lockdown`    | Kill switch: production answers 503 everywhere                                 |
| `mise run auth:unlock`      | Turns the kill switch off, then runs `check:production`                        |

## Code layout

- **`src/core/`:** mtg-manager's logic, ported nearly unchanged. That's the card model, collections, decks, rules,
  search, stats, upgrades, commander ranking, export and EDHREC scoring. It runs in Node and workerd alike, with
  no Node built-ins. The deck schema is compiled ahead of time, into `deck-validator.generated.mjs`, because
  Workers can't compile it at runtime. Run `mise run generate:validator` after editing
  `schemas/deck.schema.json`; a test fails if you forget.
- **`src/storage/cards.mjs`:** loads just the cards a request needs from D1 and rebuilds mtg-manager's in-memory
  cache from them, so `src/core` runs unchanged. A test checks every rebuilt card against `toCard`.
- **`src/storage/collections.mjs`, `decks.mjs`:** each person's binders and decks. They're read into the
  collections model mtg-manager built from files, and every query filters on the signed-in user. Everything
  that refers to a binder does so by id (a built deck's `collection_id`, a change's `collection_events` row, a
  pending upload), so renaming a binder changes nothing else. Every deck reads every binder; only protected
  binders hold cards back from decks.
- **`tests/core/`:** mtg-manager's own tests for the ported modules, now run with Vitest.

## Card data

Every card on Scryfall lives in D1:

- **`cards`:** rules text, color identity as a bitmask, legality, and EDHREC rank, with one row per card.
- **`printings`:** set, collector number, rarity and whether it's the default printing, with one row per printing.
- **`commander_pool`:** for each Commander-legal card, what it adds to commander ranking: its themes and creature
  types.
- **`prices`:** Scryfall's USD (TCGplayer market), foil, etched and EUR prices, and Card Kingdom's nonfoil
  near-mint price and whether it's in stock. USD prices come from Card Kingdom first, since one store's prices are
  what a whole order costs, and from TCGplayer only for cards Card Kingdom doesn't sell; `deck_upgrades` and
  `get_cards` name the store and show a cheaper TCGplayer price beside it.
- **`cards_fts`:** a full-text index over names, type lines and rules text.
- **`rulings`:** each card's rulings (Wizards' release notes and Scryfall's notes), as one row per card.

`.github/workflows/card-data.yml` (Card data ingest) runs `scripts/ingest-card-data.mjs --remote` every day at 11:17 UTC, after
Scryfall rebuilds its bulk files, and can also be started by hand from the Actions tab. It uses a token that can
only edit D1. Each run streams the same two bulk files mtg-manager used, Scryfall's Rulings file and Card Kingdom's public price list, compares every row's hash with what's
already in D1, and writes only what changed. A run with no changes writes one metadata row. It stops rather than
delete more than 2% of a table, since that would point to a bad download.

## Deploys

Deploys happen only from GitHub Actions (`.github/workflows/ci.yml`), only from `main`, and only after
the `lint`, `test` and `scan` jobs pass. The deploy job:

1. Applies D1 migrations, which a test keeps additive-only apart from listed contractions.
2. Deploys the Worker.
3. Runs `scripts/post-deploy-check.mjs` against production. It checks what can only be seen live: unknown
   paths are blocked at the edge, the homepage and `/share` are public, Access guards the browser routes and
   the WAF lets it finish a sign-in, `/register` is rate limited, `/mcp` refuses
   anonymous calls, and workers.dev and preview URLs are off.
4. Rolls back if anything fails. If there's no earlier version, as on the first deploy, it turns on `LOCKDOWN`
   instead.

A new public path changes the WAF rule as well as the Worker: add it to `infra/routes.json` and run
`mise run infra:apply` before merging it, or the post-deploy check finds the path blocked and rolls the deploy
back.

A weekly workflow reruns the scans, and Dependabot proposes grouped updates after a 7-day cooldown.

## Security in brief

- **Edge:**
  - Only the custom domain serves the Worker; workers.dev and preview URLs are off.
  - A WAF rule blocks every path the Worker doesn't serve.
  - A per-IP edge rate limit sits in front.
- **Worker:**
  - Keeps its own route allowlist.
  - Applies per-route rate limits, per IP on the auth endpoints and per user on `/mcp`.
  - Sets security headers on every response, with a strict CSP on its HTML.
  - Has a `LOCKDOWN` switch.
- **OAuth:**
  - Clients can only register if every redirect URI is claude.ai, claude.com or loopback. Registering grants
    nothing on its own (using a client still takes Access and Google), so there's no hard cap that someone
    could fill to lock claude.ai out. Instead, registration is rate limited per IP, unusually many clients are
    flagged in the audit log, and unused clients expire after 60 days.
  - PKCE S256 is required, and authorization codes are single-use.
  - Access tokens last one hour.
  - Refresh tokens rotate. The previous one keeps working only until its replacement is first used, and the
    grant ends after 30 days.
- **Audit:** sign-ins, refusals, client registrations and token errors are written to `auth_events` in D1.

## Agents

[AGENTS.md](AGENTS.md) has the rules for AI agents working in this repo.
