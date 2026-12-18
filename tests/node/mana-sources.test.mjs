import { describe, expect, it } from 'vitest';
import { entryManaSource, manaSource, speedOf } from '../../src/analysis/mana-sources.mjs';
import { card } from '../core/fixtures.mjs';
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

  it("doesn't count the land a removal spell gives an opponent, but counts a search every player makes", () => {
    const instant = (name, oracleText) => card(name, { typeLine: 'Instant', manaValue: 1, oracleText });
    const removal = [
      instant(
        'Path to Exile',
        'Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.',
      ),
      instant(
        'Erode',
        'Destroy target creature or planeswalker. Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.',
      ),
      instant(
        'Settle the Wreckage',
        'Exile all attacking creatures target player controls. For each creature exiled this way, its controller searches their library for a basic land card. Those cards enter tapped. Then that player shuffles.',
      ),
    ];
    for (const value of removal) expect(manaSource(value, context), value.name).toBeNull();
    const voyage = card('Collective Voyage', {
      typeLine: 'Sorcery',
      manaValue: 1,
      oracleText:
        'Join forces — Starting with you, each player may pay any amount of mana. Each player searches their library for up to X basic land cards, where X is the total amount of mana paid this way, puts them onto the battlefield tapped, then shuffles.',
    });
    expect(manaSource(voyage, context)?.kind).toBe('ramp');
  });

  it('counts as commander ramp only what feeds the trigger on its mana ability', () => {
    const equipment = (name, oracleText) => card(name, { typeLine: 'Artifact — Equipment', manaValue: 1, oracleText });
    // Kwia cares about tokens and artifacts in its text, but only lifegain makes its Lotus.
    const boots = equipment('Swiftfoot Boots', 'Equipped creature has hexproof and haste.\nEquip {1}');
    const clamp = equipment(
      'Skullclamp',
      'Equipped creature gets +1/-1.\nWhenever equipped creature dies, draw two cards.\nEquip {1}',
    );
    const nest = card('Squirrel Nest', {
      typeLine: 'Enchantment — Aura',
      manaValue: 2,
      oracleText: 'Enchant land\nEnchanted land has "{T}: Create a 1/1 green Squirrel creature token."',
    });
    for (const value of [boots, clamp, nest]) expect(manaSource(value, context), value.name).toBeNull();
    expect(manaSource(soulWarden, context)).toMatchObject({ kind: 'commander', via: 'Kwia Vigorbloom' });
  });
});
