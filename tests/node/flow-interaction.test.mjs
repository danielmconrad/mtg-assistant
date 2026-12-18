import { describe, expect, it } from 'vitest';
import { cardFlow } from '../../src/analysis/card-flow.mjs';
import { measuredStats, profileLines } from '../../src/analysis/deck-profile.mjs';
import { interactionOf } from '../../src/analysis/interaction.mjs';
import { card, entry, forest, indexOf } from '../core/fixtures.mjs';
import { elvenChorus, kwia } from './kwia-cards.mjs';

const spell = (name, oracleText, fields = {}) => card(name, { oracleText, manaValue: 2, ...fields });
const instant = (name, oracleText, fields = {}) => spell(name, oracleText, { typeLine: 'Instant', ...fields });
const creature = (name, oracleText, fields = {}) =>
  card(name, { typeLine: 'Creature — Test', oracleText, manaValue: 3, ...fields });

const rhystic = card('Rhystic Study', {
  typeLine: 'Enchantment',
  manaValue: 3,
  oracleText: 'Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.',
});
const arena = card('Phyrexian Arena', {
  typeLine: 'Enchantment',
  manaValue: 3,
  oracleText: 'At the beginning of your upkeep, you draw a card and you lose 1 life.',
});
const harmonize = spell('Harmonize', 'Draw three cards.', { manaValue: 4 });
const opt = instant('Opt', 'Scry 1.\nDraw a card.', { manaValue: 1 });
const wallOfOmens = creature('Wall of Omens', 'Defender\nWhen this creature enters, draw a card.');
const mulldrifter = creature('Mulldrifter', 'Flying\nWhen this creature enters, draw two cards.\nEvoke {2}{U}');
const lightUp = spell(
  'Light Up the Stage',
  'Spectacle {R}\nExile the top two cards of your library. Until the end of your next turn, you may play those cards.',
);
const wheel = spell('Wheel of Fortune', 'Each player discards their hand, then draws seven cards.', { manaValue: 3 });
const brainstone = card('Brainstone', {
  typeLine: 'Artifact',
  manaValue: 1,
  oracleText:
    '{2}, {T}, Sacrifice this artifact: Draw three cards, then put two cards from your hand on top of your library in any order.',
});
const preordainLike = spell('Peek Ahead', 'Look at the top two cards of your library. Put one into your hand.');
const temple = card('Scry Land', { typeLine: 'Land', oracleText: 'When this land enters, scry 1.' });
const jace = spell('Bad Gift', 'Target opponent draws two cards.');

const swords = instant('Swords to Plowshares', 'Exile target creature. Its controller gains life equal to its power.', {
  manaValue: 1,
});
const beastWithin = instant(
  'Beast Within',
  'Destroy target permanent. Its controller creates a 3/3 green Beast creature token.',
  {
    manaValue: 3,
  },
);
const naturalize = instant('Naturalize', 'Destroy target artifact or enchantment.');
const negate = instant('Negate', 'Counter target noncreature spell.');
const bolt = instant('Lightning Bolt', 'Lightning Bolt deals 3 damage to any target.', { manaValue: 1 });
const wrath = spell('Wrath of God', "Destroy all creatures. They can't be regenerated.", { manaValue: 4 });
const austere = spell(
  'Austere Command',
  'Choose two —\n• Destroy all artifacts.\n• Destroy all enchantments.\n• Destroy all creatures with mana value 3 or less.\n• Destroy all creatures with mana value 4 or greater.',
  { manaValue: 6 },
);
const rift = instant(
  'Cyclonic Rift',
  "Return target nonland permanent you don't control to its owner's hand.\nOverload {6}{U}",
);
const chupacabra = creature(
  'Ravenous Chupacabra',
  'When this creature enters, destroy target creature an opponent controls.',
  { manaValue: 4 },
);
const settle = instant('Settle the Wreckage', 'Exile all attacking creatures target player controls.', {
  manaValue: 4,
});
const ooze = creature(
  'Scavenging Ooze',
  '{G}: Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this creature and you gain 1 life.',
  { manaValue: 2 },
);
const sorceryOutlet = creature('Slow Shooter', '{T}: Destroy target artifact. Activate only as a sorcery.');
const blasphemous = spell('Massacre Girl Lite', 'Blasphemous Act deals 13 damage to each creature.', { manaValue: 9 });
const oneSided = spell('Ruinous Ultimatum', 'Destroy all nonland permanents your opponents control.', { manaValue: 7 });

describe('cardFlow', () => {
  it('sorts draw into engines, burst, impulse, wheels, cantrips and selection', () => {
    const kinds = Object.fromEntries(
      [
        rhystic,
        arena,
        elvenChorus,
        harmonize,
        mulldrifter,
        brainstone,
        lightUp,
        wheel,
        opt,
        wallOfOmens,
        preordainLike,
        temple,
        jace,
      ].map((value) => [value.name, cardFlow(value)]),
    );
    expect(kinds).toEqual({
      'Rhystic Study': 'engine',
      'Phyrexian Arena': 'engine',
      'Elven Chorus': 'engine',
      Harmonize: 'burst',
      Mulldrifter: 'burst',
      Brainstone: 'burst',
      'Light Up the Stage': 'impulse',
      'Wheel of Fortune': 'wheel',
      Opt: 'cantrip',
      'Wall of Omens': 'cantrip',
      'Peek Ahead': 'selection',
      'Scry Land': 'selection',
      'Bad Gift': null,
    });
  });
});

describe('interactionOf', () => {
  it('reads what targeted answers reach, at what speed and cost', () => {
    expect(interactionOf(swords)).toMatchObject({ targets: ['creature'], instant: true, cheap: true, wipe: null });
    expect(interactionOf(beastWithin).targets).toEqual(['creature', 'artifact', 'enchantment', 'planeswalker', 'land']);
    expect(interactionOf(naturalize).targets).toEqual(['artifact', 'enchantment']);
    expect(interactionOf(negate).targets).toEqual(['spell']);
    expect(interactionOf(bolt).targets).toEqual(['creature', 'planeswalker']);
    expect(interactionOf(rift).targets).toEqual(['creature', 'artifact', 'enchantment', 'planeswalker']);
    expect(interactionOf(chupacabra)).toMatchObject({ targets: ['creature'], instant: false, cheap: false });
    expect(interactionOf(ooze)).toMatchObject({ targets: ['graveyard'], instant: true });
    expect(interactionOf(sorceryOutlet)).toMatchObject({ targets: ['artifact'], instant: false });
    expect(interactionOf(harmonize)).toBeNull();
  });

  it('reads wipes, merging modes and noticing the one-sided ones', () => {
    expect(interactionOf(wrath).wipe).toEqual({ types: ['creature'], oneSided: false });
    expect(interactionOf(austere).wipe).toEqual({ types: ['creature', 'artifact', 'enchantment'], oneSided: false });
    expect(interactionOf(blasphemous).wipe).toEqual({ types: ['creature'], oneSided: false });
    expect(interactionOf(oneSided).wipe.oneSided).toBe(true);
    expect(interactionOf(settle).wipe.types).toEqual(['creature']);
  });
});

describe('deck_stats lines', () => {
  it('counts card advantage against the draw target, and summarizes interaction', () => {
    const cards = [rhystic, harmonize, opt, swords, naturalize, wrath, negate];
    const index = indexOf(kwia, forest, ...cards);
    const deck = {
      schema_version: 1,
      name: 'Mixed',
      format: 'commander',
      status: 'draft',
      allow_proxies: false,
      primer: 'Test',
      commanders: [entry(kwia.name)],
      mainboard: [entry(forest.name, 92), ...cards.map((value) => entry(value.name, 1, { role: 'draw' }))],
    };
    const stats = measuredStats(deck, index);
    expect(stats.roleTargets.targets.find(({ role }) => role === 'draw')).toMatchObject({ count: 2, min: 12 });
    const lines = profileLines(stats).join('\n');
    expect(lines).toContain(
      'Card advantage by rules text (2+ cards from one card): 2 (engine 1, burst 1, impulse 0, wheel 0) · cantrips 1 · selection 0',
    );
    expect(lines).toContain(
      'Interaction by rules text: 3 targeted (instant speed 3, mana value 2 or less 3); wipes 1 (one-sided 0); answers to creature 2, artifact 1, enchantment 1, planeswalker 0, land 0, spell 1, graveyard 0',
    );
  });
});
