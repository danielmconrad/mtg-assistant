import { describe, expect, it } from 'vitest';
import { canPay, castability } from '../../src/analysis/castability.mjs';

const land = (colors = ['G'], tapped = false) => ({ type: 'land', cost: 0, colors: new Set(colors), tapped });
const spell = (cost = 3) => ({ type: 'spell', cost });
const copies = (count, make) => Array.from({ length: count }, make);
const units = (...colors) => colors.map((value) => new Set(value));
const chanceBy = (result, turn) => result.byTurn[turn - 1].chance;
const threeDrop = { total: 3, pips: { G: 1 } };

describe('canPay', () => {
  it('needs enough mana and enough sources for each group of colors', () => {
    expect(canPay(units(['G'], ['W'], ['W']), { total: 3, pips: { W: 2, G: 1 } })).toBe(true);
    expect(canPay(units(['G'], ['G'], ['W']), { total: 3, pips: { W: 2, G: 1 } })).toBe(false);
    expect(canPay(units(['G', 'W'], ['G', 'W']), { total: 3, pips: { W: 2 } })).toBe(false);
    expect(canPay(units(['G', 'W'], ['G', 'W'], ['C']), { total: 3, pips: { W: 1, G: 1 } })).toBe(true);
    expect(canPay(units(['*'], ['*']), { total: 2, pips: { U: 1, B: 1 } })).toBe(true);
  });
});

describe('castability', () => {
  it('casts a 3-drop on turn 3 from a deck of untapped lands, never sooner', () => {
    const result = castability(
      copies(99, () => land()),
      threeDrop,
      { games: 200 },
    );
    expect(chanceBy(result, 2)).toBe(0);
    expect(chanceBy(result, 3)).toBe(1);
    expect(result.median).toBe(3);
  });

  it('loses a turn when every land enters tapped', () => {
    const result = castability(
      copies(99, () => land(['G'], true)),
      threeDrop,
      { games: 200 },
    );
    expect(chanceBy(result, 3)).toBe(0);
    expect(chanceBy(result, 4)).toBe(1);
  });

  it('never casts without lands or without the right color', () => {
    expect(
      castability(
        copies(99, () => spell()),
        threeDrop,
        { games: 50 },
      ),
    ).toMatchObject({ median: null });
    const wrongColor = castability(
      copies(99, () => land(['W'])),
      threeDrop,
      { games: 50 },
    );
    expect(chanceBy(wrongColor, 10)).toBe(0);
  });

  it('gets there a turn early with a Sol Ring, and repeats from its seed', () => {
    const solRing = { type: 'ramp', cost: 1, colors: new Set(['C']), produces: 2, delayed: false };
    const deck = [...copies(40, () => land()), ...copies(10, () => ({ ...solRing })), ...copies(49, () => spell())];
    const withRings = castability(deck, threeDrop, { games: 500 });
    expect(chanceBy(withRings, 2)).toBeGreaterThan(0.3);
    expect(castability(deck, threeDrop, { games: 500 })).toEqual(withRings);
    const dork = { ...solRing, cost: 1, produces: 1, colors: new Set(['G']), delayed: true };
    const dorks = [...copies(40, () => land()), ...copies(10, () => ({ ...dork })), ...copies(49, () => spell())];
    expect(chanceBy(castability(dorks, threeDrop, { games: 500 }), 2)).toBeGreaterThan(0.3);
  });

  it('plays 1v1 on the play without the first draw or the free mulligan', () => {
    const deck = [...copies(38, () => land()), ...copies(61, () => spell())];
    const multiplayer = castability(deck, threeDrop, { games: 1000 });
    const duel = castability(deck, threeDrop, { games: 1000, multiplayer: false });
    expect(chanceBy(duel, 3)).toBeLessThan(chanceBy(multiplayer, 3));
  });
});
