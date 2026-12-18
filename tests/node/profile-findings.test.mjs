import { describe, expect, it } from 'vitest';
import { measuredStats } from '../../src/analysis/deck-profile.mjs';
import { profileFindings } from '../../src/analysis/profile-findings.mjs';
import { swapImpact } from '../../src/analysis/swap-impact.mjs';
import { card, entry, forest, indexOf } from '../core/fixtures.mjs';
import { arcaneSignet, kwia, solRing, soulWarden } from './kwia-cards.mjs';

const plains = card('Plains', { typeLine: 'Basic Land — Plains', colorIdentity: ['W'], producedMana: ['W'] });
const naturalize = card('Naturalize', {
  typeLine: 'Instant',
  manaCost: '{1}{G}',
  manaValue: 2,
  oracleText: 'Destroy target artifact or enchantment.',
});

const deckOf = (mainboard) => ({
  schema_version: 1,
  name: 'Kwia',
  format: 'commander',
  status: 'draft',
  allow_proxies: false,
  primer: 'Test',
  commanders: [entry(kwia.name)],
  mainboard,
});
const index = indexOf(kwia, forest, plains, solRing, arcaneSignet, soulWarden, naturalize);
const messages = (deck) => profileFindings(measuredStats(deck, index), deck).map(({ message }) => message);

describe('profileFindings', () => {
  it('notes mislabelled ramp, late casting, short colors and missing answers', () => {
    const deck = deckOf([
      entry(forest.name, 95),
      entry(soulWarden.name, 1, { role: 'ramp' }),
      entry(solRing.name, 1, { role: 'synergy' }),
      entry(naturalize.name, 1),
      entry(arcaneSignet.name, 1, { role: 'ramp' }),
    ]);
    const notes = messages(deck);
    expect(notes).toContain(
      'ramp: labelled ramp but not ramp by rules text: Soul Warden; relabel them, or set_mana where the reading is wrong',
    );
    expect(notes).toContain("ramp: makes mana but isn't labelled ramp: Sol Ring");
    expect(
      notes.some((message) =>
        /^casting: lands and ramp alone cast Kwia Vigorbloom by turn 7 in \d+% of games/.test(message),
      ),
    ).toBe(true);
    expect(
      notes.some((message) => /^colors: [\d.]+ W sources against Karsten's \d+ for Kwia Vigorbloom/.test(message)),
    ).toBe(true);
    expect(notes).toContain('interaction: 1 answers to artifacts by rules text; EDHREC suggests at least two or three');
    expect(notes).toContain(
      'interaction: 1 answers to enchantments by rules text; EDHREC suggests at least two or three',
    );
  });

  it('says nothing for a sound mana base with answers', () => {
    const deck = deckOf([
      entry(forest.name, 19),
      entry(plains.name, 23),
      entry(solRing.name, 1, { role: 'ramp' }),
      entry(arcaneSignet.name, 1, { role: 'ramp' }),
      entry(naturalize.name, 3),
      entry(soulWarden.name, 52),
    ]);
    expect(messages(deck).filter((message) => !message.startsWith('casting'))).toEqual([]);
  });
});

describe('swap_impact ramp by rules text', () => {
  it('flags a swap that keeps the ramp label but loses real ramp', () => {
    const deck = deckOf([entry(forest.name, 97), entry(solRing.name, 1, { role: 'ramp' }), entry(naturalize.name, 1)]);
    const report = swapImpact(deck, index, [{ out: solRing.name, in: soulWarden.name, quantity: 1, role: 'ramp' }]);
    expect(report.results[0].flags[0]).toMatch(/^loses ramp by rules text \(0 after, target 11–14, under\)/);
    expect(report.results[0].changes).toMatchObject({ ramp_true: -1, ramp_early: -1 });
  });
});
