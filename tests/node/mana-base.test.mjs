import { describe, expect, it } from 'vitest';
import { measuredStats, profileLines } from '../../src/analysis/deck-profile.mjs';
import { sourcesNeeded, tappedKind } from '../../src/analysis/mana-base.mjs';
import { card, entry, forest, indexOf } from '../core/fixtures.mjs';
import { KWIA_RAMP_LABELLED, kwia } from './kwia-cards.mjs';

const plains = card('Plains', { typeLine: 'Basic Land — Plains', colorIdentity: ['W'], producedMana: ['W'] });
const tapland = card('Scoured Barrens', {
  typeLine: 'Land',
  producedMana: ['W', 'B'],
  oracleText: 'This land enters tapped.\nWhen this land enters, you gain 1 life.\n{T}: Add {W} or {B}.',
});
const checkland = card('Sunpetal Grove', {
  typeLine: 'Land',
  producedMana: ['G', 'W'],
  oracleText: 'This land enters tapped unless you control a Forest or a Plains.\n{T}: Add {G} or {W}.',
});
const fetch = card('Wooded Fetch', {
  typeLine: 'Land',
  oracleText:
    '{T}, Pay 1 life, Sacrifice this land: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.',
});
const filler = card('Filler Bear', { typeLine: 'Creature — Bear', manaCost: '{1}{G}', manaValue: 2 });
const index = indexOf(kwia, forest, plains, checkland, fetch, filler, ...KWIA_RAMP_LABELLED);

const deck = (fields = {}) => ({
  schema_version: 1,
  name: 'Kwia',
  format: 'commander',
  status: 'draft',
  allow_proxies: false,
  primer: 'Lotuses.',
  commanders: [entry(kwia.name)],
  mainboard: [
    entry(forest.name, 15),
    entry(plains.name, 15),
    entry(checkland.name, 3),
    entry(fetch.name, 2),
    ...KWIA_RAMP_LABELLED.map((value) => entry(value.name, 1, { role: 'ramp' })),
    entry(filler.name, 50),
  ],
  ...fields,
});

describe('sourcesNeeded', () => {
  it("reads Karsten's 99-card column, with one more for gold cards", () => {
    expect(sourcesNeeded(0, 1, false)).toBe(19);
    expect(sourcesNeeded(0, 2, false)).toBe(30);
    expect(sourcesNeeded(4, 2, true)).toBe(23);
    expect(sourcesNeeded(9, 1, false)).toBe(14);
    expect(sourcesNeeded(0, 6, false)).toBe(39);
  });
});

describe('tappedKind', () => {
  it('tells lands that always enter tapped from ones with a way out', () => {
    expect(tappedKind(tapland)).toBe('always');
    expect(tappedKind(checkland)).toBe('conditional');
    expect(
      tappedKind(
        card('Emeria', { oracleText: "As this land enters, you may pay 3 life. If you don't, it enters tapped." }),
      ),
    ).toBe('conditional');
    expect(tappedKind(forest)).toBe('untapped');
  });
});

describe('manaBase', () => {
  it("counts tapped lands and judges each color against its hardest cost, with Karsten's partial credit", () => {
    const { manaBase } = measuredStats(deck(), index).profile;
    expect(manaBase.tapped).toEqual({ always: 0, conditional: 3, untapped: 32 });
    const white = manaBase.needs.find(({ color }) => color === 'W');
    // Kwia's {3}{G}{W}{W} is 4CC for white: 22, plus one for gold.
    expect(white).toMatchObject({ needed: 23, gold: true });
    expect(white.card.name).toBe('Kwia Vigorbloom');
    // 15 Plains, 3 check lands, 2 fetches, then partial credit: Arcane Signet, Hot Dog Cart and Rampant
    // Growth 0.75 each; Great Forest Druid, Delighted Halfling and Elven Chorus 0.5 each.
    expect(white.have).toBeCloseTo(20 + 2.25 + 1.5);
    const lines = profileLines(measuredStats(deck(), index)).join('\n');
    expect(lines).toContain('Tapped lands: 0 always, 3 conditionally, 32 untapped');
    expect(lines).toMatch(
      /Karsten's sources to cast on curve \(99 cards\): W 23 for Kwia Vigorbloom \{3\}\{G\}\{W\}\{W\} \(gold, \+1\): have 23\.8, met; G 19 for /,
    );
  });

  it('is left out for decks other than 100 cards', () => {
    expect(measuredStats(deck({ format: 'casual-60', commanders: [] }), index).profile.manaBase).toBeNull();
  });
});
