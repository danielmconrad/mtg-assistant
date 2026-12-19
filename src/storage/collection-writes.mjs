// Changing a person's binders (rows of the collections table): adding and removing copies, creating,
// renaming and protecting binders, and the event log collection_changes reads. A change is planned from
// the rows as read, then written as one D1 batch that applies only if every binder it touches is still at
// the revision it was read at. Every statement filters on userId, which callers take from the verified token.
import { parse } from 'csv-parse/sync';

// The ManaBox columns parseCollection already turns into row fields; the rest are kept as JSON.
const PARSED_COLUMNS = new Set([
  'Name',
  'Quantity',
  'Scryfall ID',
  'Set code',
  'Collector number',
  'Foil',
  'Proxy',
  'Binder Type',
]);

// ManaBox's other columns for each CSV row, by position, so exports can give them back.
export function sourceRecords(text) {
  const records = parse(text, { bom: true, skip_empty_lines: true, columns: true });
  return records.map((record) =>
    JSON.stringify(Object.fromEntries(Object.entries(record).filter(([column]) => !PARSED_COLUMNS.has(column)))),
  );
}

// A binder name the server may create: what ManaBox, Moxfield and Archidekt allow ("Turtle Power!"), with
// slashes for folders as mtg-manager's files had (binders/Alphabetized). Each segment is up to 60
// characters with no control characters or backslashes, doesn't start or end with a space, and isn't . or ..
const isControl = (char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f;
const validSegment = (segment) =>
  /^[^ \\][^\\]{0,59}$/.test(segment) &&
  !segment.endsWith(' ') &&
  !/^\.\.?$/.test(segment) &&
  ![...segment].some(isControl);
export const isValidBinderName = (name) => name.length <= 120 && name.split('/').every(validSegment);
export const BINDER_NAME_RULE =
  'up to 60 characters per folder or name, separated by /, without backslashes or leading and trailing spaces';

// A binder to create: a text list unless format says ManaBox CSV (an uploaded export). Deck binders hold a
// deck's physical cards and are always protected; other binders are protected only when asked.
export function newBinder(name, now, { format = 'text', kind = 'binder', isProtected = false } = {}) {
  const at = new Date(now).toISOString();
  return {
    id: crypto.randomUUID(),
    name,
    format,
    kind,
    protected: kind === 'deck' || isProtected ? 1 : 0,
    created_at: at,
    updated_at: at,
    revision: null,
    isNew: true,
  };
}

// A collection's stored rows in order, each with its card's oracle ID and its printing's set and number
// (printing_set, printing_number: the row's own, or its matched printing's for a row given by name), for
// planning a change.
export async function entriesFor(db, userId, collectionId) {
  const { results } = await db
    .prepare(
      `SELECT e.*, p.oracle_id, COALESCE(e.set_code, p.set_code) AS printing_set,
              COALESCE(e.collector_number, p.collector_number) AS printing_number
       FROM collection_entries e LEFT JOIN printings p ON p.id = e.scryfall_id
       WHERE e.user_id = ? AND e.collection_id = ? ORDER BY e.position`,
    )
    .bind(userId, collectionId)
    .all();
  return results;
}

// A row that more copies of the same printing and finish can join: a plain row (not a proxy) with the
// same printing given the same way. Proxies get rows of their own. A copy with keepRecord (one moved from another binder)
// joins only a row with the same source record, so its condition, language and purchase price stay its own.
const joins = (entry, copy) =>
  entry.scryfall_id === copy.scryfallId &&
  entry.finish === copy.finish &&
  !entry.is_proxy &&
  !copy.isProxy &&
  (entry.set_code === null) === (copy.set === undefined) &&
  (!copy.keepRecord || (entry.source_record ?? null) === (copy.sourceRecord ?? null));

// The row changes that add copies ([{ name, scryfallId, set?, collectorNumber?, finish, quantity,
// isProxy?, sourceRecord?, keepRecord? }]) to a collection whose rows are entries: more
// copies on a matching row, or new rows at the end.
export function planAdd(entries, copies) {
  const updates = new Map();
  const inserts = [];
  let next = entries.reduce((last, entry) => Math.max(last, entry.position), -1) + 1;
  for (const copy of copies) {
    const entry = entries.find((candidate) => joins(candidate, copy));
    if (entry) {
      updates.set(entry.id, (updates.get(entry.id) ?? entry.quantity) + copy.quantity);
      continue;
    }
    const pending = inserts.find((candidate) => joins(candidate, copy));
    if (pending) pending.quantity += copy.quantity;
    else {
      inserts.push({
        position: next,
        name: copy.name,
        quantity: copy.quantity,
        scryfall_id: copy.scryfallId,
        set_code: copy.set ?? null,
        collector_number: copy.collectorNumber ?? null,
        finish: copy.finish,
        is_proxy: copy.isProxy ? 1 : 0,
        source_record: copy.sourceRecord ?? null,
      });
      next += 1;
    }
  }
  return { updates, inserts, deletes: [] };
}

// A binder's rows written fresh: its old rows deleted and the new ones inserted in order.
export const planReplace = (entries, rows) => ({
  updates: new Map(),
  deletes: entries.map((entry) => entry.id),
  inserts: rows.map((row, position) => ({
    position,
    name: row.name,
    quantity: row.quantity,
    scryfall_id: row.scryfallId,
    set_code: row.set ?? null,
    collector_number: row.collectorNumber ?? null,
    finish: row.finish,
    is_proxy: row.isProxy ? 1 : 0,
    source_record: row.sourceRecord ?? null,
  })),
});

// A replacement's log entries: the net change per printing and finish, not every row rewritten.
export function replaceEvents(entries, rows) {
  const net = new Map();
  const count = (name, scryfallId, finish, change) => {
    const key = `${scryfallId}|${finish}|${name}`;
    const event = net.get(key) ?? { name, scryfallId, finish, change: 0 };
    event.change += change;
    net.set(key, event);
  };
  for (const entry of entries) count(entry.name, entry.scryfall_id, entry.finish, -entry.quantity);
  for (const row of rows) count(row.name, row.scryfallId, row.finish, row.quantity);
  return [...net.values()].filter((event) => event.change);
}

// The row changes that take copies out: takes is [{ entry, quantity }], each from one row. A row left
// with none is deleted.
export function planRemove(takes) {
  const left = new Map();
  for (const { entry, quantity } of takes) left.set(entry.id, (left.get(entry.id) ?? entry.quantity) - quantity);
  const updates = new Map([...left].filter(([, quantity]) => quantity > 0));
  const deletes = [...left].filter(([, quantity]) => quantity <= 0).map(([id]) => id);
  return { updates, inserts: [], deletes };
}

// The row changes for a collection that both loses copies (takes: [{ entry, quantity }]) and gains them
// (copies, as planAdd takes them), as a physical-deck move may do to one binder. Copies taken first, so
// returned copies can join the rows they left.
export function planChange(entries, { takes = [], copies = [] }) {
  const taken = new Map();
  for (const { entry, quantity } of takes) taken.set(entry.id, (taken.get(entry.id) ?? 0) + quantity);
  const left = entries.map((entry) => ({ ...entry, quantity: entry.quantity - (taken.get(entry.id) ?? 0) }));
  if (left.some((entry) => entry.quantity < 0)) throw new Error('A move takes more copies than a row holds');
  const kept = left.filter((entry) => entry.quantity > 0);
  const added = planAdd(kept, copies);
  const updates = new Map(kept.filter((entry) => taken.has(entry.id)).map((entry) => [entry.id, entry.quantity]));
  for (const [id, quantity] of added.updates) updates.set(id, quantity);
  return {
    updates,
    inserts: added.inserts,
    deletes: left.filter((entry) => entry.quantity <= 0).map((entry) => entry.id),
  };
}

const collectionGuard = (db, userId, collection, revision, at) =>
  collection.isNew
    ? db
        .prepare(
          `INSERT INTO collections (id, user_id, name, format, protected, kind, created_at, updated_at, revision)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, name) DO NOTHING`,
        )
        .bind(
          collection.id,
          userId,
          collection.name,
          collection.format,
          collection.protected,
          collection.kind ?? 'binder',
          at,
          at,
          revision,
        )
    : db
        .prepare(
          `UPDATE collections SET revision = ?, updated_at = ?
           WHERE id = ? AND user_id = ? AND COALESCE(revision, '') = ?`,
        )
        .bind(revision, at, collection.id, userId, collection.revision ?? '');

// Rows go to D1 as JSON arrays read with json_each, a chunk per statement, so an upload of thousands of
// rows stays within D1's limits on bound parameters and queries per request.
const CHUNK_ROWS = 500;
const chunks = (items) =>
  Array.from({ length: Math.ceil(items.length / CHUNK_ROWS) }, (_, at) =>
    JSON.stringify(items.slice(at * CHUNK_ROWS, (at + 1) * CHUNK_ROWS)),
  );
const field = (name) => `json_extract(j.value, '$.${name}')`;

// The statements for one collection's row changes and events, each applying only when applies holds.
function rowStatements(db, userId, { collection, plan, events }, { applies, guard, revision, at, source, note }) {
  const updates = [...plan.updates].map(([id, quantity]) => ({ id, quantity }));
  return [
    ...chunks(updates).map((json) =>
      db
        .prepare(
          `UPDATE collection_entries
           SET quantity = (SELECT ${field('quantity')} FROM json_each(?1) j WHERE ${field('id')} = collection_entries.id)
           WHERE user_id = ?2 AND id IN (SELECT ${field('id')} FROM json_each(?1) j) AND ${applies}`,
        )
        .bind(json, userId, ...guard),
    ),
    ...chunks(plan.deletes).map((json) =>
      db
        .prepare(
          `DELETE FROM collection_entries WHERE user_id = ?2 AND id IN (SELECT value FROM json_each(?1)) AND ${applies}`,
        )
        .bind(json, userId, ...guard),
    ),
    ...chunks(plan.inserts).map((json) =>
      db
        .prepare(
          `INSERT INTO collection_entries (user_id, collection_id, position, name, quantity, scryfall_id, set_code,
             collector_number, finish, is_proxy, source_record)
           SELECT ?2, ?3, ${['position', 'name', 'quantity', 'scryfall_id', 'set_code', 'collector_number', 'finish', 'is_proxy', 'source_record'].map(field).join(', ')}
           FROM json_each(?1) j WHERE ${applies}`,
        )
        .bind(json, userId, collection.id, ...guard),
    ),
    ...chunks(
      events.map((event) => ({ ...event, scryfallId: event.scryfallId ?? null, finish: event.finish ?? null })),
    ).map((json) =>
      db
        .prepare(
          `INSERT INTO collection_events (user_id, batch_id, at, source, collection_id, collection_name, name,
             scryfall_id, finish, change, note)
           SELECT ?2, ?3, ?4, ?5, ?6, ?7, ${['name', 'scryfallId', 'finish', 'change'].map(field).join(', ')}, ?8
           FROM json_each(?1) j WHERE ${applies}`,
        )
        .bind(json, userId, revision, at, source, collection.id, collection.name, note, ...guard),
    ),
  ];
}

// Writes planned changes as one batch. changes is [{ collection, plan, events, remove?, format? }], where
// events are [{ name, scryfallId, finish, change }], remove deletes the collection once its rows are gone
// (a torn-down deck's own list), and format changes an existing collection's (an upload replacing it). deck, when given ({ slug, updatedAt, doc, collectionId }), is saved in the same batch, with
// collectionId as its own binder (null for none).
// Returns false, writing nothing, when any collection or the deck changed since it was read (or a new
// collection's name was taken meanwhile).
export async function applyCollectionChanges(db, userId, changes, { source, note = null, now, deck }) {
  const revision = crypto.randomUUID();
  const at = new Date(now).toISOString();
  // Each guard moves a collection (or the deck) to this change's revision only from the one it was read
  // at, changing nothing else; every other statement applies only when all the guards did.
  const guards = changes.map(({ collection }) => collectionGuard(db, userId, collection, revision, at));
  if (deck) {
    guards.push(
      db
        .prepare('UPDATE decks SET revision = ? WHERE user_id = ? AND slug = ? AND updated_at = ?')
        .bind(revision, userId, deck.slug, deck.updatedAt),
    );
  }
  const applies = `(SELECT COUNT(*) FROM collections WHERE user_id = ? AND revision = ?)
    + (SELECT COUNT(*) FROM decks WHERE user_id = ? AND revision = ?) = ?`;
  const guard = [userId, revision, userId, revision, guards.length];
  const context = { applies, guard, revision, at, source, note };
  const statements = changes.flatMap((change) => rowStatements(db, userId, change, context));
  for (const { collection, format } of changes.filter((change) => change.format && !change.collection.isNew)) {
    statements.push(
      db
        .prepare(`UPDATE collections SET format = ? WHERE id = ? AND user_id = ? AND ${applies}`)
        .bind(format, collection.id, userId, ...guard),
    );
  }
  if (deck) {
    // A save in the same millisecond as the last must still change updated_at.
    const savedAt = new Date(Math.max(now, Date.parse(deck.updatedAt) + 1)).toISOString();
    statements.push(
      db
        .prepare(
          `UPDATE decks SET name = ?, format = ?, status = ?, doc = ?, collection_id = ?, updated_at = ?
           WHERE user_id = ? AND slug = ? AND ${applies}`,
        )
        .bind(
          deck.doc.name,
          deck.doc.format,
          deck.doc.status,
          JSON.stringify(deck.doc),
          deck.collectionId ?? null,
          savedAt,
          userId,
          deck.slug,
          ...guard,
        ),
    );
  }
  // A new binder's guard creates it. If any other guard failed, the change doesn't apply, so the binders it
  // created are deleted again rather than left behind empty.
  const created = changes.filter(({ collection }) => collection.isNew).map(({ collection }) => collection.id);
  if (created.length) {
    statements.push(
      db
        .prepare(
          `DELETE FROM collections WHERE user_id = ? AND id IN (SELECT value FROM json_each(?)) AND revision = ?
           AND NOT (${applies})`,
        )
        .bind(userId, JSON.stringify(created), revision, ...guard),
    );
  }
  // Deleting a collection lowers the guard count, so these come last.
  for (const { collection } of changes.filter((change) => change.remove)) {
    statements.push(
      db
        .prepare(`DELETE FROM collections WHERE id = ? AND user_id = ? AND ${applies}`)
        .bind(collection.id, userId, ...guard),
    );
  }
  const results = await db.batch([...guards, ...statements]);
  return results.slice(0, guards.length).every(({ meta }) => meta.changes === 1);
}

// Events since a time (ISO), oldest first, each named by its binder's current name (or the name it had, once
// deleted), with its printing's set and number when the card data has it. collection limits them to one binder by name: an existing binder's whole history, renames
// included, plus older changes recorded only under that name; or, for a name no binder has now, the changes
// to the deleted binder that had it.
export async function collectionEvents(db, userId, { since, collection }) {
  const { results } = await db
    .prepare(
      `SELECT e.batch_id, e.at, e.source, COALESCE(c.name, e.collection_name) AS collection_name, e.name, e.change,
              e.note, e.scryfall_id, e.finish, p.set_code, p.collector_number
       FROM collection_events e LEFT JOIN collections c ON c.id = e.collection_id AND c.user_id = e.user_id
       LEFT JOIN printings p ON p.id = e.scryfall_id
       WHERE e.user_id = ?1 AND e.at >= ?2 AND (?3 IS NULL OR CASE
         WHEN EXISTS (SELECT 1 FROM collections b WHERE b.user_id = ?1 AND b.name = ?3)
         THEN e.collection_id = (SELECT b.id FROM collections b WHERE b.user_id = ?1 AND b.name = ?3)
              OR (e.collection_id IS NULL AND e.collection_name = ?3)
         ELSE c.id IS NULL AND e.collection_name = ?3
       END)
       ORDER BY e.id`,
    )
    .bind(userId, since, collection ?? null)
    .all();
  return results;
}

// Renames a binder, protects or unprotects it, or deletes it once empty, if it is still at the revision it
// was read at. Returns false, changing nothing, otherwise (or when the new name is taken).
export async function saveBinderSettings(db, userId, binder, { name, isProtected, remove, now }) {
  const guard = [binder.id, userId, binder.revision ?? ''];
  const statement = remove
    ? db
        .prepare(
          `DELETE FROM collections WHERE id = ? AND user_id = ? AND COALESCE(revision, '') = ?
           AND NOT EXISTS (SELECT 1 FROM collection_entries e WHERE e.user_id = collections.user_id
                           AND e.collection_id = collections.id)`,
        )
        .bind(...guard)
    : db
        .prepare(
          `UPDATE OR IGNORE collections SET name = ?, protected = ?, revision = ?, updated_at = ?
           WHERE id = ? AND user_id = ? AND COALESCE(revision, '') = ?`,
        )
        .bind(name, isProtected ? 1 : 0, crypto.randomUUID(), new Date(now).toISOString(), ...guard);
  const { meta } = await statement.run();
  return meta.changes === 1;
}
