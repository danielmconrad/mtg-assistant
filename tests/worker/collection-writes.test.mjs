// add_cards, remove_cards and collection_changes on the shared fixture (tool-fixtures.mjs), and the
// revision guard that keeps two changes from applying to the same starting point.
import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyCollectionChanges, entriesFor, planAdd } from '../../src/storage/collection-writes.mjs';
import { listCollections } from '../../src/storage/collections.mjs';
import { ID, OTHER, OWNER, callTool, loadFixtureCards, markBuilt, seedPeople } from './tool-fixtures.mjs';

let owner;
let other;

beforeAll(loadFixtureCards);

beforeEach(async () => {
  ({ owner, other } = await seedPeople());
});

const userId = async (email) => (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()).id;
async function rows(name, email = OWNER) {
  const id = await userId(email);
  const collection = (await listCollections(env.DB, id)).find((candidate) => candidate.name === name);
  if (!collection) return undefined;
  return (await entriesFor(env.DB, id, collection.id)).map((entry) => [
    entry.name,
    entry.quantity,
    entry.finish,
    entry.set_code,
  ]);
}

describe('add_cards', () => {
  it('adds to matching rows, or new rows, and names the decks that play them', async () => {
    const result = await callTool(owner, 'add_cards', {
      binder: 'ManaBox_Collection',
      cards: '2 Llanowar Elves (M19) 314\n1 lightning bolt\n1 Sol Ring (C21) 263 *F*',
      note: 'Bought at the LGS',
    });
    expect(result).toEqual({
      isError: false,
      text: 'Added 4 copies to ManaBox_Collection: +2 Llanowar Elves (M19) 314 non-foil, +1 Lightning Bolt (LEA) 161 non-foil, +1 Sol Ring (C21) 263 foil.\nbears names Sol Ring, Llanowar Elves',
    });
    expect(await rows('ManaBox_Collection')).toEqual([
      ['Sol Ring', 2, 'normal', 'C21'],
      ['Llanowar Elves', 5, 'normal', 'M19'],
      ['Ayula, Queen Among Bears', 1, 'foil', 'MH1'],
      ['Lightning Bolt', 1, 'normal', null],
      ['Sol Ring', 1, 'foil', 'c21'],
    ]);
    expect((await callTool(owner, 'search_cards', { name: 'Elves' })).text).toContain('5x Llanowar Elves');
  });

  it('starts a new binder only when asked, protected when asked', async () => {
    expect((await callTool(owner, 'add_cards', { binder: 'binders/New', cards: '1 Forest' })).text).toMatch(
      /^No binder named binders\/New \(yours: ManaBox_Collection, protected\/precons\/Spooky\); pass create: true/,
    );
    expect((await callTool(owner, 'add_cards', { binder: 'binders/New', cards: '3 Forest', create: true })).text).toBe(
      'Added 3 copies to binders/New (new): +3 Forest (M19) 280 non-foil.\nbears names Forest',
    );
    expect(
      (
        await callTool(owner, 'add_cards', {
          binder: 'precons/Bears',
          cards: '1 Reanimate',
          create: true,
          protected: true,
        })
      ).text,
    ).toBe('Added 1 copy to precons/Bears (new, protected): +1 Reanimate (TST) 1 non-foil.');
    const summary = (await callTool(owner, 'collection_summary')).text;
    expect(summary).toContain('  binders/New: 3 copies, 1 distinct cards');
    expect(summary).toContain('  precons/Bears (protected): 1 copies, 1 distinct cards');
    for (const name of ['../escape', 'a//b', ' leading', 'back\\slash', 'x'.repeat(61)]) {
      expect(
        (await callTool(owner, 'add_cards', { binder: name, cards: '1 Forest', create: true })).text,
        name,
      ).toMatch(/can't be a binder name/);
    }
  });

  it('refuses lines that match no card, changing nothing', async () => {
    const before = await rows('ManaBox_Collection');
    const result = await callTool(owner, 'add_cards', {
      binder: 'ManaBox_Collection',
      cards: '1 Sol Ring\n1 Llanowar Elfs\n1 Lightning Bolt (ZZZ) 1\nnot a line',
    });
    expect(result).toEqual({
      isError: true,
      text: 'cards: line 4: expected "QUANTITY NAME (SET) NUMBER", got "not a line"',
    });
    const unmatched = await callTool(owner, 'add_cards', {
      binder: 'ManaBox_Collection',
      cards: '1 Sol Ring\n1 Llanowar Elfs\n1 Lightning Bolt (ZZZ) 1',
    });
    expect(unmatched.text).toBe(
      'cards: line 2: no card named Llanowar Elfs; did you mean Llanowar Elves?\ncards: line 3: no ZZZ 1 printing of Lightning Bolt',
    );
    expect(await rows('ManaBox_Collection')).toEqual(before);
  });

  it('leaves a built deck’s own list to its deck', async () => {
    await markBuilt('bears', 'protected/precons/Spooky');
    expect((await callTool(owner, 'add_cards', { binder: 'protected/precons/Spooky', cards: '1 Forest' })).text).toBe(
      'protected/precons/Spooky holds the built deck bears; its cards change only with that deck',
    );
  });
});

describe('remove_cards', () => {
  it('takes copies out, deleting rows left empty', async () => {
    expect((await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 Sol Ring' })).text).toBe(
      'Removed 1 copy from ManaBox_Collection: -1 Sol Ring (C21) 263 non-foil.\nbears names Sol Ring',
    );
    await callTool(owner, 'remove_cards', {
      binder: 'ManaBox_Collection',
      cards: '1 Sol Ring\n1 Ayula, Queen Among Bears',
    });
    expect(await rows('ManaBox_Collection')).toEqual([['Llanowar Elves', 3, 'normal', 'M19']]);
  });

  it('doesn’t name a built deck, whose copies sit in its own binder', async () => {
    await markBuilt('bears', 'protected/precons/Spooky');
    expect((await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 Sol Ring' })).text).toBe(
      'Removed 1 copy from ManaBox_Collection: -1 Sol Ring (C21) 263 non-foil.',
    );
  });

  it('removes nothing unless every line can be removed', async () => {
    const result = await callTool(owner, 'remove_cards', {
      binder: 'ManaBox_Collection',
      cards: '1 Sol Ring\n4 Llanowar Elves\n1 Lightning Bolt',
    });
    expect(result.text).toBe(
      'cards: line 2: ManaBox_Collection has 3 of the 4 Llanowar Elves to remove; it holds 3x (M19) 314 non-foil\ncards: line 3: ManaBox_Collection has 0 of the 1 Lightning Bolt to remove',
    );
    expect((await rows('ManaBox_Collection'))[0]).toEqual(['Sol Ring', 2, 'normal', 'C21']);
  });

  it('asks for the printing when a name alone is ambiguous', async () => {
    await callTool(owner, 'add_cards', { binder: 'ManaBox_Collection', cards: '1 Sol Ring (C21) 263 *F*' });
    expect((await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 Sol Ring' })).text).toBe(
      'cards: line 1: Sol Ring is held in several printings: (C21) 263 non-foil; (C21) 263 foil. Name one as (SET) NUMBER, with *F* for foil',
    );
    await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 Sol Ring (C21) 263 *F*' });
    expect((await rows('ManaBox_Collection')).filter(([name]) => name === 'Sol Ring')).toEqual([
      ['Sol Ring', 2, 'normal', 'C21'],
    ]);
  });
});

describe('move_cards', () => {
  const record = async (name, card) => {
    const id = await userId(OWNER);
    const collection = (await listCollections(env.DB, id)).find((candidate) => candidate.name === name);
    const entry = (await entriesFor(env.DB, id, collection.id)).find((candidate) => candidate.name === card);
    return JSON.parse(entry.source_record ?? '{}');
  };

  it('moves copies into a new protected binder, keeping their printing and ManaBox columns', async () => {
    const result = await callTool(owner, 'move_cards', {
      from: 'ManaBox_Collection',
      to: 'decks/Bears (in progress)',
      cards: '2 Sol Ring\n1 Ayula, Queen Among Bears (MH1) 155 *F*',
      create: true,
      protected: true,
      note: 'Set aside for bears',
    });
    expect(result).toEqual({
      isError: false,
      text: 'Moved 3 copies from ManaBox_Collection to decks/Bears (in progress) (new, protected): 2 Sol Ring (C21) 263 non-foil, 1 Ayula, Queen Among Bears (MH1) 155 foil.\nbears names Ayula, Queen Among Bears, Sol Ring',
    });
    expect(await rows('ManaBox_Collection')).toEqual([['Llanowar Elves', 3, 'normal', 'M19']]);
    expect(await rows('decks/Bears (in progress)')).toEqual([
      ['Sol Ring', 2, 'normal', 'C21'],
      ['Ayula, Queen Among Bears', 1, 'foil', 'MH1'],
    ]);
    expect((await record('decks/Bears (in progress)', 'Sol Ring'))['Purchase price']).toBe('1.50');
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^FAIL/);
    const { text } = await callTool(owner, 'collection_changes', { since: '2026-01-01' });
    expect(text).toContain(
      '  decks/Bears (in progress): +1 Ayula, Queen Among Bears (MH1) 155 foil, +2 Sol Ring (C21) 263 non-foil',
    );
    expect(text).toContain(
      '  ManaBox_Collection: -1 Ayula, Queen Among Bears (MH1) 155 foil, -2 Sol Ring (C21) 263 non-foil',
    );
    expect(text).toMatch(/ move_cards, ManaBox_Collection, decks\/Bears \(in progress\): \+3 -3 — Set aside for bears/);
  });

  it('joins only rows with the same ManaBox columns', async () => {
    await callTool(owner, 'add_cards', { binder: 'Trades', cards: '1 Sol Ring (C21) 263', create: true });
    await callTool(owner, 'move_cards', { from: 'ManaBox_Collection', to: 'Trades', cards: '1 Sol Ring' });
    expect(await rows('Trades')).toEqual([
      ['Sol Ring', 1, 'normal', 'c21'],
      ['Sol Ring', 1, 'normal', 'C21'],
    ]);
    await callTool(owner, 'move_cards', { from: 'ManaBox_Collection', to: 'Trades', cards: '1 Sol Ring' });
    expect(await rows('Trades')).toEqual([
      ['Sol Ring', 1, 'normal', 'c21'],
      ['Sol Ring', 2, 'normal', 'C21'],
    ]);
  });

  it('moves nothing unless every line can move, and refuses built decks’ binders', async () => {
    const before = await rows('ManaBox_Collection');
    const short = await callTool(owner, 'move_cards', {
      from: 'ManaBox_Collection',
      to: 'Elsewhere',
      cards: '1 Sol Ring\n4 Llanowar Elves',
      create: true,
    });
    expect(short.text).toBe(
      'cards: line 2: ManaBox_Collection has 3 of the 4 Llanowar Elves to move; it holds 3x (M19) 314 non-foil',
    );
    expect(await rows('ManaBox_Collection')).toEqual(before);
    expect(await rows('Elsewhere')).toBeUndefined();
    expect(
      (await callTool(owner, 'move_cards', { from: 'ManaBox_Collection', to: 'Nowhere', cards: '1 Sol Ring' })).text,
    ).toMatch(/^No binder named Nowhere .*pass create: true/);
    expect(
      (
        await callTool(owner, 'move_cards', {
          from: 'ManaBox_Collection',
          to: 'ManaBox_Collection',
          cards: '1 Sol Ring',
        })
      ).text,
    ).toBe('from and to are the same binder');
    await callTool(owner, 'build_deck', { slug: 'bears', apply: true });
    expect(
      (await callTool(owner, 'move_cards', { from: 'Bears', to: 'Out', cards: '1 Sol Ring', create: true })).text,
    ).toBe('Bears holds the built deck bears; its cards change only with that deck');
  });
});

describe('collection_changes', () => {
  it('nets the changes since a date and lists each one', async () => {
    expect((await callTool(owner, 'collection_changes')).text).toMatch(
      /^No collection changes since \d{4}-\d{2}-\d{2}\./,
    );
    await callTool(owner, 'add_cards', { binder: 'ManaBox_Collection', cards: '2 Lightning Bolt', note: 'Trade' });
    await callTool(owner, 'remove_cards', { binder: 'ManaBox_Collection', cards: '1 Lightning Bolt\n1 Sol Ring' });
    await callTool(owner, 'add_cards', { binder: 'binders/New', cards: '1 Forest', create: true });
    const { text } = await callTool(owner, 'collection_changes', { since: '2026-01-01' });
    const lines = text.split('\n');
    expect(lines.slice(0, 6)).toEqual([
      'Collection changes since 2026-01-01:',
      '  binders/New: +1 Forest (M19) 280 non-foil',
      '  ManaBox_Collection: +1 Lightning Bolt (LEA) 161 non-foil, -1 Sol Ring (C21) 263 non-foil',
      'Decks naming changed cards:',
      '  bears: Sol Ring, Forest',
      'Changes made through MTG Assistant (UTC), newest first:',
    ]);
    expect(lines[6]).toMatch(/^ {2}\d{4}-\d\d-\d\d \d\d:\d\d add_cards, binders\/New: \+1$/);
    expect(lines[7]).toMatch(/ remove_cards, ManaBox_Collection: -2$/);
    expect(lines[8]).toMatch(/ add_cards, ManaBox_Collection: \+2 — Trade$/);
    expect((await callTool(owner, 'collection_changes', { since: '2026-01-01', binder: 'binders/New' })).text).toMatch(
      /^Collection changes since 2026-01-01:\n {2}binders\/New: \+1 Forest \(M19\) 280 non-foil\n/,
    );
  });

  it('keeps a binder’s history through a rename, and a deleted binder’s under its last name', async () => {
    const since = { since: '2026-01-01' };
    await callTool(owner, 'add_cards', { binder: 'binders/New', cards: '1 Forest', create: true });
    await callTool(owner, 'update_binder', { binder: 'binders/New', rename: 'binders/Lands' });
    await callTool(owner, 'add_cards', { binder: 'binders/Lands', cards: '1 Forest' });
    expect((await callTool(owner, 'collection_changes', { ...since, binder: 'binders/Lands' })).text).toMatch(
      /^Collection changes since 2026-01-01:\n {2}binders\/Lands: \+2 Forest \(M19\) 280 non-foil\n/,
    );
    // A new binder taking the old name doesn't inherit the renamed binder's history.
    await callTool(owner, 'add_cards', { binder: 'binders/New', cards: '1 Sol Ring', create: true });
    expect((await callTool(owner, 'collection_changes', { ...since, binder: 'binders/New' })).text).toMatch(
      /^Collection changes since 2026-01-01:\n {2}binders\/New: \+1 Sol Ring \(C21\) 263 non-foil\n/,
    );
    await callTool(owner, 'remove_cards', { binder: 'binders/Lands', cards: '2 Forest' });
    await callTool(owner, 'update_binder', { binder: 'binders/Lands', delete: true });
    // Once deleted, its changes are found by the name they were made under, and shown under it.
    const deleted = (await callTool(owner, 'collection_changes', { ...since, binder: 'binders/Lands' })).text;
    expect(deleted).toMatch(/ remove_cards, binders\/Lands: -2$/m);
    expect(deleted).toMatch(/ add_cards, binders\/Lands: \+1$/m);
    expect(deleted).not.toMatch(/binders\/New/);
  });

  it('links changes recorded before binders had ids to the binder with their name (migration 0017)', async () => {
    const id = await userId(OWNER);
    await callTool(owner, 'add_cards', { binder: 'ManaBox_Collection', cards: '1 Forest' });
    await env.DB.prepare('UPDATE collection_events SET collection_id = NULL WHERE user_id = ?').bind(id).run();
    const { queries } = env.TEST_MIGRATIONS.find((migration) => migration.name.startsWith('0017_'));
    for (const query of queries.filter((candidate) => !/ALTER TABLE/i.test(candidate))) {
      await env.DB.prepare(query).run();
    }
    const { n } = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM collection_events WHERE user_id = ? AND collection_id IS NULL',
    )
      .bind(id)
      .first();
    expect(n).toBe(0);
    await callTool(owner, 'update_binder', { binder: 'ManaBox_Collection', rename: 'Everything' });
    expect((await callTool(owner, 'collection_changes', { since: '2026-01-01', binder: 'Everything' })).text).toContain(
      'Everything: +1 Forest',
    );
  });

  it('links changes made under a folder-style name to the binder named its last part (migration 0018)', async () => {
    const id = await userId(OWNER);
    await callTool(owner, 'add_cards', { binder: 'ManaBox_Collection', cards: '1 Forest' });
    await callTool(owner, 'add_cards', { binder: 'binders/Gone', cards: '1 Sol Ring', create: true });
    await env.DB.prepare(
      `UPDATE collection_events SET collection_id = NULL,
         collection_name = CASE collection_name WHEN 'ManaBox_Collection' THEN 'binders/ManaBox_Collection'
                                                ELSE 'old/binders/Gone' END
       WHERE user_id = ?`,
    )
      .bind(id)
      .run();
    const { queries } = env.TEST_MIGRATIONS.find((migration) => migration.name.startsWith('0018_'));
    for (const query of queries.filter(
      (candidate) => /UPDATE collection_events/i.test(candidate) && !/DROP/i.test(candidate),
    )) {
      await env.DB.prepare(query).run();
    }
    const linked = await env.DB.prepare(
      'SELECT collection_name, collection_id IS NOT NULL AS linked FROM collection_events WHERE user_id = ? ORDER BY id',
    )
      .bind(id)
      .all();
    // Gone is no binder's whole name, so its change stays unlinked.
    expect(linked.results).toEqual([
      { collection_name: 'binders/ManaBox_Collection', linked: 1 },
      { collection_name: 'old/binders/Gone', linked: 0 },
    ]);
    expect(
      (await callTool(owner, 'collection_changes', { since: '2026-01-01', binder: 'ManaBox_Collection' })).text,
    ).toContain('ManaBox_Collection: +1 Forest');
  });
});

describe('the revision guard', () => {
  it('writes nothing when the collection changed since it was read', async () => {
    const id = await userId(OWNER);
    const collection = (await listCollections(env.DB, id)).find((candidate) => candidate.name === 'ManaBox_Collection');
    const entries = await entriesFor(env.DB, id, collection.id);
    const change = (quantity) => ({
      collection,
      plan: planAdd(entries, [
        { name: 'Sol Ring', scryfallId: ID.solRing, set: 'c21', collectorNumber: '263', finish: 'etched', quantity },
      ]),
      events: [{ name: 'Sol Ring', scryfallId: ID.solRing, finish: 'etched', change: quantity }],
    });
    const context = { source: 'test', now: Date.now() };
    expect(await applyCollectionChanges(env.DB, id, [change(1)], context)).toBe(true);
    expect(await applyCollectionChanges(env.DB, id, [change(5)], context)).toBe(false);
    expect((await rows('ManaBox_Collection')).at(-1)).toEqual(['Sol Ring', 1, 'etched', 'c21']);
    const { n } = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM collection_events WHERE user_id = ? AND source = 'test'",
    )
      .bind(id)
      .first();
    expect(n).toBe(1);
  });
});

describe('another person', () => {
  it('changes only their own collections', async () => {
    await callTool(other, 'add_cards', { binder: 'ManaBox_Collection', cards: '1 Forest', create: true });
    expect(await rows('ManaBox_Collection', OTHER)).toEqual([['Forest', 1, 'normal', null]]);
    expect(await rows('ManaBox_Collection')).toHaveLength(3);
    expect((await callTool(other, 'collection_changes', { since: '2026-01-01' })).text).not.toMatch(/Sol Ring|Elves/);
  });
});

describe('update_binder', () => {
  it('protects, renames and deletes a binder, keeping it out of decks while protected', async () => {
    expect(
      (
        await callTool(owner, 'update_binder', {
          binder: 'ManaBox_Collection',
          protected: true,
          rename: 'Trade Binder!',
        })
      ).text,
    ).toBe('ManaBox_Collection: renamed to Trade Binder!, now protected.');
    const summary = (await callTool(owner, 'collection_summary')).text;
    expect(summary).toContain('  Trade Binder! (protected): 6 copies, 3 distinct cards');
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^FAIL/);
    expect((await callTool(owner, 'update_binder', { binder: 'Trade Binder!', protected: false })).text).toBe(
      'Trade Binder!: no longer protected.',
    );
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^PASS/);

    expect((await callTool(owner, 'update_binder', { binder: 'Trade Binder!', delete: true })).text).toBe(
      'Trade Binder! still holds 6 copies; move or remove them first',
    );
    await callTool(owner, 'add_cards', { binder: 'Empty', cards: '1 Forest', create: true });
    await callTool(owner, 'remove_cards', { binder: 'Empty', cards: '1 Forest' });
    expect((await callTool(owner, 'update_binder', { binder: 'Empty', delete: true })).text).toBe(
      'Deleted the empty binder Empty.',
    );
    expect(await rows('Empty')).toBeUndefined();
  });

  it('refuses taken and invalid names, empty requests and a built deck’s binder', async () => {
    const binder = 'ManaBox_Collection';
    expect((await callTool(owner, 'update_binder', { binder, rename: 'protected/precons/Spooky' })).text).toBe(
      'A binder named protected/precons/Spooky already exists',
    );
    expect((await callTool(owner, 'update_binder', { binder, rename: 'a//b' })).text).toMatch(
      /^a\/\/b can't be a binder name/,
    );
    expect((await callTool(owner, 'update_binder', { binder })).text).toBe('Pass rename, protected or delete');
    expect((await callTool(owner, 'update_binder', { binder, delete: true, protected: true })).text).toBe(
      'Delete a binder on its own, without rename or protected',
    );
    await callTool(owner, 'build_deck', { slug: 'bears', apply: true });
    expect((await callTool(owner, 'update_binder', { binder: 'Bears', protected: false })).text).toBe(
      'Bears holds the built deck bears; it can be renamed, but stays protected until teardown_deck takes the deck apart',
    );
    expect((await callTool(owner, 'collection_summary')).text).toContain('  Bears (deck, protected): 100 copies');
    // Decks name binders by id, so a built deck's binder can be renamed and the deck still finds its cards.
    expect((await callTool(owner, 'update_binder', { binder: 'Bears', rename: 'Bears Sleeved' })).text).toBe(
      'Bears: renamed to Bears Sleeved.',
    );
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^PASS/);
    expect((await callTool(owner, 'teardown_deck', { slug: 'bears', to: 'ManaBox_Collection' })).text).toContain(
      'Would delete Bears Sleeved and make bears a draft again.',
    );
  });
});

describe('decks and binders', () => {
  it('read every binder, so renaming one changes nothing, and protecting one holds its cards back', async () => {
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^PASS/);
    await callTool(owner, 'update_binder', { binder: 'ManaBox_Collection', rename: 'Everything' });
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^PASS/);
    await callTool(owner, 'update_binder', { binder: 'Everything', protected: true });
    expect((await callTool(owner, 'check_deck', { slug: 'bears' })).text).toMatch(/^FAIL/);
  });
});
