import { describe, expect, it } from 'vitest';
import {
  costOf,
  isKarstenCheap,
  isSpellLand,
  measuredStats,
  profileLines,
  rampTarget,
} from '../../src/analysis/deck-profile.mjs';
import { card, entry, forest, indexOf } from '../core/fixtures.mjs';
import {
  KWIA_RAMP_LABELLED,
  darkRitual,
  kwia,
  manyPartings,
  studiousFirstYear,
  plainSpell,
  solRing,
  soulWarden,
} from './kwia-cards.mjs';

const plains = card('Plains', { typeLine: 'Basic Land — Plains', colorIdentity: ['W'], producedMana: ['W'] });
const filler = card('Filler Bear', { typeLine: 'Creature — Bear', manaCost: '{1}{G}', manaValue: 3 });
const tithe = card('Treasure Tithe', {
  typeLine: 'Enchantment',
  manaCost: '{1}{W}',
  manaValue: 2,
  oracleText: 'At the beginning of your upkeep, create a Treasure token.',
});
const valakut = card('Emeria’s Call // Emeria, Shattered Skyclave', {
  typeLine: 'Sorcery // Land',
  frontType: 'Sorcery',
  manaCost: '{4}{W}{W}{W}',
  manaValue: 7,
  rarity: 'mythic',
  producedMana: ['W'],
  oracleText:
    'Create two 4/4 white Angel Warrior creature tokens with flying.\nAs Emeria enters, you may pay 3 life. If you don’t, it enters tapped.',
});

const index = indexOf(kwia, forest, plains, filler, tithe, valakut, ...KWIA_RAMP_LABELLED);
const kwiaDeck = (fields = {}) => ({
  schema_version: 1,
  name: 'Kwia',
  format: 'commander',
  status: 'draft',
  allow_proxies: false,
  primer: 'Gain life, make Lotuses.',
  commanders: [entry(kwia.name)],
  mainboard: [
    entry(forest.name, 18, { role: 'land' }),
    entry(plains.name, 17, { role: 'land' }),
    ...KWIA_RAMP_LABELLED.map((value) => entry(value.name, 1, { role: 'ramp' })),
    entry(tithe.name, 1, { role: 'synergy' }),
    entry(filler.name, 49),
  ],
  ...fields,
});

describe('measuredStats', () => {
  it('counts ramp by rules text and lists the labels it disagrees with', () => {
    const stats = measuredStats(kwiaDeck(), index);
    const { ramp } = stats.profile;
    // Treasure Tithe makes mana every turn without a ramp label.
    expect([ramp.ramp, ramp.early, ramp.mid, ramp.late]).toEqual([10, 7, 3, 0]);
    expect(ramp.conditional.map(({ card: value }) => value.name)).toEqual([
      'Bilbo, Fellow Conspirator',
      'Basking Broodscale',
    ]);
    expect(ramp.commander.map(({ card: value }) => value.name)).toEqual(['Soul Warden', 'Scavenging Ooze']);
    expect(ramp.filtering.map(({ card: value }) => value.name)).toEqual(['Many Partings']);
    expect(ramp.labelledNotRamp).toHaveLength(5);
    expect(ramp.unlabelledMakers.map(({ card: value }) => value.name)).toEqual(['Treasure Tithe']);
  });

  it('judges ramp by rules text against a target scaled for a 6-mana commander', () => {
    const stats = measuredStats(kwiaDeck(), index);
    expect(stats.roles.get('ramp')).toBe(14);
    expect(stats.roleTargets.source).toMatch(/Command Zone 2025 template, ramp scaled for a 6-mana commander/);
    expect(stats.roleTargets.targets.find(({ role }) => role === 'ramp')).toEqual({
      role: 'ramp',
      count: 10,
      min: 11,
      max: 14,
      status: 'under',
    });
    const own = measuredStats(kwiaDeck({ role_targets: { ramp: { min: 8 } } }), index);
    expect(own.roleTargets.targets).toEqual([{ role: 'ramp', count: 10, min: 8, max: null, status: 'within' }]);
  });

  it('simulates casting the commander, and says so in deck_stats', () => {
    const stats = measuredStats(kwiaDeck(), index);
    const [casting] = stats.profile.casting;
    expect(casting).toMatchObject({ name: 'Kwia Vigorbloom', manaValue: 6, multiplayer: true });
    const chances = casting.byTurn.map(({ chance }) => chance);
    expect(chances).toEqual([...chances].sort((first, second) => first - second));
    expect(chances[4]).toBeGreaterThan(0);
    expect(chances[9]).toBeGreaterThan(0.8);
    const lines = profileLines(stats).join('\n');
    expect(lines).toMatch(/^Ramp by rules text: 10 \(early 7, mid 3, late 0\)/);
    expect(lines).toContain('conditional 2 (Bilbo, Fellow Conspirator: if you would create a Food token;');
    expect(lines).toContain('commander-dependent 2 (Soul Warden → Kwia Vigorbloom; Scavenging Ooze → Kwia Vigorbloom)');
    expect(lines).toContain('filtering 1 (Many Partings)');
    expect(lines).toContain("Makes mana but isn't labelled ramp: Treasure Tithe");
    expect(lines).toMatch(
      /Kwia Vigorbloom \(6\) from lands and ramp alone \(4-player rules[^)]*\): turn 5 \d+%, turn 6 \d+%, turn 7 \d+%; median turn \d+/,
    );
  });

  it("uses Karsten's own rules-text test for cheap spells and credits spell//land cards", () => {
    expect([solRing, darkRitual, studiousFirstYear].every(isKarstenCheap)).toBe(true);
    // Karsten's test excludes any text with "sacrifice", which Many Partings' Food reminder has.
    expect([plainSpell, soulWarden, forest, manyPartings].some(isKarstenCheap)).toBe(false);
    expect(isSpellLand(valakut)).toBe(true);
    const base = measuredStats(kwiaDeck(), index);
    // Sol Ring, Arcane Signet, Great Forest Druid, Delighted Halfling, Rampant Growth and Basking Broodscale.
    expect(base.cheapRampAndDraw).toBe(6);
    expect(base.cheapRule).toMatch(/Karsten/);
    const withMdfc = measuredStats(
      kwiaDeck({ mainboard: [...kwiaDeck().mainboard.slice(0, -1), entry(filler.name, 48), entry(valakut.name)] }),
      index,
    );
    expect(withMdfc.profile).toMatchObject({ spellLands: 1, spellLandLands: 0.74 });
    expect(profileLines(withMdfc).join('\n')).toContain('Spell//land cards: 1, counted as 0.74 lands');
  });

  it('reads costs and scales the ramp target', () => {
    expect(costOf(kwia)).toEqual({ total: 6, pips: { G: 1, W: 2 } });
    expect([2, 3, 4, 5, 6, 8].map((value) => rampTarget(value).min)).toEqual([6, 6, 9, 10, 11, 11]);
  });

  it('leaves non-commander decks without a template or castability', () => {
    const stats = measuredStats(kwiaDeck({ format: 'casual-60', commanders: [] }), index);
    expect(stats.roleTargets).toEqual({ source: null, targets: [] });
    expect(stats.profile.casting).toEqual([]);
  });
});
