// Gives a test user binders and decks by writing their rows straight into D1, replacing whatever they had.
// collections: [{ name, format, isProtected?, kind?, rows, records? }], where rows are the collections
// model's rows (parseCollection, parseTextCollection) and records each CSV row's other ManaBox columns, by
// position. decks: [{ slug, deck, builtInto? }], builtInto naming the deck's own binder. Returns binder ids by name.
import { env } from 'cloudflare:test';

export async function seedUser(userId, { collections = [], decks = [] }, at = '2026-11-13T00:00:00.000Z') {
  const ids = new Map(collections.map(({ name }) => [name, crypto.randomUUID()]));
  const statements = ['collection_entries', 'collections', 'decks'].map((table) =>
    env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId),
  );
  for (const { name, format, isProtected = false, kind = 'binder', rows, records = [] } of collections) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO collections (id, user_id, name, format, protected, kind, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(ids.get(name), userId, name, format, isProtected || kind === 'deck' ? 1 : 0, kind, at, at),
      ...rows.map((row) =>
        env.DB.prepare(
          `INSERT INTO collection_entries (user_id, collection_id, position, name, quantity, scryfall_id, set_code,
             collector_number, finish, is_proxy, in_deck_binder, source_record)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        ).bind(
          userId,
          ids.get(name),
          row.position,
          row.name,
          row.quantity,
          row.scryfallId ?? null,
          row.set ?? null,
          row.collectorNumber ?? null,
          row.finish,
          row.isProxy ? 1 : 0,
          records[row.position] ?? null,
        ),
      ),
    );
  }
  for (const { slug, deck, builtInto } of decks) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO decks (id, user_id, slug, name, format, status, doc, collection_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        userId,
        slug,
        deck.name,
        deck.format,
        deck.status,
        JSON.stringify(deck),
        builtInto ? ids.get(builtInto) : null,
        at,
        at,
      ),
    );
  }
  await env.DB.batch(statements);
  return ids;
}
