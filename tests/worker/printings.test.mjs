// Tools name the printing of each copy they report or change: get_cards and search_cards list copies by
// binder, printing and finish, and add_cards, remove_cards and move_cards take a printing without a name.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearCardTables, ingest } from './ingest-helper.mjs';
import { CARDS, CARD_KINGDOM, RULINGS, callTool, seedPeople } from './tool-fixtures.mjs';

// Sol Ring also printed as SLD 9 (which nobody owns) and SLD 10, after its default C21 263.
const SOL_RING = CARDS[0];
const OTHER_PRINTINGS = [
  { ...SOL_RING, id: 'sol-sld-9', set: 'sld', collector_number: '9', rarity: 'rare' },
  { ...SOL_RING, id: 'sol-sld-10', set: 'sld', collector_number: '10', rarity: 'rare' },
];

let owner;
let other;

beforeAll(async () => {
  await clearCardTables();
  await ingest(CARDS, OTHER_PRINTINGS, RULINGS, CARD_KINGDOM);
});

beforeEach(async () => {
  ({ owner, other } = await seedPeople());
});

const lineOf = (text, start) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith(start));

describe('get_cards', () => {
  it('lists each binder’s copies by printing and finish', async () => {
    await callTool(owner, 'add_cards', { binder: 'Valuables', cards: '1 (SLD) 10 *F*', create: true });
    const { text } = await callTool(owner, 'get_cards', { names: ['Sol Ring', 'Reanimate', 'Bearded Bear'] });
    const lines = text.split('\n').filter((line) => line.startsWith('  Printings owned:'));
    expect(lines).toEqual([
      '  Printings owned: ManaBox_Collection: 2x (C21) 263 non-foil; Valuables: 1x (SLD) 10 foil',
      '  Printings owned: protected/precons/Spooky (protected): 1x (TST) 1 non-foil',
      '  Printings owned: none owned',
    ]);
  });

  it('shows another person none of the first person’s copies', async () => {
    const { text } = await callTool(other, 'get_cards', { names: ['Sol Ring'] });
    expect(lineOf(text, 'Printings owned:')).toBe('Printings owned: none owned');
  });
});

describe('search_cards', () => {
  it('shows the printing the person owns in a set, and their copies', async () => {
    await callTool(owner, 'add_cards', { binder: 'Valuables', cards: '1 (SLD) 10', create: true });
    const { text } = await callTool(owner, 'search_cards', { set: ['sld'] });
    expect(lineOf(text, '3x Sol Ring')).toMatch(/\{sld 10, rare\}$/);
    expect(lineOf(text, 'Owned:')).toBe(
      'Owned: ManaBox_Collection: 2x (C21) 263 non-foil; Valuables: 1x (SLD) 10 non-foil',
    );
    expect(text).toMatch(/\n1 cards$/);
  });

  it('filters by collector number within the sets', async () => {
    expect(
      lineOf((await callTool(owner, 'search_cards', { set: ['sld'], collector_number: '9' })).text, '2x Sol Ring'),
    ).toMatch(/\{sld 9, rare\}$/);
    expect((await callTool(owner, 'search_cards', { set: ['sld'], collector_number: '99' })).text).toBe('0 cards');
    expect(
      (await callTool(owner, 'search_cards', { scope: 'all', set: ['sld'], collector_number: '10', count: true })).text,
    ).toMatch(/^1 cards/);
    expect((await callTool(owner, 'search_cards', { collector_number: '9' })).text).toBe('collector_number needs set');
  });

  it('lists copies with printings: true, and not otherwise', async () => {
    expect((await callTool(owner, 'search_cards', { name: 'Sol Ring' })).text).not.toMatch(/Owned:/);
    expect(lineOf((await callTool(owner, 'search_cards', { name: 'Sol Ring', printings: true })).text, 'Owned:')).toBe(
      'Owned: ManaBox_Collection: 2x (C21) 263 non-foil',
    );
  });

  it('shows another person none of the first person’s copies', async () => {
    await callTool(other, 'add_cards', { binder: 'Mine', cards: '1 Sol Ring', create: true });
    const { text } = await callTool(other, 'search_cards', { name: 'Sol Ring', printings: true });
    expect(lineOf(text, 'Owned:')).toBe('Owned: Mine: 1x (C21) 263 non-foil');
  });
});

describe('writes by printing', () => {
  it('adds, moves and removes a printing given without a name, naming it in the reply', async () => {
    expect(
      (await callTool(owner, 'add_cards', { binder: 'Valuables', cards: '1 (SLD) 9 *F*', create: true })).text,
    ).toBe('Added 1 copy to Valuables (new): +1 Sol Ring (SLD) 9 foil.\nbears names Sol Ring');
    expect(
      (await callTool(owner, 'move_cards', { from: 'ManaBox_Collection', to: 'Valuables', cards: '1 (c21) 263' })).text,
    ).toBe('Moved 1 copy from ManaBox_Collection to Valuables: 1 Sol Ring (C21) 263 non-foil.');
    expect((await callTool(owner, 'remove_cards', { binder: 'Valuables', cards: '1 (SLD) 9 *F*' })).text).toBe(
      'Removed 1 copy from Valuables: -1 Sol Ring (SLD) 9 foil.\nbears names Sol Ring',
    );
  });

  it('says which printings a binder holds when it lacks the one named', async () => {
    const result = await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 (C21) 263 *F*' });
    expect(result).toEqual({
      isError: true,
      text: 'cards: line 1: ManaBox_Collection has 0 of the 1 Sol Ring (C21) 263 foil to remove; it holds 2x (C21) 263 non-foil',
    });
  });

  it('refuses a printing no card has', async () => {
    expect((await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 (ZZZ) 1' })).text).toBe(
      'cards: line 1: no card has the printing ZZZ 1',
    );
  });

  it('still asks for the printing when a name alone is ambiguous', async () => {
    await callTool(owner, 'add_cards', { binder: 'ManaBox_Collection', cards: '1 (SLD) 10' });
    expect((await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 Sol Ring' })).text).toBe(
      'cards: line 1: Sol Ring is held in several printings: (C21) 263 non-foil; (SLD) 10 non-foil. Name one as (SET) NUMBER, with *F* for foil',
    );
  });

  it('logs the printing of each change', async () => {
    await callTool(owner, 'add_cards', { binder: 'Valuables', cards: '1 (SLD) 9 *F*\n1 Sol Ring', create: true });
    const { text } = await callTool(owner, 'collection_changes', { since: '2026-01-01' });
    expect(text).toContain('  Valuables: +1 Sol Ring (C21) 263 non-foil, +1 Sol Ring (SLD) 9 foil');
    expect(text).toContain('  bears: Sol Ring');
  });
});
