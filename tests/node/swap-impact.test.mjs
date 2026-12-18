// swap_impact's analysis (src/analysis/swap-impact.mjs) on small fixture decks.
import { describe, expect, it } from 'vitest';
import { engineTest, swapImpact, swapImpactLines, upgradeChanges } from '../../src/analysis/swap-impact.mjs';
import { card, entry, forest, indexOf } from '../core/fixtures.mjs';

const leader = card('Sac Leader', {
  typeLine: 'Legendary Creature — Elf Shaman',
  manaCost: '{1}{B}{G}',
  manaValue: 3,
  colorIdentity: ['B', 'G'],
  oracleText: 'Whenever you sacrifice a creature, draw a card. Whenever another Elf you control enters, scry 1.',
});
const elfOutlet = card('Elf Outlet', {
  typeLine: 'Creature — Elf',
  manaCost: '{1}{G}',
  manaValue: 2,
  oracleText: 'Sacrifice another creature: Create a Treasure token.',
});
const plainBear = card('Plain Bear', { typeLine: 'Creature — Bear', manaCost: '{1}{G}', manaValue: 2 });
const drawOne = card('Draw One', { manaCost: '{U}', manaValue: 1, oracleText: 'Draw a card.' });
const drawTwo = card('Draw Two', { manaCost: '{U}', manaValue: 1, oracleText: 'Draw two cards.' });
const shock = card('Shock', {
  typeLine: 'Instant',
  manaCost: '{R}',
  manaValue: 1,
  oracleText: 'Shock deals 2 damage to any target.',
});
const bigSpell = card('Big Spell', { manaCost: '{4}{G}{G}', manaValue: 6, gameChanger: true });

const index = indexOf(forest, leader, elfOutlet, plainBear, drawOne, drawTwo, shock, bigSpell);
const deckOf = (fields = {}) => ({
  schema_version: 1,
  name: 'Fixture',
  format: 'commander',
  status: 'draft',
  allow_proxies: false,
  primer: 'Test',
  commanders: [entry(leader.name)],
  mainboard: [
    entry(forest.name, 96),
    entry(elfOutlet.name, 1, { role: 'synergy' }),
    entry(drawOne.name, 1, { role: 'draw' }),
    entry(drawTwo.name, 1, { role: 'draw' }),
  ],
  role_targets: { draw: { min: 2 } },
  ...fields,
});

describe('engineTest', () => {
  it('matches theme names, types, keywords and phrases', () => {
    expect(engineTest('treasure')(elfOutlet)).toBe(true);
    expect(engineTest('sacrifice')(elfOutlet)).toBe(true);
    expect(engineTest('creature type: Elf')(elfOutlet)).toBe(true);
    expect(engineTest('creature type: Elf')(plainBear)).toBe(false);
    expect(engineTest('creature type: Elf')(card('Shapeshifter', { keywords: ['Changeling'] }))).toBe(true);
    expect(engineTest('keyword: flying')(card('Bird', { keywords: ['Flying'] }))).toBe(true);
    expect(engineTest('type: Instant')(shock)).toBe(true);
    expect(engineTest('damage to any')(shock)).toBe(true);
    expect(engineTest('(unbalanced[')(shock)).toBe(false);
  });
});

describe('swapImpact', () => {
  it('flags the roles, engine tags, themes and tribes an innocuous-looking cut was covering', () => {
    const deck = deckOf({ engine: ['treasure'], key_cards: [{ name: 'elf outlet', why: 'The sacrifice outlet' }] });
    const report = swapImpact(deck, index, [{ out: elfOutlet.name, in: plainBear.name, quantity: 1 }]);
    const [result] = report.results;
    expect(result.lostPlan.map(({ kind, name }) => `${kind} ${name}`)).toEqual([
      'engine tag treasure',
      'commander theme sacrifice',
      'commander tribe Elf',
    ]);
    expect(result.flags).toEqual([
      'loses role synergy',
      'loses engine tag treasure (0 cards still feed it)',
      'loses commander theme sacrifice (0 cards still feed it)',
      'loses commander tribe Elf (0 cards still feed it)',
      'cuts key card Elf Outlet: The sacrifice outlet',
    ]);
  });

  it('takes the in card’s roles from its rules text unless given, so a lost role shows', () => {
    const report = swapImpact(deckOf(), index, [{ out: drawOne.name, in: shock.name, quantity: 1 }]);
    expect(report.results[0].inRoleInfo).toEqual({ roles: ['removal'], source: 'rules text' });
    expect(report.results[0].flags).toEqual(['loses role draw (draw 1 after, target 2+, under)']);
    const given = swapImpact(deckOf(), index, [{ out: drawOne.name, in: shock.name, quantity: 1, role: 'draw' }]);
    expect(given.results[0].flags).toEqual([]);
  });

  it('measures the whole set: swaps that each lose a little add up', () => {
    const report = swapImpact(deckOf(), index, [
      { out: drawOne.name, in: shock.name, quantity: 1 },
      { out: drawTwo.name, in: bigSpell.name, quantity: 1 },
    ]);
    expect(report.results[1].flags).toEqual([
      'loses role draw (draw 0 after, target 2+, under)',
      'costs 5 more mana',
      'Big Spell is a Game Changer',
    ]);
    const lines = swapImpactLines(report);
    expect(lines[0]).toBe('No EDHREC page cached for the commanders; refresh_edhrec fetches one.');
    expect(lines).toContain('Together (2 swaps), before → after:');
    // The draw target counts card advantage by rules text: Draw Two is burst draw, Draw One a cantrip.
    expect(lines).toContain(
      '  Role targets (role_targets; ramp and draw count ramp and card advantage by rules text): draw 1 → 0 (2+, under)',
    );
    expect(lines).toContain('  Nonland average mana value: 1.33 → 3.00');
    expect(lines).toContain('  Curve changes: 1: 2 → 1, 6: 0 → 1');
    expect(lines).toContain('  Lowest legal bracket: 1 → 3 (1 Game Changers: Big Spell)');
  });

  it('shows EDHREC’s numbers for both cards from a cached commander page', () => {
    const page = { cards: [{ name: 'Elf Outlet', decks: 300, potential: 1000, synergy: 0.25 }] };
    const report = swapImpact(deckOf(), index, [{ out: elfOutlet.name, in: plainBear.name, quantity: 1 }], {
      pages: [{ commander: leader.name, page }],
    });
    const lines = swapImpactLines(report);
    expect(lines).toContain('  EDHREC out: in 30% of Sac Leader decks, synergy 25%');
    expect(lines).toContain("  EDHREC in: not on Sac Leader's page");
    expect(lines[0]).toBe('Swap 1: -Elf Outlet, +Plain Bear');
  });

  it('refuses a cut the deck can’t cover', () => {
    expect(() => swapImpact(deckOf(), index, [{ out: shock.name, in: drawOne.name, quantity: 1 }])).toThrow(
      'Shock: the deck has 0, fewer than the 1 to swap out',
    );
  });
});

describe('upgradeChanges', () => {
  it('measures each saved upgrade after the ones before it, an add without a role taking its cut’s', () => {
    const upgrade = (add, cut, role) => ({
      add: { name: add.name, quantity: 1, ...(role ? { role } : {}) },
      cut: { name: cut.name, quantity: 1 },
      reason: 'Test',
    });
    const deck = deckOf({
      engine: ['treasure', 'sacrifice'],
      upgrades: [
        upgrade(plainBear, elfOutlet),
        upgrade(shock, drawOne, 'removal'),
        upgrade(bigSpell, plainBear),
        upgrade(drawOne, forest, 'draw'),
      ],
    });
    expect(upgradeChanges(deck, index)).toEqual([
      { plan_treasure: -1, plan_sacrifice: -1, plan_elf: -1 },
      { draw: -1, removal: 1, blue_pips: -1, red_pips: 1 },
      { mana_value: 4, green_pips: 1, game_changers: 1 },
      { draw: 1, lands: -1, mana_value: 1, blue_pips: 1, green_sources: -1 },
    ]);
  });

  it('prefixes every plan stat, even one named like a role, and shows changes in swap_impact', () => {
    const deck = deckOf({ engine: ['draw'] });
    const report = swapImpact(deck, index, [{ out: drawOne.name, in: shock.name, quantity: 1, role: 'removal' }]);
    expect(report.results[0].changes).toEqual({ draw: -1, removal: 1, blue_pips: -1, red_pips: 1, plan_draw: -1 });
    expect(swapImpactLines(report).join('\n')).toContain(
      'Changes: draw -1, removal +1, blue_pips -1, red_pips +1, plan_draw -1',
    );
  });
});
