// Migration 0015 on decks that still name binders by path, as production's did: its statements after the
// ALTER TABLEs, run again on rows written the old way.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

const USER = 'user-binder-ids';
const OTHER = 'user-binder-ids-other';

const binder = (id, user, name, path, kind = 'binder') =>
  env.DB.prepare(
    `INSERT INTO collections (id, user_id, name, path, format, protected, kind, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'text', ?, ?, 'x', 'x')`,
  ).bind(id, user, name, path, kind === 'deck' ? 1 : 0, kind);

const deck = (slug, name, fields) =>
  env.DB.prepare(
    `INSERT INTO decks (id, user_id, slug, name, format, status, doc, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'commander', 'draft', ?, 'x', 'x')`,
  ).bind(`deck-${slug}`, USER, slug, name, JSON.stringify({ name, ...fields }));

async function backfill() {
  const { queries } = env.TEST_MIGRATIONS.find((migration) => migration.name.startsWith('0015_'));
  for (const query of queries.filter((candidate) => !/ALTER TABLE/i.test(candidate))) {
    await env.DB.prepare(query).run();
  }
}

const columns = async (slug) =>
  env.DB.prepare('SELECT collection_id, source_collection_ids FROM decks WHERE user_id = ? AND slug = ?')
    .bind(USER, slug)
    .first();

beforeEach(async () => {
  await env.DB.batch(['collections', 'decks'].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  await env.DB.batch([
    binder('sorted', USER, 'Sorted', 'collections/binders/Sorted.txt'),
    binder('valuables', USER, 'Valuables', 'collections/binders/Valuables.txt'),
    binder('spooky', USER, 'Spooky', 'collections/protected/precons/Spooky.txt', 'deck'),
    // Renamed by hand: the binder's path moved, and the deck still names the old one.
    binder('kwia', USER, 'Kwia Lotus Engine', 'collections/decks/Kwia Lotus Engine.txt', 'deck'),
    binder('elsewhere', OTHER, 'Lost', 'collections/protected/Lost.txt', 'deck'),
    deck('by-path', 'Spooky Deck', { collection_destination: 'collections/protected/precons/Spooky.txt' }),
    deck('renamed', 'Kwia Lotus Engine', {
      collection_destination: 'collections/protected/custom/Kwia Lotus Engine.txt',
    }),
    deck('lost', 'Lost', { collection_destination: 'collections/protected/Lost.txt' }),
    deck('some', 'Some', { collection_source: ['collections/binders/S*'] }),
    deck('every', 'Every', { collection_source: ['collections/**'] }),
    deck('gone', 'Gone', { collection_source: ['collections/binders/Alphabetized.*'] }),
    deck('plain', 'Plain', {}),
  ]);
  await backfill();
});

describe('migration 0015', () => {
  it("gives a built deck its binder's id: by path, or by the deck's name once the path moved", async () => {
    expect(await columns('by-path')).toEqual({ collection_id: 'spooky', source_collection_ids: null });
    expect(await columns('renamed')).toEqual({ collection_id: 'kwia', source_collection_ids: null });
    // Another person's binder never matches, even at the same path.
    expect(await columns('lost')).toEqual({ collection_id: null, source_collection_ids: null });
  });

  it('turns source patterns into the binders they match, and every binder or none into null', async () => {
    expect(JSON.parse((await columns('some')).source_collection_ids)).toEqual(['sorted']);
    expect((await columns('every')).source_collection_ids).toBeNull();
    expect((await columns('gone')).source_collection_ids).toBeNull();
    expect(await columns('plain')).toEqual({ collection_id: null, source_collection_ids: null });
  });

  it('changes nothing more when run again', async () => {
    const before = (await env.DB.prepare('SELECT * FROM decks ORDER BY slug').all()).results;
    await backfill();
    expect((await env.DB.prepare('SELECT * FROM decks ORDER BY slug').all()).results).toEqual(before);
  });
});
