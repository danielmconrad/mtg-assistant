// The read-only deck tools: mtg-manager's deck:show, deck:stats, deck:check, deck:export, deck:verify,
// deck:candidates and deck:upgrades, and a list.
import { z } from 'zod';
import { ROLE_VOCABULARY, applyUpgrades, deckEntries, splitUpgrades } from '../../core/deck.mjs';
import { copiesByCollection, copiesNote } from '../../core/collection.mjs';
import { EXPORT_FORMAT_NAMES, PASTE_HINTS, exportDeck, printingChooser } from '../../core/export.mjs';
import { candidateLines, checkLines, showLines, statsLines, upgradeLines } from '../../core/format.mjs';
import { checkDeck } from '../../core/rules.mjs';
import { ROLE_CHOICES, SORT_CHOICES, deckCandidates } from '../../core/search.mjs';
import { deckListing } from '../../core/stats.mjs';
import { measuredStats, profileSections } from '../../analysis/deck-profile.mjs';
import { averageDeckLines } from '../../analysis/edhrec-average.mjs';
import { profileFindings } from '../../analysis/profile-findings.mjs';
import { upgradeReport } from '../../core/upgrades.mjs';
import { verifyDeck } from '../../core/verify.mjs';
import { cardFit, fitScore, fitText } from '../../analysis/edhrec-fit.mjs';
import {
  THEME_NAMES,
  changesText,
  planTotals,
  swapImpact,
  swapImpactLines,
  upgradesMade,
} from '../../analysis/swap-impact.mjs';
import { loadCollections } from '../../storage/collections.mjs';
import { listDecks, loadDeck } from '../../storage/decks.mjs';
import { loadEdhrecPagesFor } from '../../storage/edhrec.mjs';
import { ToolError, checkPattern, personalIndex, staleDataWarning, textResult } from './shared.mjs';

export const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(100)
  .describe('The deck’s slug, from list_decks');
const upgrades = z
  .enum(['apply', 'split'])
  .optional()
  .describe('apply: every upgrade swap made; split: cuts and adds in their own sections');

// Every name a deck mentions, so its cards are in the index.
export const namesIn = (deck) => [
  ...deckEntries(deck).map((entry) => entry.name),
  ...(deck.upgrades ?? []).flatMap(({ add, cut }) => [add.name, cut.name]),
  ...(deck.considered ?? []).map(({ name }) => name),
];

export async function deckContext(db, userId, deckSlug, { withCollections = false } = {}) {
  const loaded = await loadDeck(db, userId, deckSlug);
  if (!loaded) throw new ToolError(`No deck named ${deckSlug}; list_decks shows yours`);
  const { deck, collectionId } = loaded;
  const [{ index, meta }, collections] = await Promise.all([
    personalIndex(db, userId, { names: namesIn(deck) }),
    withCollections ? loadCollections(db, userId, { ownId: collectionId }) : null,
  ]);
  return { deck, index, meta, collections, collectionId };
}

function withUpgrades(deck, mode) {
  if (mode === 'apply') return applyUpgrades(deck);
  if (mode === 'split') return splitUpgrades(deck);
  return deck;
}

async function listDecksTool(_args, { db, user }) {
  const decks = await listDecks(db, user.id);
  if (!decks.length) return textResult(['No decks yet.']);
  return textResult(decks.map((deck) => `${deck.slug}: ${deck.name} (${deck.format}, ${deck.status})`));
}

// The saved upgrades in buying order, each with its reason, the stats it changes and where the person's
// copies of the add are (copiesOf, from copiesByCollection), protected binders named as such.
function upgradeListLines(deck, index, copiesOf) {
  const upgrades = deck.upgrades ?? [];
  if (!upgrades.length) return [];
  const made = (entry) => `${entry.quantity > 1 ? `${entry.quantity} × ` : ''}${entry.name}`;
  const verdicts = { strict: ' (strict upgrade)', tradeoff: ' (trade-off)' };
  const owned = (add) => {
    const { card } = index.lookup(add);
    return card ? copiesNote(copiesOf(card)) : 'no card data';
  };
  return [
    `Upgrades (${upgrades.length}, in buying order)`,
    ...upgrades.flatMap(({ add, cut, reason, verdict, changes }, position) => [
      `  ${position + 1}. +${made(add)}, -${made(cut)}${add.role ? ` [${add.role}]` : ''}${verdicts[verdict] ?? ''}`,
      `     Why: ${reason}`,
      `     Changes: ${changes ? changesText(changes) : 'not recorded yet; any update_deck save records them'}`,
      `     Owned: ${owned(add)}`,
    ]),
  ];
}

async function showDeck(args, { db, user, now }) {
  const { deck, index, meta, collectionId } = await deckContext(db, user.id, args.slug);
  const listing = deckListing(withUpgrades(deck, args.upgrades), index, { role: args.role });
  const listsUpgrades = !args.role && deck.upgrades?.length;
  const copiesOf = listsUpgrades
    ? copiesByCollection(await loadCollections(db, user.id, { ownId: collectionId }), index, {
        allowProxies: deck.allow_proxies,
      })
    : null;
  return textResult(
    [
      ...showLines(listing, { withOracleText: args.oracle }),
      ...(listsUpgrades ? upgradeListLines(deck, index, copiesOf) : []),
    ],
    [staleDataWarning(meta, now)].filter(Boolean),
  );
}

// deck_stats' sections, in the order they print.
const STATS_SECTIONS = ['basics', 'ramp', 'draw', 'interaction', 'mana', 'commander', 'plan', 'edhrec'];

async function deckStatsTool(args, { db, user, now }) {
  const { deck, index, meta } = await deckContext(db, user.id, args.slug);
  const applied = Boolean(args.upgrades_applied);
  let measured;
  let plan;
  try {
    measured = applied ? upgradesMade(deck) : deck;
    plan = planTotals(deck, index);
  } catch (error) {
    throw new ToolError(error.message);
  }
  const wanted = new Set(args.sections ?? STATS_SECTIONS);
  // The castability simulation feeds only the commander section.
  const stats = measuredStats(measured, index, { simulate: wanted.has('commander') });
  const profile = profileSections(stats);
  const sections = {
    basics: () => statsLines(deck, stats, { upgradesApplied: applied }),
    ...Object.fromEntries(Object.entries(profile).map(([name, lines]) => [name, () => lines])),
    plan: () => planLines(plan, { applied }),
    edhrec: async () =>
      averageDeckLines(measured, index, stats, await commanderPages(db, deck, index), deck.commanders.length),
  };
  const lines = [];
  for (const name of STATS_SECTIONS) if (wanted.has(name)) lines.push(...(await sections[name]()));
  return textResult(lines, [staleDataWarning(meta, now)].filter(Boolean));
}

// The cards feeding each part of the plan, as swap_impact counts them; with the upgrades applied, before
// and after them all.
function planLines(plan, { applied }) {
  if (!plan.length) return [];
  const count = ({ before, after }) =>
    applied && before !== after ? `${before} → ${after}` : `${applied ? after : before}`;
  return [
    `Plan (cards feeding each engine tag, commander theme and tribe${applied ? ', before → after the upgrades' : ''}): ${plan
      .map((item) => `${item.name} ${count(item)}`)
      .join(', ')}`,
  ];
}

async function checkDeckTool(args, { db, user, now }) {
  const { deck, index, meta, collections } = await deckContext(db, user.id, args.slug, { withCollections: true });
  const report = checkDeck(deck, collections, index, { now });
  return textResult(checkLines(args.slug, report), [staleDataWarning(meta, now)].filter(Boolean));
}

async function exportDeckTool(args, { db, user }) {
  const { deck, index, collections } = await deckContext(db, user.id, args.slug, { withCollections: true });
  const uncached = new Set();
  const printingOf = printingChooser(index, collections.available, uncached);
  const text = exportDeck(withUpgrades(deck, args.upgrades), { format: args.format, printingOf });
  const warnings = ['Exporting does not validate the deck; use check_deck for that.'];
  if (args.upgrades === 'apply' && deck.upgrades?.length) {
    warnings.push(`Applied ${deck.upgrades.length} upgrade swaps; some added cards may not be owned yet.`);
  }
  if (uncached.size) warnings.push(`No printing found, exported by name only: ${[...uncached].join(', ')}`);
  return textResult([text.trimEnd(), '', PASTE_HINTS[args.format]], warnings);
}

// How many left-out cards verify_deck requires a considered reason for, as deck:verify did.
const CANDIDATE_LIMIT = 20;

// The server has no decklist files, and every update_deck records lowest_legal_bracket, so deck:verify's
// advice to run deck:files becomes saving the deck.
const serverAdvice = (line) => line.replace('; run deck:files', '; any update_deck call records it');

async function verifyDeckTool(args, { db, user, now }) {
  const { deck, index, meta, collections } = await deckContext(db, user.id, args.slug, { withCollections: true });
  const none = new Map();
  const report = verifyDeck({
    deck,
    collections,
    index,
    limit: args.limit,
    decklists: { expected: none, actual: none },
    now,
    measure: measuredStats,
    extra: profileFindings,
  });
  return textResult(checkLines(args.slug, report).map(serverAdvice), [staleDataWarning(meta, now)].filter(Boolean));
}

async function deckCandidatesTool(args, { db, user, now }) {
  for (const value of args.text ?? []) checkPattern(value, 'text');
  for (const value of args.type ?? []) checkPattern(value, 'type');
  const { deck, index, meta, collections } = await deckContext(db, user.id, args.slug, { withCollections: true });
  let candidates;
  try {
    candidates = deckCandidates(deck, collections, index, {
      texts: (args.text ?? []).map((source) => new RegExp(source, 'i')),
      types: (args.type ?? []).map((source) => new RegExp(source, 'i')),
      roles: args.role ?? [],
      lands: args.lands,
      sort: args.sort === 'fit' ? 'edhrec' : args.sort,
    });
  } catch (error) {
    throw new ToolError(error.message);
  }
  const results = withFit(candidates.results, await commanderPages(db, deck, index), args.sort === 'fit');
  const { unresolvedRows, overCap } = candidates;
  const lines = candidateLines(results, { limit: args.limit, withOracleText: args.oracle, unresolvedRows, overCap });
  return textResult(lines, [staleDataWarning(meta, now)].filter(Boolean));
}

// Each result's fit with the commanders' cached EDHREC pages, if there are any; sorted by fit when asked,
// best first. The sort is stable, so cards no page lists keep EDHREC rank order after the rest.
function withFit(results, pages, sortByFit) {
  if (!pages.length) {
    if (sortByFit) {
      throw new ToolError('No EDHREC page is cached for the commanders; refresh_edhrec fetches one before sort: fit');
    }
    return results;
  }
  const fitted = results.map((result) => {
    const fits = cardFit(pages, result.card);
    return { ...result, fit: fits.map(fitText).join('; '), fitScore: fitScore(fits) };
  });
  return sortByFit ? fitted.toSorted((first, second) => second.fitScore - first.fitScore) : fitted;
}

// The commanders' cached EDHREC pages, as { commander, page }; commanders without one are left out.
export async function commanderPages(db, deck, index) {
  const commanders = deck.commanders.map((entry) => index.lookup(entry).card).filter(Boolean);
  const cached = await loadEdhrecPagesFor(
    db,
    commanders.map((card) => card.name),
  );
  return commanders
    .filter((card) => cached[card.name] && !cached[card.name].missing)
    .map((card) => ({ commander: card.name, page: cached[card.name] }));
}

async function deckUpgradesTool(args, { db, user, now }) {
  const { deck, index, meta, collections } = await deckContext(db, user.id, args.slug, { withCollections: true });
  let report;
  try {
    report = upgradeReport(deck, collections, index, { now });
  } catch (error) {
    throw new ToolError(error.message);
  }
  return textResult(upgradeLines(report), [staleDataWarning(meta, now)].filter(Boolean));
}

// The swaps swap_impact judges: the deck's saved upgrades first, if asked, then the proposed swaps.
function swapsToJudge(deck, args) {
  const saved = args.include_upgrades
    ? (deck.upgrades ?? []).map(({ add, cut }) => ({
        out: cut.name,
        in: add.name,
        quantity: cut.quantity,
        ...(add.role ? { role: add.role } : {}),
      }))
    : [];
  const swaps = [...saved, ...(args.swaps ?? [])];
  if (!swaps.length) {
    throw new ToolError(
      args.include_upgrades ? `${args.slug} has no upgrades; give swaps to judge` : 'Give swaps, or include_upgrades',
    );
  }
  return swaps;
}

async function swapImpactTool(args, { db, user, now }) {
  const loaded = await loadDeck(db, user.id, args.slug);
  if (!loaded) throw new ToolError(`No deck named ${args.slug}; list_decks shows yours`);
  const { deck } = loaded;
  const swaps = swapsToJudge(deck, args);
  const names = [...namesIn(deck), ...swaps.flatMap((swap) => [swap.out, swap.in])];
  const { index, meta } = await personalIndex(db, user.id, { names });
  const problems = swaps
    .flatMap((swap) => [swap.out, swap.in])
    .map((name) => index.lookup({ name }).problem?.replace(/; run scryfall:refresh.*$/, ''))
    .filter(Boolean);
  if (problems.length) throw new ToolError([...new Set(problems)].join('\n'));
  const pages = await commanderPages(db, deck, index);
  let report;
  try {
    report = swapImpact(deck, index, swaps, { pages });
  } catch (error) {
    throw new ToolError(error.message);
  }
  return textResult(swapImpactLines(report), [staleDataWarning(meta, now)].filter(Boolean));
}

const pattern = z.string().min(1).max(200);
const cardName = z.string().min(1).max(200);

export const DECK_TOOLS = [
  {
    name: 'list_decks',
    title: 'List decks',
    description: "The person's decks: slug, name, format and status (draft, built, archived...).",
    schema: z.object({}).strict(),
    handler: listDecksTool,
  },
  {
    name: 'show_deck',
    title: 'Show a deck',
    description:
      "A deck's commanders and mainboard grouped by role, optionally one role and with rules text, so a review reads the real list rather than recalling it, then its saved upgrades in buying order, each with its reason, the stats it changes and the person's copies of the add by binder, protected binders (such as other built decks) marked.",
    schema: z
      .object({
        slug,
        role: z.enum(ROLE_VOCABULARY).optional(),
        oracle: z.boolean().optional().describe('Include each card’s rules text'),
        upgrades,
      })
      .strict(),
    handler: showDeck,
  },
  {
    name: 'deck_stats',
    title: 'Deck stats',
    description:
      "A deck's mana curve, card types, color pips and sources, role counts against targets, ramp read from rules text (ramp, one-shot, conditional, commander-dependent, land filtering) with labels it disagrees with, card advantage (engines, burst, impulse, wheels) and interaction (what answers reach, speed, one-sided wipes) by rules text, tapped lands and colored sources against Karsten's tables, Karsten's land count, opening-hand odds, how often lands and ramp alone cast each commander by each turn, the curve around the commander, its protection and recursion, tutors, theme payoffs, the cards feeding each part of its plan (engine tags, commander themes and tribes), before and after the upgrades when they're applied, and the deck beside its commander's average EDHREC deck when that page is cached. sections limits the output to some of these.",
    schema: z
      .object({
        slug,
        upgrades_applied: z.boolean().optional().describe('Measure the deck with every upgrade made'),
        sections: z
          .array(z.enum(STATS_SECTIONS))
          .min(1)
          .optional()
          .describe(
            'Only these sections (default all): basics (curve, types, colors, roles against targets, Karsten land count, opening hands), ramp, draw (card advantage), interaction, mana (tapped lands, colored sources), commander (casting turn, curve around it, protection, recursion, tutors, themes), plan, edhrec (beside the average EDHREC deck)',
          ),
      })
      .strict(),
    handler: deckStatsTool,
  },
  {
    name: 'check_deck',
    title: 'Check a deck',
    description:
      'Check a deck against its format’s rules (size, commanders, color identity, bans, copy limits, bracket) and against the person’s collection (ownership), listing every error and note.',
    schema: z.object({ slug }).strict(),
    handler: checkDeckTool,
  },
  {
    name: 'export_deck',
    title: 'Export a decklist',
    description:
      'A paste-ready decklist for Moxfield, Archidekt, ManaBox or plain text, choosing the printings the person owns.',
    schema: z.object({ slug, format: z.enum(EXPORT_FORMAT_NAMES).default('moxfield'), upgrades }).strict(),
    handler: exportDeckTool,
  },
  {
    name: 'verify_deck',
    title: 'Verify a deck',
    description:
      'Whether a deck is ready to hand off: check_deck’s findings plus a real primer, complete stats, land count and role targets against the frameworks, a considered reason for each of the top left-out cards, upgrades within budget, and a judged plays_like_bracket.',
    schema: z
      .object({
        slug,
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(CANDIDATE_LIMIT)
          .describe('How many top left-out cards need a reason'),
      })
      .strict(),
    handler: verifyDeckTool,
  },
  {
    name: 'deck_candidates',
    title: 'Left-out cards',
    description:
      'The available cards a deck could play and leaves out, by EDHREC rank (or price, or fit), each with its considered reason if it has one, so a review covers every strong card. With a commander’s EDHREC page cached (refresh_edhrec), each card shows its share of that commander’s decks and its lift, and sort: fit ranks by lift. Filter by role, rules text or type; lands only with lands.',
    schema: z
      .object({
        slug,
        role: z.array(z.enum(ROLE_CHOICES)).max(5).optional(),
        text: z.array(pattern).max(5).optional().describe('Case-insensitive regexes on the rules text; all must match'),
        type: z.array(pattern).max(5).optional().describe('Case-insensitive regexes on the type line; all must match'),
        lands: z.boolean().optional().describe('Include lands, which are left out otherwise'),
        sort: z
          .enum([...SORT_CHOICES, 'fit'])
          .default('edhrec')
          .describe('fit: best lift (or synergy) on the commanders’ cached EDHREC pages first'),
        oracle: z.boolean().optional().describe('Include each card’s rules text'),
        limit: z.number().int().min(1).max(200).default(CANDIDATE_LIMIT),
      })
      .strict(),
    handler: deckCandidatesTool,
  },
  {
    name: 'swap_impact',
    title: 'Judge swaps',
    description: `What swaps would change in a deck, before any is made or recorded as an upgrade. For each swap in order: both cards' mana value, types and keywords, the roles the out card has and the in card lacks, the deck's engine tags, its commanders' themes and tribes the out card feeds and the in card doesn't, a cut key card, a Game Changer, and EDHREC's numbers for both cards with a cached commander page. Then the whole set, before and after: role counts against targets, curve, average mana value, lands against Karsten, color pips and sources, cards feeding each part of the plan, and the lowest legal bracket. The in card's roles are the swap's role, else its own in the deck, else its rules text's. Engine tags match by theme name (${THEME_NAMES.join(', ')}), "type: X", "creature type: X", "keyword: X", or a phrase in the rules text. Facts and flags for a judgment, not a verdict; combos are find_combos's.`,
    schema: z
      .object({
        slug,
        swaps: z
          .array(
            z
              .object({
                out: cardName,
                in: cardName,
                quantity: z.number().int().min(1).max(10).default(1),
                role: z
                  .string()
                  .min(1)
                  .max(100)
                  .optional()
                  .describe('The in card’s roles, comma-separated; its rules text’s when left out'),
              })
              .strict(),
          )
          .max(15)
          .optional()
          .describe('Proposed swaps, judged in order after any saved upgrades'),
        include_upgrades: z.boolean().optional().describe('Judge the deck’s saved upgrades first, in order'),
      })
      .strict(),
    handler: swapImpactTool,
  },
  {
    name: 'deck_upgrades',
    title: 'Price upgrades',
    description:
      'Prices what a deck still needs to buy (its upgrade adds and any cards the collection can’t supply) at the cheapest recent price, against its budget, noting copies held in protected binders (such as other built decks), which never supply it. Then lists the upgrade adds the available binders supply, by binder. Unknown prices are reported, never counted as zero.',
    schema: z.object({ slug }).strict(),
    handler: deckUpgradesTool,
  },
];
