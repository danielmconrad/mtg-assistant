// The plan around a commander, read from rules text: the curve against the commander's own mana value
// (in Karsten's optimal Commander decks an N-mana commander means no other N-drops, since the deck starts
// with that spell in the command zone), what can protect or bring back the commander, tutors (which bear on
// brackets), and the cards that pay off each commander theme as well as those that feed it.
import { isLand } from '../core/card.mjs';
import { THEMES, commanderThemeIndexes } from '../core/commander-themes.mjs';
import { ROLE_PATTERNS } from '../core/search.mjs';
import { isSpellLand } from './mana-base.mjs';

const RECURSION =
  /\breturn (?:target |up to one target |another target )?(?:legendary )?(?:creature|permanent) cards? [^.]*from your graveyard to (?:the battlefield|your hand)|\bput (?:target |a )?(?:legendary )?creature card [^.]*from (?:a|your) graveyard onto the battlefield|\bcommander[^.]*\bfrom the command zone\b|\bput (?:target )?commander\b[^.]*into your hand/i;
const LAND_SEARCH =
  /^(?:a |an |up to \w+ )?(?:basic )?(?:land|snow land|plains|island|swamp|mountain|forest|desert|gate)\b/i;
const TUTOR = /\bsearch(?:es)? your library for ([^.]*?)\bcards?\b/gi;

// A tutor finds a card other than a land.
export function isTutor(card) {
  for (const match of card.oracleText.matchAll(TUTOR)) {
    const sought = match[1].trim();
    if (!LAND_SEARCH.test(sought) && !/\bland\b/i.test(sought.split(/,| or /)[0])) return true;
  }
  return false;
}

export const protectsCreature = (card) => ROLE_PATTERNS.protection.test(card.oracleText);
export const recursCreature = (card) => RECURSION.test(card.oracleText);

// A card feeds a theme by more than the words that say it cares ("whenever you gain life" isn't lifegain).
function feedsBeyondCaring(theme, card) {
  const stripped = card.oracleText.replace(new RegExp(theme.cares.source, 'gi'), '');
  return theme.feeds({ ...card, oracleText: stripped });
}

const sum = (items) => items.reduce((total, { entry }) => total + entry.quantity, 0);

// read is the deck's entries as { entry, card }; commanders are card objects.
export function planShape(read, commanders) {
  const spells = read.filter(({ card }) => !isLand(card) && !isSpellLand(card));
  const commanderValue = Math.max(0, ...commanders.map((card) => card.manaValue));
  const themes = [...new Set(commanders.flatMap(commanderThemeIndexes))].map((position) => THEMES[position]);
  return {
    commanderValue,
    atCommanderValue: commanders.length ? sum(spells.filter(({ card }) => card.manaValue === commanderValue)) : 0,
    earlyPlays: sum(spells.filter(({ card }) => card.manaValue >= 1 && card.manaValue <= 3)),
    protection: spells.filter(({ card }) => protectsCreature(card)),
    recursion: spells.filter(({ card }) => recursCreature(card)),
    tutors: spells.filter(({ card }) => isTutor(card)),
    payoffs: themes.map((theme) => ({
      name: theme.name,
      feeds: sum(read.filter(({ card }) => feedsBeyondCaring(theme, card))),
      payoffs: sum(read.filter(({ card }) => theme.cares.test(card.oracleText))),
    })),
  };
}

const names = (items) => items.map(({ card }) => card.name).join(', ');

export function planShapeLines(shape, commanders) {
  if (!commanders.length) return [];
  const leader = commanders.toSorted((first, second) => second.manaValue - first.manaValue)[0];
  const lines = [
    `Curve around ${leader.name} (${shape.commanderValue}): ${shape.atCommanderValue} other cards at mana value ${shape.commanderValue} (Karsten's optimal Commander curves have none at the commander's mana value); ${shape.earlyPlays} plays at mana value 1–3`,
    `Commander backup by rules text: protection ${sum(shape.protection)}${shape.protection.length ? ` (${names(shape.protection)})` : ''}; recursion ${sum(shape.recursion)}${shape.recursion.length ? ` (${names(shape.recursion)})` : ''}`,
    `Tutors (search for a card other than a land): ${sum(shape.tutors)}${shape.tutors.length ? ` (${names(shape.tutors)})` : ''}`,
  ];
  if (shape.payoffs.length) {
    lines.push(
      `Commander themes, cards that feed them and cards that pay them off: ${shape.payoffs.map(({ name, feeds, payoffs }) => `${name} ${feeds} feed, ${payoffs} pay off`).join('; ')}`,
    );
  }
  return lines;
}
