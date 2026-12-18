import { describe, expect, it } from 'vitest';
import { entryManaSource, manaSource, speedOf } from '../../src/analysis/mana-sources.mjs';
import {
  arcaneSignet,
  ashBarrens,
  ashnodsAltar,
  baskingBroodscale,
  bilbo,
  cultivate,
  darkRitual,
  delightedHalfling,
  elvenChorus,
  exploration,
  generousEnt,
  greatForestDruid,
  hotDogCart,
  krosanVerge,
  kwia,
  lotusCobra,
  manyPartings,
  naturesLore,
  plainSpell,
  scavengingOoze,
  smotheringTithe,
  solRing,
  soulWarden,
  studiousFirstYear,
  treasureElf,
  woodElves,
} from './kwia-cards.mjs';

const context = { commanders: [kwia], identity: ['G', 'W'] };
const kindOf = (card) => manaSource(card, context)?.kind ?? null;

describe('manaSource', () => {
  it('reads the 14 cards the Kwia deck labelled ramp the way a game plays them', () => {
    const kinds = Object.fromEntries(
      [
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
      ].map((card) => [card.name, kindOf(card)]),
    );
    expect(kinds).toEqual({
      'Sol Ring': 'ramp',
      'Arcane Signet': 'ramp',
      'Great Forest Druid': 'ramp',
      'Delighted Halfling': 'ramp',
      'Studious First-Year // Rampant Growth': 'ramp',
      "Nature's Lore": 'ramp',
      'Wood Elves': 'ramp',
      'Hot Dog Cart': 'ramp',
      'Elven Chorus': 'ramp',
      'Bilbo, Fellow Conspirator': 'conditional',
      'Basking Broodscale': 'conditional',
      'Soul Warden': 'commander',
      'Scavenging Ooze': 'commander',
      'Many Partings': 'filtering',
    });
  });

  it('records speed, dorks, land ramp, colors and what a card waits on', () => {
    expect(manaSource(solRing, context)).toMatchObject({ speed: 'early', dork: false, landRamp: false, colors: ['C'] });
    expect(manaSource(greatForestDruid, context)).toMatchObject({ dork: true, colors: ['W', 'G'] });
    expect(manaSource(woodElves, context)).toMatchObject({ speed: 'mid', landRamp: true, colors: ['G'] });
    expect(manaSource(studiousFirstYear, context)).toMatchObject({ landRamp: true, colors: ['G', 'W'] });
    expect(manaSource(elvenChorus, context)).toMatchObject({ speed: 'mid', dork: true });
    expect(manaSource(bilbo, context).condition).toBe('If you would create a Food token');
    expect(manaSource(soulWarden, context)).toMatchObject({ via: 'Kwia Vigorbloom', colors: [] });
  });

  it('tells one-shot mana, conditional costs and triggers, and land filtering apart', () => {
    expect(kindOf(darkRitual)).toBe('one-shot');
    expect(kindOf(treasureElf)).toBe('one-shot');
    expect(kindOf(cultivate)).toBe('ramp');
    expect(kindOf(exploration)).toBe('ramp');
    expect(manaSource(lotusCobra, context)).toMatchObject({
      kind: 'conditional',
      condition: 'Whenever a land you control enters',
    });
    expect(manaSource(ashnodsAltar, context)).toMatchObject({
      kind: 'conditional',
      condition: 'costs Sacrifice a creature',
    });
    expect(kindOf(smotheringTithe)).toBe('conditional');
    expect(kindOf(generousEnt)).toBe('filtering');
  });

  it('leaves lands, ordinary spells and commander-free lifegain alone', () => {
    expect(kindOf(krosanVerge)).toBeNull();
    expect(kindOf(ashBarrens)).toBeNull();
    expect(kindOf(plainSpell)).toBeNull();
    expect(manaSource(soulWarden, { commanders: [], identity: ['W'] })).toBeNull();
  });

  it('buckets mana value into early, mid and late', () => {
    expect([0, 2, 3, 4, 5, 9].map(speedOf)).toEqual(['early', 'early', 'mid', 'mid', 'late', 'late']);
  });
});

describe('entryManaSource', () => {
  it('lets a deck entry override the rules text, or switch a card off', () => {
    expect(entryManaSource({ name: 'Bilbo', mana: 'ramp' }, bilbo, context)).toMatchObject({
      kind: 'ramp',
      overridden: true,
      speed: 'mid',
    });
    expect(entryManaSource({ name: 'Sol Ring', mana: 'none' }, solRing, context)).toBeNull();
    expect(entryManaSource({ name: 'Soul Warden', mana: 'commander' }, soulWarden, context).via).toBe(
      'Kwia Vigorbloom',
    );
    expect(entryManaSource({ name: 'Sol Ring' }, solRing, context).kind).toBe('ramp');
  });
});
