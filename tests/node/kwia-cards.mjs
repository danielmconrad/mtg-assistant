// Real cards from the deck that started the ramp work (Kwia Vigorbloom's lifegain-to-Lotus engine), with
// their Oracle text as Scryfall gives it, plus a few others that test the edges of each mana kind.
import { card } from '../core/fixtures.mjs';

const creature = (name, manaCost, manaValue, subtypes, oracleText, fields = {}) =>
  card(name, { typeLine: `Creature — ${subtypes}`, manaCost, manaValue, oracleText, ...fields });

export const kwia = card('Kwia Vigorbloom', {
  typeLine: 'Legendary Creature — Elder Sphinx',
  manaCost: '{3}{G}{W}{W}',
  manaValue: 6,
  colorIdentity: ['G', 'W'],
  oracleText:
    'Flying, vigilance, lifelink, ward {2}\nWhenever you gain life, create a colorless artifact token named Lotus with "{T}, Sacrifice this token: Add three mana of any one color." This ability triggers only once each turn.',
});

export const solRing = card('Sol Ring', {
  typeLine: 'Artifact',
  manaCost: '{1}',
  manaValue: 1,
  oracleText: '{T}: Add {C}{C}.',
  producedMana: ['C'],
});
export const arcaneSignet = card('Arcane Signet', {
  typeLine: 'Artifact',
  manaCost: '{2}',
  manaValue: 2,
  oracleText: "{T}: Add one mana of any color in your commander's color identity.",
  producedMana: ['W', 'U', 'B', 'R', 'G'],
});
export const hotDogCart = card('Hot Dog Cart', {
  typeLine: 'Artifact',
  manaCost: '{3}',
  manaValue: 3,
  oracleText:
    'When this artifact enters, create a Food token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")\n{T}: Add one mana of any color.',
  producedMana: ['W', 'U', 'B', 'R', 'G'],
});
export const greatForestDruid = creature(
  'Great Forest Druid',
  '{1}{G}',
  2,
  'Treefolk Druid',
  '{T}: Add one mana of any color.',
  { producedMana: ['W', 'U', 'B', 'R', 'G'] },
);
export const delightedHalfling = creature(
  'Delighted Halfling',
  '{G}',
  1,
  'Halfling Citizen',
  "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a legendary spell, and that spell can't be countered.",
  { producedMana: ['C', 'W', 'U', 'B', 'R', 'G'] },
);
export const woodElves = creature(
  'Wood Elves',
  '{2}{G}',
  3,
  'Elf Scout',
  'When this creature enters, search your library for a Forest card, put that card onto the battlefield, then shuffle.',
);
export const studiousFirstYear = card('Studious First-Year // Rampant Growth', {
  typeLine: 'Creature — Bear Wizard // Sorcery',
  frontType: 'Creature — Bear Wizard',
  manaCost: '{G} // {1}{G}',
  manaValue: 1,
  oracleText:
    "This creature enters prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)\nSearch your library for a basic land card, put that card onto the battlefield tapped, then shuffle.",
});
export const naturesLore = card("Nature's Lore", {
  manaCost: '{1}{G}',
  manaValue: 2,
  oracleText: 'Search your library for a Forest card, put that card onto the battlefield, then shuffle.',
});
export const elvenChorus = card('Elven Chorus', {
  typeLine: 'Enchantment',
  manaCost: '{3}{G}',
  manaValue: 4,
  oracleText:
    'You may look at the top card of your library any time.\nYou may cast creature spells from the top of your library.\nCreatures you control have "{T}: Add one mana of any color."',
});
export const bilbo = creature(
  'Bilbo, Fellow Conspirator',
  '{2}{G}',
  3,
  'Halfling Citizen',
  'If you would create a Food token, instead create a Food token and a Treasure token.',
  { typeLine: 'Legendary Creature — Halfling Citizen', frontType: 'Legendary Creature — Halfling Citizen' },
);
export const baskingBroodscale = creature(
  'Basking Broodscale',
  '{1}{G}',
  2,
  'Eldrazi Lizard',
  'Devoid (This card has no color.)\n{1}{G}: Adapt 1. (If this creature has no +1/+1 counters on it, put a +1/+1 counter on it.)\nWhenever one or more +1/+1 counters are put on this creature, you may create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
);
export const soulWarden = creature(
  'Soul Warden',
  '{W}',
  1,
  'Human Cleric',
  'Whenever another creature enters, you gain 1 life.',
);
export const scavengingOoze = creature(
  'Scavenging Ooze',
  '{1}{G}',
  2,
  'Ooze',
  '{G}: Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this creature and you gain 1 life.',
);
export const manyPartings = card('Many Partings', {
  manaCost: '{G}',
  manaValue: 1,
  oracleText:
    'Search your library for a basic land card, reveal it, put it into your hand, then shuffle. Create a Food token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")',
});

// Edge cases outside the deck.
export const darkRitual = card('Dark Ritual', {
  typeLine: 'Instant',
  manaCost: '{B}',
  manaValue: 1,
  oracleText: 'Add {B}{B}{B}.',
  producedMana: ['B'],
});
export const cultivate = card('Cultivate', {
  manaCost: '{2}{G}',
  manaValue: 3,
  oracleText:
    'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.',
});
export const lotusCobra = creature(
  'Lotus Cobra',
  '{1}{G}',
  2,
  'Snake',
  'Landfall — Whenever a land you control enters, add one mana of any color.',
  { producedMana: ['W', 'U', 'B', 'R', 'G'] },
);
export const ashnodsAltar = card("Ashnod's Altar", {
  typeLine: 'Artifact',
  manaCost: '{3}',
  manaValue: 3,
  oracleText: 'Sacrifice a creature: Add {C}{C}.',
  producedMana: ['C'],
});
export const treasureElf = creature(
  'Prosperous Innkeeper',
  '{1}{G}',
  2,
  'Halfling Citizen',
  'When this creature enters, create a Treasure token.\nWhenever another creature you control enters, you gain 1 life.',
);
export const exploration = card('Exploration', {
  typeLine: 'Enchantment',
  manaCost: '{G}',
  manaValue: 1,
  oracleText: 'You may play an additional land on each of your turns.',
});
export const smotheringTithe = card('Smothering Tithe', {
  typeLine: 'Enchantment',
  manaCost: '{3}{W}',
  manaValue: 4,
  oracleText:
    "Whenever an opponent draws a card, that player may pay {2}. If the player doesn't, you create a Treasure token.",
});
export const krosanVerge = card('Krosan Verge', {
  typeLine: 'Land',
  oracleText: '{T}: Add {C}.',
  producedMana: ['C'],
});
export const ashBarrens = card('Ash Barrens', {
  typeLine: 'Land',
  oracleText: '{T}: Add {C}.\nBasic landcycling {1}',
});
export const generousEnt = creature(
  'Generous Ent',
  '{5}{G}',
  6,
  'Treefolk',
  'Reach\nWhen this creature enters, create a Food token.\nForestcycling {1} ({1}, Discard this card: Search your library for a Forest card, reveal it, put it into your hand, then shuffle.)',
);
export const plainSpell = card('Divination', { manaCost: '{2}{U}', manaValue: 3, oracleText: 'Draw two cards.' });

export const KWIA_RAMP_LABELLED = [
  solRing,
  arcaneSignet,
  greatForestDruid,
  delightedHalfling,
  studiousFirstYear,
  naturesLore,
  woodElves,
  hotDogCart,
  elvenChorus,
  bilbo,
  baskingBroodscale,
  soulWarden,
  scavengingOoze,
  manyPartings,
];
