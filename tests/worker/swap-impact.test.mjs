// swap_impact on the shared fixture (tool-fixtures.mjs): the bears deck, led by Ayula, which cares about
// Bears, with one saved upgrade (Bearded Bear for Llanowar Elves).
import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { saveEdhrecPage } from '../../src/storage/edhrec.mjs';
import { callTool, loadFixtureCards, seedPeople } from './tool-fixtures.mjs';

let owner;

beforeAll(loadFixtureCards);

beforeEach(async () => {
  ({ owner } = await seedPeople());
  await env.DB.prepare('DELETE FROM edhrec_pages').run();
});

describe('swap_impact', () => {
  it('judges the saved upgrades, then proposed swaps, against the plan and the role targets', async () => {
    const { text } = await callTool(owner, 'swap_impact', {
      slug: 'bears',
      include_upgrades: true,
      swaps: [{ out: 'sol ring', in: 'lightning bolt' }],
    });
    const lines = text.split('\n');
    expect(lines[0]).toBe('No EDHREC page cached for the commanders; refresh_edhrec fetches one.');
    expect(lines).toContain('Swap 1: -Llanowar Elves, +Bearded Bear');
    expect(lines).toContain('  Plan: loses none; gains commander tribe Bear');
    expect(lines).toContain('  Flags: loses role ramp (ramp 1 after, target 6–12, under); costs 1 more mana');
    expect(lines).toContain('Swap 2: -Sol Ring, +Lightning Bolt');
    expect(lines).toContain("  Roles: ramp → removal (in card's roles from rules text)");
    expect(lines).toContain('  Lowest legal bracket: 3 → 1');
    expect(text).toMatch(
      /Role targets \(Command Zone 2025 template, ramp scaled for a 2-mana commander; [^)]*\): ramp 2 → 0 \(6–12, under\)/,
    );
  });

  it('shows EDHREC’s numbers from the commander’s cached page', async () => {
    await saveEdhrecPage(env.DB, 'Ayula, Queen Among Bears', {
      slug: 'ayula-queen-among-bears',
      fetchedAt: new Date().toISOString(),
      decks: 7000,
      cards: [{ name: 'Bearded Bear', decks: 3500, potential: 7000, synergy: 0.6, lift: 1.8 }],
    });
    const { text } = await callTool(owner, 'swap_impact', { slug: 'bears', include_upgrades: true });
    expect(text).not.toContain('No EDHREC page cached');
    expect(text).toContain('  EDHREC in: in 50% of Ayula, Queen Among Bears decks, lift 1.80');
    expect(text).toContain("  EDHREC out: not on Ayula, Queen Among Bears's page");
  });
});

describe('deck_candidates with an EDHREC page', () => {
  it('shows each left-out card’s fit with the commander and sorts by it', async () => {
    await callTool(owner, 'add_cards', { binder: 'ManaBox_Collection', cards: '1 Bearded Bear' });
    expect((await callTool(owner, 'deck_candidates', { slug: 'bears', sort: 'fit' })).text).toBe(
      'No EDHREC page is cached for the commanders; refresh_edhrec fetches one before sort: fit',
    );
    await saveEdhrecPage(env.DB, 'Ayula, Queen Among Bears', {
      slug: 'ayula-queen-among-bears',
      fetchedAt: new Date().toISOString(),
      decks: 7000,
      cards: [{ name: 'Bearded Bear', decks: 3500, potential: 7000, synergy: 0.6, lift: 1.8 }],
    });
    const { text } = await callTool(owner, 'deck_candidates', { slug: 'bears', sort: 'fit' });
    expect(text).toMatch(/^1x Bearded Bear .*; in 50% of Ayula, Queen Among Bears decks, lift 1\.80\)$/m);
  });

  it('refuses unknown cards, cuts the deck lacks, and an empty request', async () => {
    expect((await callTool(owner, 'swap_impact', { slug: 'bears' })).text).toBe('Give swaps, or include_upgrades');
    expect(
      (await callTool(owner, 'swap_impact', { slug: 'bears', swaps: [{ out: 'Sol Ring', in: 'Not A Card' }] })).text,
    ).toMatch(/Not A Card/);
    expect(
      (await callTool(owner, 'swap_impact', { slug: 'bears', swaps: [{ out: 'Reanimate', in: 'Sol Ring' }] })).text,
    ).toBe('Reanimate: the deck has 0, fewer than the 1 to swap out');
  });
});
