// A 100-card deck's mana base against Frank Karsten's colored-source tables ("How Many Sources Do You
// Need to Consistently Cast Your Spells? A 2022 Update"): the sources each cost needs to be cast on curve
// 89 + MV percent of the time given enough lands, with Commander's free mulligan and first draw. Lands
// count fully; ramp, spell//land cards and fetches count partly, by Karsten's weights. Tapped lands are
// counted, not judged: Karsten gives no Commander number, and the castability simulation charges for them.
import { isLand } from '../core/card.mjs';
import { FORMATS } from '../core/formats.mjs';

const COLORS = ['W', 'U', 'B', 'R', 'G'];

// Karsten's 99-card column: the sources needed for generic + pips of one color, by pips then generic.
const SOURCES_NEEDED = {
  1: [19, 19, 18, 16, 15, 14],
  2: [30, 28, 26, 23, 22, 20],
  3: [36, 33, 30, 28, 26],
  4: [39, 36],
};

// The sources a cost needs for one color; a gold card needs one more of each color (Karsten's rule).
export function sourcesNeeded(generic, pips, gold) {
  const row = SOURCES_NEEDED[Math.min(pips, 4)];
  return row[Math.min(generic, row.length - 1)] + (gold ? 1 : 0);
}

const SENTENCE = /(?<=\.)\s+|\n/;

// always: enters tapped with no way out; conditional: unless or if something holds; untapped otherwise.
export function tappedKind(card) {
  const sentences = card.oracleText
    .split(SENTENCE)
    .filter((sentence) => /\benters (?:the battlefield )?tapped\b/i.test(sentence));
  if (!sentences.length) return 'untapped';
  return sentences.some((sentence) => /\bunless\b|\bif you (?:control|don)|\bif it's not\b/i.test(sentence))
    ? 'conditional'
    : 'always';
}

const BASIC_TYPES = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };

// A land's colors and how fully each counts: what it makes, or for a fetch what it can find (a full source
// in a two-color deck, two-thirds with three or more colors, as Karsten counts Fabled Passage).
function landSource(card, identity) {
  const made = card.producedMana.filter((color) => identity.includes(color));
  if (made.length) return { colors: made, weight: 1 };
  if (!/\bsearch your library\b/i.test(card.oracleText)) return { colors: [], weight: 0 };
  const named = Object.entries(BASIC_TYPES)
    .filter(([type]) => new RegExp(`\\b${type}\\b`).test(card.oracleText))
    .map(([, color]) => color)
    .filter((color) => identity.includes(color));
  if (named.length) return { colors: named, weight: 1 };
  return { colors: identity, weight: identity.length <= 2 ? 1 : 2 / 3 };
}

// What a nonland source adds to a color's count for a spell of mana value manaValue (Karsten): a dork half
// for MV 2+, a rock three quarters for MV 3+, two-mana land ramp three quarters for MV 3+, three-mana land
// ramp half for MV 5+, a one-shot Treasure a quarter for MV 3+.
function rampWeight(source, cardValue, manaValue) {
  if (source.kind === 'one-shot') return manaValue >= 3 ? 0.25 : 0;
  if (source.kind !== 'ramp') return 0;
  if (source.landRamp) {
    if (cardValue <= 2) return manaValue >= 3 ? 0.75 : 0;
    return manaValue >= 5 ? 0.5 : 0;
  }
  if (source.dork) return manaValue >= 2 ? 0.5 : 0;
  return manaValue >= 3 ? 0.75 : 0;
}

// A spell//land modal double-faced card: a spell on the front, a land on a later face.
export const isSpellLand = (card) =>
  !isLand(card) &&
  card.typeLine.includes(' // ') &&
  card.typeLine
    .split(' // ')
    .slice(1)
    .some((face) => face.includes('Land'));

// Each color's sources for a spell of a given mana value, from the deck's entries ({ entry, card, source }).
function sourceCounter(read, identity) {
  return (color, manaValue) => {
    let count = 0;
    for (const { entry, card, source } of read) {
      if (isLand(card)) {
        const land = landSource(card, identity);
        const turnOneUntapped = manaValue > 1 || tappedKind(card) === 'untapped';
        if (land.colors.includes(color) && turnOneUntapped) count += entry.quantity * land.weight;
      } else if (isSpellLand(card) && card.producedMana.includes(color)) {
        count += entry.quantity * (card.rarity === 'mythic' ? 1 : 0.8);
      } else if (source?.colors?.includes(color)) {
        count += entry.quantity * rampWeight(source, card.manaValue, manaValue);
      }
    }
    return count;
  };
}

// Pips per color in a cost's front face and its generic mana; hybrid and Phyrexian symbols count as generic.
function costShape(card) {
  const pips = {};
  let generic = 0;
  for (const [, symbol] of card.manaCost.split(' // ')[0].matchAll(/\{([^}]+)\}/g)) {
    if (COLORS.includes(symbol)) pips[symbol] = (pips[symbol] ?? 0) + 1;
    else if (/^\d+$/.test(symbol)) generic += Number(symbol);
    else if (symbol !== 'X') generic += 1;
  }
  return { pips, generic };
}

// The most demanding cost for each color among the commanders and nonland cards.
function requirements(cards) {
  const hardest = new Map();
  for (const card of cards) {
    const { pips, generic } = costShape(card);
    const colors = Object.keys(pips);
    for (const color of colors) {
      const otherPips = colors.filter((other) => other !== color).reduce((sum, other) => sum + pips[other], 0);
      const needed = sourcesNeeded(generic + otherPips, pips[color], colors.length > 1);
      if (!hardest.has(color) || needed > hardest.get(color).needed) {
        hardest.set(color, { color, needed, card, gold: colors.length > 1 });
      }
    }
  }
  return [...hardest.values()];
}

// The mana base report for a 100-card deck, or null for other sizes (Karsten's tables are per size).
export function manaBase(deck, read, commanders, identity) {
  if (FORMATS[deck.format]?.size !== 100) return null;
  const lands = read.filter(({ card }) => isLand(card));
  const tapped = { always: 0, conditional: 0, untapped: 0 };
  for (const { entry, card } of lands) tapped[tappedKind(card)] += entry.quantity;
  const count = sourceCounter(read, identity);
  const spells = [...commanders, ...read.filter(({ card }) => !isLand(card)).map(({ card }) => card)];
  const needs = requirements(spells)
    .filter(({ color }) => identity.includes(color))
    .map((need) => ({ ...need, have: count(need.color, need.card.manaValue) }))
    .sort((first, second) => COLORS.indexOf(first.color) - COLORS.indexOf(second.color));
  const sources = identity
    .filter((color) => COLORS.includes(color))
    .map((color) => ({ color, count: count(color, 3) }));
  return { tapped, sources, needs };
}

const oneDecimal = (value) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

export function manaBaseLines(base) {
  if (!base) return [];
  const { tapped, sources, needs } = base;
  const needLine = needs.map(({ color, needed, card, gold, have }) => {
    const short = needed - have;
    const verdict = short > 0 ? `short ${oneDecimal(short)}` : 'met';
    return `${color} ${needed} for ${card.name} ${card.manaCost}${gold ? ' (gold, +1)' : ''}: have ${oneDecimal(have)}, ${verdict}`;
  });
  return [
    `Tapped lands: ${tapped.always} always, ${tapped.conditional} conditionally, ${tapped.untapped} untapped`,
    `Colored sources for a 3-drop (lands, plus Karsten's partial credit for ramp, fetches and spell//lands): ${sources.map(({ color, count }) => `${color} ${oneDecimal(count)}`).join(', ') || 'none'}`,
    ...(needLine.length ? [`Karsten's sources to cast on curve (99 cards): ${needLine.join('; ')}`] : []),
  ];
}
