import { describe, expect, it } from 'vitest';
import { measuredStats, profileLines } from '../../src/analysis/deck-profile.mjs';
import { isTutor, protectsCreature, recursCreature } from '../../src/analysis/plan-shape.mjs';
import { card, entry, forest, indexOf } from '../core/fixtures.mjs';
import { cultivate, kwia, soulWarden, woodElves } from './kwia-cards.mjs';

const demonicTutor = card('Demonic Tutor', {
  manaValue: 2,
  oracleText: 'Search your library for a card, put that card into your hand, then shuffle.',
});
const worldly = card('Worldly Tutor', {
  typeLine: 'Instant',
  manaValue: 1,
  oracleText: 'Search your library for a creature card, reveal it, then shuffle and put the card on top.',
});
const heroicIntervention = card('Heroic Intervention', {
  typeLine: 'Instant',
  manaValue: 2,
  oracleText: 'Permanents you control gain hexproof and indestructible until end of turn.',
});
const swiftfoot = card('Swiftfoot Boots', {
  typeLine: 'Artifact — Equipment',
  manaValue: 2,
  oracleText: 'Equipped creature has hexproof and haste.\nEquip {1}',
});
const resurrection = card('Resurrection', {
  manaValue: 3,
  oracleText: 'Return target creature card from your graveyard to the battlefield.',
});
const sixDrop = card('Big Angel', { typeLine: 'Creature — Angel', manaValue: 6, oracleText: 'Flying' });
const lifePayoff = card('Ajani’s Pridemate', {
  typeLine: 'Creature — Cat Soldier',
  manaValue: 2,
  oracleText: 'Whenever you gain life, put a +1/+1 counter on this creature.',
});

describe('plan-shape tests', () => {
  it('tells tutors from land searches', () => {
    expect([demonicTutor, worldly].every(isTutor)).toBe(true);
    expect([cultivate, woodElves].some(isTutor)).toBe(false);
  });

  it('finds protection and recursion that can cover a commander', () => {
    expect([heroicIntervention, swiftfoot].every(protectsCreature)).toBe(true);
    expect(recursCreature(resurrection)).toBe(true);
    expect(protectsCreature(soulWarden) || recursCreature(soulWarden)).toBe(false);
  });
});

describe('planShape in deck_stats', () => {
  it('reports the curve around the commander, its backup, tutors and theme payoffs', () => {
    const cards = [demonicTutor, worldly, heroicIntervention, swiftfoot, resurrection, sixDrop, soulWarden, lifePayoff];
    const index = indexOf(kwia, forest, ...cards);
    const deck = {
      schema_version: 1,
      name: 'Kwia',
      format: 'commander',
      status: 'draft',
      allow_proxies: false,
      primer: 'Test',
      commanders: [entry(kwia.name)],
      mainboard: [entry(forest.name, 90), ...cards.map((value) => entry(value.name, value === sixDrop ? 2 : 1))],
    };
    const stats = measuredStats(deck, index);
    expect(stats.profile.shape).toMatchObject({ commanderValue: 6, atCommanderValue: 2, earlyPlays: 7 });
    const lines = profileLines(stats).join('\n');
    expect(lines).toContain(
      "Curve around Kwia Vigorbloom (6): 2 other cards at mana value 6 (Karsten's optimal Commander curves have none at the commander's mana value); 7 plays at mana value 1–3",
    );
    expect(lines).toContain(
      'Commander backup by rules text: protection 2 (Heroic Intervention, Swiftfoot Boots); recursion 1 (Resurrection)',
    );
    expect(lines).toContain('Tutors (search for a card other than a land): 2 (Demonic Tutor, Worldly Tutor)');
    expect(lines).toContain(
      // Kwia's Lotus is an artifact token, so tokens and artifacts are its themes too; Swiftfoot Boots is an
      // artifact, and Ajani's Pridemate cares about lifegain without feeding it.
      'Commander themes, cards that feed them and cards that pay them off: tokens 0 feed, 0 pay off; artifacts 1 feed, 0 pay off; lifegain 1 feed, 1 pay off',
    );
  });
});
