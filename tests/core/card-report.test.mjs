import { test } from 'vitest';
import assert from 'node:assert/strict';
import { cardReports } from '../../src/core/card-report.mjs';
import { card, entry, indexOf } from './fixtures.mjs';

test('deck uses skip deck cards the index lacks without looking them up', () => {
  const elves = card('Llanowar Elves');
  const index = indexOf(elves, card('Sol Ring'));
  let lookups = 0;
  const counted = { ...index, lookup: (value) => ((lookups += 1), index.lookup(value)) };
  const deck = {
    commanders: [entry('Missing Leader')],
    mainboard: [entry('Llanowar Elves'), ...Array.from({ length: 50 }, (_, n) => entry(`Unowned Card ${n}`))],
    upgrades: [{ add: entry('Unowned Add'), cut: entry('Llanowar Elves') }],
    considered: [{ name: 'Unowned Idea', reason: 'too slow' }],
  };
  const [report, other] = cardReports(['Llanowar Elves', 'Sol Ring'], {
    index: counted,
    collections: { available: [], protected: [] },
    decks: [{ slug: 'elves', deck }],
  });
  assert.equal(lookups, 2);
  assert.deepEqual(
    report.uses.map(({ deck: slug, as }) => `${slug} ${as}`),
    ['elves mainboard', 'elves upgrade cut'],
  );
  assert.deepEqual(other.uses, []);
});
