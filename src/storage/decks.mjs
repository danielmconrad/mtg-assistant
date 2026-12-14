// A person's decks, stored as JSON valid against schemas/deck.schema.json, with the binders a deck uses held
// by id beside it: collectionId, a built deck's own binder, and sourceIds, the binders it reads cards from
// (null for every binder). Binders are named by id so renaming one changes no deck. Every query filters on
// userId, which callers take from the verified token, never from tool arguments.
import { validateDeck } from '../core/deck.mjs';

// Docs saved before decks named binders by id held them as paths; the columns replace them.
const LEGACY_FIELDS = ['collection_source', 'collection_destination'];

function deckOf(doc, slug) {
  const parsed = JSON.parse(doc);
  for (const field of LEGACY_FIELDS) delete parsed[field];
  return validateDeck(parsed, slug);
}

const record = (row, slug) => ({
  slug,
  deck: deckOf(row.doc, slug),
  collectionId: row.collection_id ?? null,
  sourceIds: row.source_collection_ids ? JSON.parse(row.source_collection_ids) : null,
  updatedAt: row.updated_at,
});

const COLUMNS = 'slug, doc, collection_id, source_collection_ids, updated_at';
const idsJson = (ids) => (ids ? JSON.stringify(ids) : null);

export async function listDecks(db, userId) {
  const { results } = await db
    .prepare('SELECT slug, name, format, status, updated_at FROM decks WHERE user_id = ? ORDER BY slug')
    .bind(userId)
    .all();
  return results;
}

// The deck as { slug, deck, collectionId, sourceIds, updatedAt }, validated, or null when this user has no
// deck with that slug. updatedAt is what saveDeck checks to refuse a stale write.
export async function loadDeck(db, userId, slug) {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM decks WHERE user_id = ? AND slug = ?`)
    .bind(userId, slug)
    .first();
  return row ? record(row, slug) : null;
}

export async function loadAllDecks(db, userId) {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM decks WHERE user_id = ? ORDER BY slug`)
    .bind(userId)
    .all();
  return results.map((row) => record(row, row.slug));
}

// The deck built into a binder, or undefined.
export const deckBuiltInto = (decks, binderId) => decks.find((entry) => entry.collectionId === binderId);

// Adds a deck; false when this user already has one with that slug.
export async function insertDeck(db, userId, slug, deck, now, { collectionId = null, sourceIds = null } = {}) {
  const at = new Date(now).toISOString();
  const { meta } = await db
    .prepare(
      `INSERT INTO decks (id, user_id, slug, name, format, status, doc, collection_id, source_collection_ids,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, slug) DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      userId,
      slug,
      deck.name,
      deck.format,
      deck.status,
      JSON.stringify(validateDeck(deck, slug)),
      collectionId,
      idsJson(sourceIds),
      at,
      at,
    )
    .run();
  return meta.changes === 1;
}

// Saves a deck and the binders it reads from only if it hasn't been saved since it was read (updatedAt
// from loadDeck), so two edits at once can't silently overwrite each other. sourceIds left out keeps the
// deck's sources. Returns false when it has.
export async function saveDeck(db, userId, slug, deck, { updatedAt, sourceIds, now }) {
  // A save in the same millisecond as the last must still change updated_at.
  const at = new Date(Math.max(now, Date.parse(updatedAt) + 1)).toISOString();
  const { meta } = await db
    .prepare(
      `UPDATE decks SET name = ?, format = ?, status = ?, doc = ?,
         source_collection_ids = CASE WHEN ? THEN ? ELSE source_collection_ids END, updated_at = ?
       WHERE user_id = ? AND slug = ? AND updated_at = ?`,
    )
    .bind(
      deck.name,
      deck.format,
      deck.status,
      JSON.stringify(validateDeck(deck, slug)),
      sourceIds !== undefined ? 1 : 0,
      idsJson(sourceIds),
      at,
      userId,
      slug,
      updatedAt,
    )
    .run();
  return meta.changes === 1;
}
