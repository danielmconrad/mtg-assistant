// deck_stats' measurements beyond role labels: ramp read from rules text, a ramp target scaled for the
// commander's cost, Karsten's land count with his own rules-text definition of cheap ramp and draw, and
// how often the deck can cast its commander on time. src/core's deckStats stays as mtg-manager wrote it
// (its tests pin label-based counts and the 2018 template); measuredStats replaces those numbers on the
// stats object, so deck_stats and verify_deck report the same thing.
import { isLand } from '../core/card.mjs';
import { roleLabels } from '../core/deck.mjs';
import { isCommanderFormat } from '../core/formats.mjs';
import { MANA_SYMBOLS, OPENING_HAND, deckStats, suggestedLands } from '../core/stats.mjs';
import { MAX_TURN, castability } from './castability.mjs';
import { isSpellLand, manaBase, manaBaseLines, tappedKind } from './mana-base.mjs';
import { entryManaSource } from './mana-sources.mjs';
import { planShape, planShapeLines } from './plan-shape.mjs';
import { flowLines, flowSummary, interactionLines, interactionSummary } from './role-summary.mjs';

export { isSpellLand };

const ALL_COLORS = ['W', 'U', 'B', 'R', 'G'];

// The Command Zone's 2025 template (episode 658, "Commander Deckbuilding Template for the New Era"):
// 10 ramp, 12 card advantage, 12 targeted disruption. Its 6 "mass disruption" includes board-wide stax,
// which this project doesn't label wipe, so wipes keep the 2018 template's 3–4. Ramp is scaled below.
export const TEMPLATE_2025 = {
  draw: { min: 12 },
  removal: { min: 12 },
  wipe: { min: 3, max: 4 },
};

// Ramp by the most expensive commander's mana value, from Karsten's optimal 99-card decks (Sol Ring plus
// 0, 0, 7, 8 and 9 Signets for 2- to 6-mana commanders) and the Command Zone's 10, 12 at 4 or more.
export function rampTarget(manaValue) {
  if (manaValue <= 3) return { min: 6, max: 12 };
  if (manaValue === 4) return { min: 9, max: 12 };
  if (manaValue === 5) return { min: 10, max: 13 };
  return { min: 11, max: 14 };
}

const choose = (n, k) => {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let step = 1; step <= k; step += 1) result = (result * (n - k + step)) / step;
  return result;
};
const hypergeometric = (total, wanted, drawn, hits) =>
  (choose(wanted, hits) * choose(total - wanted, drawn - hits)) / choose(total, drawn);
const atLeast = (total, wanted, drawn, hits) => {
  let below = 0;
  for (let count = 0; count < hits; count += 1) below += hypergeometric(total, wanted, drawn, count);
  return 1 - below;
};

// Karsten's "cheap card draw spell" and "cheap mana ramp spell" ("How Many Lands Do You Need in Your
// Deck? An Updated Analysis", 2022): nonland, mana value 2 or less, by his exact wordings.
const DRAW_WORDS = [
  'draw a card',
  'draw two cards',
  'draw three cards',
  'draws cards',
  'draws two cards',
  'draws three cards',
];
function isKarstenCheapDraw(card, text) {
  const isCreature = card.frontType.includes('Creature');
  const draws =
    DRAW_WORDS.some((words) => text.includes(words)) &&
    !['{4}', 'blood token', 'investigate'].some((words) => text.includes(words)) &&
    (!isCreature || (text.includes('when') && text.includes('enters')));
  const digs =
    !isCreature &&
    ['look', 'library', 'put', 'your hand'].every((words) => text.includes(words)) &&
    !text.includes('pay ') &&
    !text.includes('pays');
  return draws || digs || /\bcycling \{[^}]+\}(?!\{)/.test(text);
}
const hasAll = (text, words) => words.every((word) => text.includes(word));
const hasAny = (text, words) => words.some((word) => text.includes(word));
function isKarstenCheapRamp(card, text) {
  const creatureDies = card.frontType.includes('Creature') && text.includes('dies');
  const adds = text.includes('add ') && !hasAny(text, ['add its ability', 'add a lore counter']) && !creatureDies;
  const searches =
    hasAll(text, ['search', 'your library']) && hasAny(text, ['land', 'basic']) && !text.includes('sacrifice');
  const aura = hasAll(text, ['enchanted land is tapped', 'adds an additional']);
  const cheats = hasAll(text, ['put a creature card with', 'from your hand onto the battlefield']);
  return adds || searches || aura || cheats;
}
export function isKarstenCheap(card) {
  if (isLand(card) || card.manaValue > 2) return false;
  const text = card.oracleText.toLowerCase();
  return isKarstenCheapDraw(card, text) || isKarstenCheapRamp(card, text);
}

// A spell//land modal double-faced card counts as part of a land: 0.38, or 0.74 for a mythic (Karsten).
export const spellLandCredit = (card) => (card.rarity === 'mythic' ? 0.74 : 0.38);

// How much mana a ramp card's ability makes at once: the symbols after "Add", "two mana" and the like.
function manaProduced(card) {
  const symbols = card.oracleText.match(/\badd ((?:\{[^}]+\})+)/i);
  if (symbols) return symbols[1].match(/\{/g).length;
  const words = card.oracleText.match(/\badd (two|three) mana\b/i);
  return words ? { two: 2, three: 3 }[words[1].toLowerCase()] : 1;
}

const colorSet = (colors) => new Set(colors.length ? colors : ['*']);

// The simulation's view of a card.
function simulatedCard(card, source, identity) {
  if (isLand(card) || isSpellLand(card)) {
    const colors = card.producedMana.filter((color) => color === 'C' || identity.includes(color));
    return { type: 'land', cost: 0, colors: colorSet(colors), tapped: tappedKind(card) === 'always' };
  }
  if (source?.kind !== 'ramp') return { type: 'spell', cost: card.manaValue };
  const tappedLand = source.landRamp && /onto the battlefield tapped/i.test(card.oracleText);
  return {
    type: 'ramp',
    cost: card.manaValue,
    colors: colorSet(source.colors),
    produces: source.landRamp ? 1 : manaProduced(card),
    // A dork or a land put onto the battlefield tapped makes mana next turn, as does ramp that makes no
    // mana itself (an extra land drop).
    delayed: source.dork || tappedLand || (!source.landRamp && !card.producedMana.length),
  };
}

// A mana cost as a total and its colored pips; hybrid and Phyrexian symbols count as generic.
export function costOf(card) {
  const pips = {};
  for (const [, symbol] of card.manaCost.split(' // ')[0].matchAll(/\{([^}]+)\}/g)) {
    if (MANA_SYMBOLS.includes(symbol) && symbol !== 'C') pips[symbol] = (pips[symbol] ?? 0) + 1;
  }
  return { total: card.manaValue, pips };
}

// Each mainboard entry with its card and mana role, copies expanded later.
function readEntries(deck, index, context) {
  return deck.mainboard.flatMap((entry) => {
    const { card } = index.lookup(entry);
    if (!card) return [];
    return [
      { entry, card, source: entryManaSource(entry, card, context), labelled: roleLabels(entry).includes('ramp') },
    ];
  });
}

const total = (items) => items.reduce((sum, { entry }) => sum + entry.quantity, 0);

function rampSummary(read) {
  const ofKind = (kind) => read.filter(({ source }) => source?.kind === kind);
  const ramp = ofKind('ramp');
  const speed = (name) => total(ramp.filter(({ source }) => source.speed === name));
  return {
    ramp: total(ramp),
    early: speed('early'),
    mid: speed('mid'),
    late: speed('late'),
    oneShot: ofKind('one-shot'),
    conditional: ofKind('conditional'),
    commander: ofKind('commander'),
    filtering: ofKind('filtering'),
    labelledNotRamp: read.filter(({ labelled, source }) => labelled && source?.kind !== 'ramp'),
    unlabelledMakers: read.filter(
      ({ labelled, source }) => !labelled && (source?.kind === 'ramp' || source?.kind === 'one-shot'),
    ),
  };
}

// Ramp and draw are counted from rules text; the other roles from labels.
const BY_RULES_TEXT = 'ramp and draw count ramp and card advantage by rules text';

function roleTargets(deck, stats, { ramp, flow, commanderValue }) {
  const counts = new Map([...stats.roles, ['ramp', ramp.ramp], ['draw', flow.cardAdvantage]]);
  let source = null;
  let targets = null;
  if (deck.role_targets) {
    source = `role_targets; ${BY_RULES_TEXT}`;
    targets = deck.role_targets;
  } else if (deck.format === 'commander') {
    source = `Command Zone 2025 template, ramp scaled for a ${commanderValue}-mana commander; ${BY_RULES_TEXT}`;
    targets = { ramp: rampTarget(commanderValue), ...TEMPLATE_2025 };
  }
  if (!targets) return { source: null, targets: [] };
  return {
    source,
    targets: Object.entries(targets).map(([role, { min, max }]) => {
      const count = counts.get(role) ?? 0;
      let status = 'within';
      if (count < min) status = 'under';
      else if (max !== undefined && count > max) status = 'over';
      return { role, count, min, max: max ?? null, status };
    }),
  };
}

function commanderCasting(deck, commanders, read, identity) {
  const size = read.reduce((total, { entry }) => total + entry.quantity, 0);
  if (!isCommanderFormat(deck.format) || !commanders.length || size < OPENING_HAND) return [];
  const cards = read.flatMap(({ entry, card, source }) =>
    Array.from({ length: entry.quantity }, () => simulatedCard(card, source, identity)),
  );
  const multiplayer = deck.table !== '1v1';
  return commanders.map((commander) => ({
    name: commander.name,
    manaValue: commander.manaValue,
    multiplayer,
    ...castability(cards, costOf(commander), { multiplayer }),
  }));
}

// The profile of a deck's mana: ramp by rules text, castability and the inputs to the stats overrides.
// simulate: false skips the castability simulation, for callers that measure many versions of a deck.
export function deckProfile(deck, index, stats, { simulate = true } = {}) {
  const commanders = deck.commanders.map((entry) => index.lookup(entry).card).filter(Boolean);
  const identity = commanders.length ? [...new Set(commanders.flatMap((card) => card.colorIdentity))] : ALL_COLORS;
  const read = readEntries(deck, index, { commanders, identity });
  const ramp = rampSummary(read);
  const earlyRamp = ramp.early;
  const commanderValue = Math.max(0, ...commanders.map((card) => card.manaValue));
  const cheap = total(read.filter(({ card }) => isKarstenCheap(card)));
  const spellLands = read.filter(({ card }) => isSpellLand(card));
  const spellLandLands = spellLands.reduce((sum, { entry, card }) => sum + entry.quantity * spellLandCredit(card), 0);
  const flow = flowSummary(read);
  return {
    ramp,
    commanderValue,
    cheap,
    spellLands: total(spellLands),
    spellLandLands,
    commanders,
    flow,
    interaction: interactionSummary(read),
    shape: planShape(read, commanders),
    roleTargets: roleTargets(deck, stats, { ramp, flow, commanderValue }),
    opening:
      stats.cards >= OPENING_HAND
        ? {
            someRamp: atLeast(stats.cards, ramp.ramp, OPENING_HAND, 1),
            earlyRamp: atLeast(stats.cards, earlyRamp, OPENING_HAND, 1),
            threeSources: atLeast(stats.cards, stats.lands + earlyRamp, OPENING_HAND, 3),
          }
        : null,
    casting: simulate ? commanderCasting(deck, commanders, read, identity) : [],
    manaBase: manaBase(deck, read, commanders, identity),
  };
}

export const KARSTEN_CHEAP_RULE =
  "Karsten's rules-text test: nonland, mana value 2 or less, that adds mana, searches for a land, or draws";

// deckStats with the profile's numbers in place of the label-based ones, and the profile alongside.
export function measuredStats(deck, index, options = {}) {
  const stats = deckStats(deck, index);
  const profile = deckProfile(deck, index, stats, options);
  const nonland = stats.cards - stats.lands;
  const suggested = nonland
    ? suggestedLands({
        format: deck.format,
        commanderCount: deck.commanders.length,
        averageManaValue: stats.averageManaValue,
        cheapRampAndDraw: profile.cheap,
      }) - profile.spellLandLands
    : null;
  return {
    ...stats,
    cheapRampAndDraw: profile.cheap,
    cheapRule: KARSTEN_CHEAP_RULE,
    suggestedLands: suggested,
    roleTargets: profile.roleTargets,
    openingHand: stats.openingHand && { ...stats.openingHand, someRamp: profile.opening.someRamp },
    profile,
  };
}

const percent = (chance) => `${Math.round(chance * 100)}%`;
const names = (items, describe = ({ card }) => card.name) =>
  items.map((item) => `${item.entry.quantity > 1 ? `${item.entry.quantity} × ` : ''}${describe(item)}`).join('; ');
const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

function rampLines({ ramp }) {
  const part = (label, items, describe) =>
    items.length ? ` · ${label} ${total(items)} (${names(items, describe)})` : '';
  return [
    `Ramp by rules text: ${ramp.ramp} (early ${ramp.early}, mid ${ramp.mid}, late ${ramp.late})${part(
      'one-shot',
      ramp.oneShot,
    )}${part('conditional', ramp.conditional, ({ card, source }) =>
      source.condition ? `${card.name}: ${lowerFirst(source.condition)}` : card.name,
    )}${part(
      'commander-dependent',
      ramp.commander,
      ({ card, source }) => `${card.name} → ${source.via ?? 'commander'}`,
    )}${part('filtering', ramp.filtering)}`,
    ...(ramp.labelledNotRamp.length
      ? [
          `  Labelled ramp but not ramp by rules text: ${names(ramp.labelledNotRamp)} (relabel them, or set_mana where the reading is wrong)`,
        ]
      : []),
    ...(ramp.unlabelledMakers.length ? [`  Makes mana but isn't labelled ramp: ${names(ramp.unlabelledMakers)}`] : []),
  ];
}

function castingLines(casting) {
  return casting.map(({ name, manaValue, multiplayer, byTurn, median }) => {
    const turns = [manaValue - 1, manaValue, manaValue + 1].filter((turn) => turn >= 1 && turn <= MAX_TURN);
    const odds = turns.map((turn) => `turn ${turn} ${percent(byTurn[turn - 1].chance)}`).join(', ');
    const rules = multiplayer ? '4-player rules: free mulligan, everyone draws on turn 1' : '1v1: on the play';
    const medianText = median === null ? `not by turn ${MAX_TURN} in most games` : `median turn ${median}`;
    return `${name} (${manaValue}) from lands and ramp alone (${rules}): ${odds}; ${medianText}`;
  });
}

// The profile's lines for deck_stats, after the label-based ones.
// deck_stats' lines from the profile, by section (see PROFILE_SECTIONS in the deck_stats tool).
export function profileSections(stats) {
  const { profile } = stats;
  const opening = profile.opening
    ? [
        `Opening ${OPENING_HAND}: early ramp ${percent(profile.opening.earlyRamp)}; lands and early ramp together 3 or more ${percent(profile.opening.threeSources)}`,
      ]
    : [];
  const spellLands = profile.spellLands
    ? [
        `Spell//land cards: ${profile.spellLands}, counted as ${profile.spellLandLands.toFixed(2)} lands in Karsten's suggestion`,
      ]
    : [];
  return {
    ramp: [...rampLines(profile), ...opening],
    draw: flowLines(profile.flow),
    interaction: interactionLines(profile.interaction),
    mana: [...manaBaseLines(profile.manaBase), ...spellLands],
    commander: [...castingLines(profile.casting), ...planShapeLines(profile.shape, profile.commanders)],
  };
}

export const profileLines = (stats) => Object.values(profileSections(stats)).flat();
