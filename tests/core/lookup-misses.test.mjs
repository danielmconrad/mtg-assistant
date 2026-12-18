import { test } from 'vitest';
import assert from 'node:assert/strict';
import { edhrecFit } from '../../src/core/edhrec.mjs';
import { deckCandidates } from '../../src/core/search.mjs';
import { card, entry, indexOf, leader, row, spell } from './fixtures.mjs';

// lookup builds suggestions for a name the index lacks, by edit distance against every name it holds.
// Loops that expect misses use cardFor instead, so a lookup here is only for a name that must resolve.
const counting = (index) => {
  const looked = [];
  return { looked, index: { ...index, lookup: (value) => (looked.push(value.name), index.lookup(value)) } };
};

test('edhrecFit skips listed names the index lacks without looking them up', () => {
  const elf = card('First Elf', { typeLine: 'Creature — Elf', colorIdentity: ['G'] });
  const { looked, index } = counting(indexOf(elf));
  const listing = (name) => ({ name, decks: 10, potential: 20, synergy: 0.5, lift: null });
  const page = { fetchedAt: 'now', decks: 20, cards: [listing('First Elf'), listing('Not Cached')] };
  const fit = edhrecFit(page, index, { counts: new Map([[elf.oracleId, 1]]) });
  assert.deepEqual([fit.listed, fit.owned], [1, 1]);
  assert.deepEqual(looked, []);
});

test('deckCandidates reads considered reasons without looking up names the index lacks', () => {
  const elf = card('Llanowar Elves', { typeLine: 'Creature — Elf Druid', colorIdentity: ['G'], manaValue: 1 });
  const { looked, index } = counting(indexOf(leader, spell, elf));
  const deck = {
    format: 'commander',
    commanders: [entry(leader.name)],
    mainboard: [entry(spell.name)],
    considered: [
      { name: 'Llanowar Elves', reason: 'Too slow here' },
      { name: 'Not Cached', reason: 'x' },
    ],
  };
  const collections = { available: [row(elf, 1), row(spell, 1)], protected: [] };
  const { results } = deckCandidates(deck, collections, index);
  assert.deepEqual(
    results.map((result) => [result.card.name, result.considered]),
    [['Llanowar Elves', 'Too slow here']],
  );
  assert.ok(!looked.includes('Not Cached'), `looked up ${looked.join(', ')}`);
});
