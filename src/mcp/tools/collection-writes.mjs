// add_cards, remove_cards, move_cards and collection_changes: changing a person's binders by text list, and what
// changed since a date (mtg-manager's collection:diff, read from the change log rather than Git).
import { z } from 'zod';
import { normalizeName } from '../../core/card.mjs';
import { decksNaming } from '../../core/collection-diff.mjs';
import { parseTextCollection, resolveTextRows } from '../../core/collection.mjs';
import { isActiveDeck } from '../../core/deck.mjs';
import { collectionDiffLines } from '../../core/format.mjs';
import { cardIndexFor, loadCardRows, nameSuggester } from '../../storage/cards.mjs';
import {
  applyCollectionChanges,
  collectionEvents,
  BINDER_NAME_RULE,
  entriesFor,
  isValidBinderName,
  newBinder,
  planAdd,
  planRemove,
} from '../../storage/collection-writes.mjs';
import { listCollections } from '../../storage/collections.mjs';
import { deckBuiltInto, loadAllDecks } from '../../storage/decks.mjs';
import { printingLabel, rowPrinting } from './printings.mjs';
import { ToolError, textResult } from './shared.mjs';

const MAX_LIST_CHARS = 20_000;
const DEFAULT_DAYS = 30;
const BATCHES_SHOWN = 20;
const binderName = z.string().min(1).max(120).describe('A binder’s name, as collection_summary lists it');
const cardList = z
  .string()
  .min(1)
  .max(MAX_LIST_CHARS)
  .describe(
    'One card per line, as Moxfield, Archidekt and Arena export: 2 Sol Ring (C21) 263, with *F* for foil. The name may be left out when the printing is given: 1 (C21) 263',
  );
const note = z.string().min(1).max(500).optional().describe('Why, for the change log (e.g. "Bought at the LGS")');

const copiesOf = (count) => `${count} ${count === 1 ? 'copy' : 'copies'}`;

// A line naming only its printing ("1 (TRK) 363") reads as a card named "(TRK) 363"; it becomes a row for
// that printing, with no name until the printing is found.
const PRINTING_ONLY = /^\(([a-z\d]+)\)\s+(\S+)$/i;
function printingOnly(row) {
  const match = !row.set && row.name.match(PRINTING_ONLY);
  return match ? { ...row, name: undefined, set: match[1].toLowerCase(), collectorNumber: match[2] } : row;
}

// The text list's rows, each matched to a printing (a line with SET NUMBER, with or without a name) or a
// card (a name alone). Lines that match nothing are refused, with suggestions. The upload page reads text
// files with it too.
export async function resolvedRows(db, text, source = 'cards') {
  let rows;
  try {
    rows = parseTextCollection(text, source).map(printingOnly);
  } catch (error) {
    throw new ToolError(error.message);
  }
  const printings = rows.filter((row) => row.set).map(({ set, collectorNumber }) => ({ set, collectorNumber }));
  const names = rows.filter((row) => row.name !== undefined).map((row) => row.name);
  const { index } = await cardIndexFor(db, await loadCardRows(db, { names, printings }));
  // A printing given without a name takes its card's name; resolveTextRows keeps rows already matched.
  const named = rows.map((row) => {
    if (row.name !== undefined) return row;
    const card = index.printing(row.set, row.collectorNumber);
    return card ? { ...row, name: card.name, scryfallId: card.id } : row;
  });
  let resolved;
  try {
    resolved = resolveTextRows(named, index);
  } catch (error) {
    throw new ToolError(error.message);
  }
  const unmatched = resolved.filter((row) => !row.scryfallId);
  if (unmatched.length) {
    const suggest = await nameSuggester(db);
    throw new ToolError(
      unmatched
        .map((row) => {
          const printing = `${row.set?.toUpperCase()} ${row.collectorNumber}`;
          if (row.name === undefined) return `${row.location}: no card has the printing ${printing}`;
          if (row.set) return `${row.location}: no ${printing} printing of ${row.name}`;
          const suggestions = suggest(row.name);
          return `${row.location}: no card named ${row.name}${suggestions.length ? `; did you mean ${suggestions.join(', ')}?` : ''}`;
        })
        .join('\n'),
    );
  }
  return { rows: resolved, index };
}

// The binder to change. A built deck's own binder changes only with its deck, through
// the physical-deck tools. A new one is a text list unless format says otherwise (an uploaded CSV), and
// unprotected unless isProtected says otherwise.
export async function targetCollection(db, userId, name, { create, now, format, isProtected, creatable = true }) {
  const collections = await listCollections(db, userId);
  const existing = collections.find((collection) => collection.name === name);
  const decks = await loadAllDecks(db, userId);
  if (existing) {
    const builtInto = deckBuiltInto(decks, existing.id);
    if (builtInto) {
      throw new ToolError(`${name} holds the built deck ${builtInto.slug}; its cards change only with that deck`);
    }
    return { collection: existing, decks };
  }
  if (!create) {
    const names = collections.map((collection) => collection.name).join(', ') || 'none yet';
    throw new ToolError(
      `No binder named ${name} (yours: ${names})${creatable ? '; pass create: true to start a new one' : ''}`,
    );
  }
  if (!isValidBinderName(name)) throw new ToolError(`${name} can't be a binder name: ${BINDER_NAME_RULE}`);
  return { collection: newBinder(name, now, { format, isProtected }), decks };
}

async function saved(db, userId, change, context) {
  if (!(await applyCollectionChanges(db, userId, [change], context))) {
    throw new ToolError(`${change.collection.name} changed while this was being saved; try again`);
  }
}

// The changed cards' decks, as collection_changes reports them. import_binder reports them too.
export function deckLines(events, decks) {
  const changes = [{ cards: events.map(({ name, change }) => ({ name, change })) }];
  const naming = decksNaming(
    changes,
    decks.filter(({ deck }) => isActiveDeck(deck)),
  );
  return naming.map(({ deck, cards }) => `${deck} names ${cards.join(', ')}`);
}

// A stored row's printing and finish, e.g. "(TRK) 363 non-foil".
const entryPrinting = (entry) =>
  printingLabel({ set: entry.printing_set, collectorNumber: entry.printing_number, finish: entry.finish });

async function addCards(args, { db, user, now }) {
  const { rows, index } = await resolvedRows(db, args.cards);
  const { collection, decks } = await targetCollection(db, user.id, args.binder, {
    create: args.create,
    isProtected: args.protected,
    now,
  });
  const entries = collection.isNew ? [] : await entriesFor(db, user.id, collection.id);
  const plan = planAdd(entries, rows);
  const events = rows.map((row) => ({
    name: row.name,
    scryfallId: row.scryfallId,
    finish: row.finish,
    change: row.quantity,
  }));
  await saved(db, user.id, { collection, plan, events }, { source: 'add_cards', note: args.note, now });
  const copies = rows.reduce((sum, row) => sum + row.quantity, 0);
  return textResult([
    `Added ${copiesOf(copies)} to ${collection.name}${collection.isNew ? ` (new${collection.protected ? ', protected' : ''})` : ''}: ${rows.map((row) => `+${row.quantity} ${row.name} ${printingLabel(rowPrinting(row, index))}`).join(', ')}.`,
    ...deckLines(events, decks),
  ]);
}

// Which rows a line takes copies from. A line with SET NUMBER takes that printing in its finish; a name
// alone takes the card in whatever printing the collection holds, if it holds only one printing and finish.
function rowsForLine(row, entries, index) {
  const target = index.byId.get(row.scryfallId).oracleId;
  const matches = row.set
    ? entries.filter((entry) => entry.scryfall_id === row.scryfallId && entry.finish === row.finish)
    : entries.filter((entry) => entry.oracle_id === target);
  const kinds = new Set(matches.map((entry) => `${entry.scryfall_id}|${entry.finish}`));
  if (!row.set && kinds.size > 1) {
    const options = [...new Set(matches.map(entryPrinting))];
    throw new ToolError(
      `${row.location}: ${row.name} is held in several printings: ${options.join('; ')}. Name one as (SET) NUMBER, with *F* for foil`,
    );
  }
  return matches;
}

// What a collection holds of a line's card, by printing and finish, e.g. "1x (TRK) 363 non-foil".
function heldNote(row, entries, index) {
  const oracleId = index.byId.get(row.scryfallId).oracleId;
  const counts = new Map();
  for (const entry of entries.filter((candidate) => candidate.oracle_id === oracleId)) {
    counts.set(entryPrinting(entry), (counts.get(entryPrinting(entry)) ?? 0) + entry.quantity);
  }
  return counts.size ? `; it holds ${[...counts].map(([label, copies]) => `${copies}x ${label}`).join(', ')}` : '';
}

// The copies the lines take from a collection's rows: [{ entry, quantity }]. Refuses, taking nothing,
// unless every line can be taken in full, saying which printings the collection holds instead.
function takesFor(rows, entries, index, { collection, verb }) {
  const left = new Map(entries.map((entry) => [entry.id, entry.quantity]));
  const takes = [];
  const problems = [];
  for (const row of rows) {
    let wanted = row.quantity;
    for (const entry of rowsForLine(row, entries, index)) {
      const quantity = Math.min(wanted, left.get(entry.id));
      if (!quantity) continue;
      takes.push({ entry, quantity });
      left.set(entry.id, left.get(entry.id) - quantity);
      wanted -= quantity;
      if (!wanted) break;
    }
    if (wanted) {
      const printing = row.set ? ` ${printingLabel(row)}` : '';
      problems.push(
        `${row.location}: ${collection.name} has ${row.quantity - wanted} of the ${row.quantity} ${row.name}${printing} to ${verb}${heldNote(row, entries, index)}`,
      );
    }
  }
  if (problems.length) throw new ToolError(problems.join('\n'));
  return takes;
}

const takenList = (takes, sign) =>
  takes.map(({ entry, quantity }) => `${sign}${quantity} ${entry.name} ${entryPrinting(entry)}`).join(', ');

async function removeCards(args, { db, user, now }) {
  const { rows, index } = await resolvedRows(db, args.cards);
  const { collection, decks } = await targetCollection(db, user.id, args.binder, { create: false, now });
  const entries = await entriesFor(db, user.id, collection.id);
  const takes = takesFor(rows, entries, index, { collection, verb: 'remove' });
  const events = takes.map(({ entry, quantity }) => ({
    name: entry.name,
    scryfallId: entry.scryfall_id,
    finish: entry.finish,
    change: -quantity,
  }));
  await saved(
    db,
    user.id,
    { collection, plan: planRemove(takes), events },
    { source: 'remove_cards', note: args.note, now },
  );
  const copies = takes.reduce((sum, take) => sum + take.quantity, 0);
  // A built deck's copies sit in its own binder, which targetCollection keeps remove_cards out of, so a
  // removal can't leave it short.
  const unbuilt = decks.filter(({ collectionId }) => !collectionId);
  return textResult([
    `Removed ${copiesOf(copies)} from ${collection.name}: ${takenList(takes, '-')}.`,
    ...deckLines(events, unbuilt),
  ]);
}

// Copies moved from one binder to another as one change: each keeps its printing, finish, proxy flag and
// stored ManaBox columns (condition, language, purchase price), and both binders change together or not at all.
async function moveCards(args, { db, user, now }) {
  if (args.from === args.to) throw new ToolError('from and to are the same binder');
  const { rows, index } = await resolvedRows(db, args.cards);
  const { collection: from, decks } = await targetCollection(db, user.id, args.from, {
    create: false,
    creatable: false,
    now,
  });
  const { collection: to } = await targetCollection(db, user.id, args.to, {
    create: args.create,
    isProtected: args.protected,
    now,
  });
  const takes = takesFor(rows, await entriesFor(db, user.id, from.id), index, { collection: from, verb: 'move' });
  const copies = takes.map(({ entry, quantity }) => ({
    name: entry.name,
    scryfallId: entry.scryfall_id,
    ...(entry.set_code === null ? {} : { set: entry.set_code, collectorNumber: entry.collector_number }),
    finish: entry.finish,
    quantity,
    isProxy: Boolean(entry.is_proxy),
    sourceRecord: entry.source_record,
    keepRecord: true,
  }));
  const event = ({ entry, quantity }, sign) => ({
    name: entry.name,
    scryfallId: entry.scryfall_id,
    finish: entry.finish,
    change: sign * quantity,
  });
  const removed = takes.map((take) => event(take, -1));
  const changes = [
    { collection: from, plan: planRemove(takes), events: removed },
    {
      collection: to,
      plan: planAdd(to.isNew ? [] : await entriesFor(db, user.id, to.id), copies),
      events: takes.map((take) => event(take, 1)),
    },
  ];
  if (!(await applyCollectionChanges(db, user.id, changes, { source: 'move_cards', note: args.note, now }))) {
    throw new ToolError(`${from.name} or ${to.name} changed while this was being saved; try again`);
  }
  const count = takes.reduce((sum, take) => sum + take.quantity, 0);
  const label = (collection) => {
    const notes = [collection.isNew && 'new', collection.protected && 'protected'].filter(Boolean);
    return notes.length ? ` (${notes.join(', ')})` : '';
  };
  // Decks are affected only when the copies move into or out of protection.
  const naming = Boolean(from.protected) === Boolean(to.protected) ? [] : deckLines(removed, decks);
  return textResult([
    `Moved ${copiesOf(count)} from ${from.name}${label(from)} to ${to.name}${label(to)}: ${takenList(takes, '')}.`,
    ...naming,
  ]);
}

// Net change per binder, card, printing and finish since the date, in collection:diff's shape. Each card's
// name carries its printing when the log recorded one (older entries may not), and plain carries the bare
// name, for matching decks.
function netChanges(events) {
  const byCollection = new Map();
  for (const event of events) {
    const { collection_name: collection, name, change } = event;
    const printing = event.scryfall_id
      ? ` ${printingLabel({ set: event.set_code, collectorNumber: event.collector_number, finish: event.finish })}`
      : '';
    const cards = byCollection.get(collection) ?? new Map();
    const key = `${normalizeName(name)}|${event.scryfall_id ?? ''}|${event.finish ?? ''}`;
    const card = cards.get(key) ?? { name: `${name}${printing}`, plain: name, change: 0 };
    card.change += change;
    cards.set(key, card);
    byCollection.set(collection, cards);
  }
  return [...byCollection]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([collection, cards]) => ({
      collection,
      status: 'changed',
      cards: [...cards.values()]
        .filter(({ change }) => change)
        .sort((first, second) => first.name.localeCompare(second.name)),
    }))
    .filter(({ cards }) => cards.length);
}

// Each change made (one tool call or upload), newest first.
function batchLines(events) {
  const batches = new Map();
  for (const event of events) {
    const batch = batches.get(event.batch_id) ?? { ...event, added: 0, removed: 0, collections: new Set() };
    if (event.change > 0) batch.added += event.change;
    else batch.removed -= event.change;
    batch.collections.add(event.collection_name);
    batches.set(event.batch_id, batch);
  }
  const newest = [...batches.values()].reverse();
  const lines = newest.slice(0, BATCHES_SHOWN).map((batch) => {
    const counts = [batch.added && `+${batch.added}`, batch.removed && `-${batch.removed}`].filter(Boolean).join(' ');
    const why = batch.note ? ` — ${batch.note}` : '';
    return `  ${batch.at.slice(0, 16).replace('T', ' ')} ${batch.source}, ${[...batch.collections].join(', ')}: ${counts}${why}`;
  });
  if (newest.length > BATCHES_SHOWN) lines.push(`  and ${newest.length - BATCHES_SHOWN} earlier changes`);
  return lines.length ? ['Changes made through MTG Assistant (UTC), newest first:', ...lines] : [];
}

async function collectionChanges(args, { db, user, now }) {
  const since = args.since ?? new Date(now - DEFAULT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [events, decks] = await Promise.all([
    collectionEvents(db, user.id, { since: `${since}T00:00:00.000Z`, collection: args.binder }),
    loadAllDecks(db, user.id),
  ]);
  const changes = netChanges(events);
  const naming = decksNaming(
    changes.map(({ cards }) => ({ cards: cards.map(({ plain }) => ({ name: plain })) })),
    decks.filter(({ deck }) => isActiveDeck(deck)),
  );
  return textResult(
    [...collectionDiffLines(since, changes, naming), ...batchLines(events)],
    ['Only changes made through MTG Assistant are logged; binders migrated from mtg-manager have no earlier history.'],
  );
}

const WRITES = { readOnlyHint: false, openWorldHint: false, idempotentHint: false };

export const COLLECTION_WRITE_TOOLS = [
  {
    name: 'add_cards',
    title: 'Add cards to a binder',
    description:
      'Add copies to one of the person’s binders from a short text list (Moxfield/Archidekt/Arena lines), after they say they’ve got the cards. To bring a whole binder over from another app, use import_binder. Every line must match a card; set and number pin the printing. create: true starts a new binder (protected: true protects it). Logged for collection_changes.',
    schema: z
      .object({
        binder: binderName,
        cards: cardList,
        create: z.boolean().default(false),
        protected: z
          .boolean()
          .default(false)
          .describe('With create: protect the new binder, so other decks never use its cards'),
        note,
      })
      .strict(),
    annotations: { ...WRITES, destructiveHint: false },
    handler: addCards,
  },
  {
    name: 'remove_cards',
    title: 'Remove cards from a binder',
    description:
      'Remove copies from one of the person’s binders (sold, traded, lost), from a short text list. A name alone works when the binder holds that card in one printing; otherwise give (SET) NUMBER and *F* for foil, with or without the name. Nothing is removed unless every line can be; the reply names each copy’s printing and finish. Logged for collection_changes.',
    schema: z.object({ binder: binderName, cards: cardList, note }).strict(),
    annotations: { ...WRITES, destructiveHint: true },
    handler: removeCards,
  },
  {
    name: 'move_cards',
    title: 'Move cards between binders',
    description:
      'Move copies from one of the person’s binders to another, from a short text list, when they say they’ve moved the physical cards (such as setting aside cards for a deck they’re still collecting). Each copy keeps its printing, finish, condition, language and purchase price. A name alone works when the source holds that card in one printing; otherwise give (SET) NUMBER and *F* for foil, with or without the name. create: true starts the destination (protected: true protects it). Nothing moves unless every line can. Not for built decks’ binders: use build_deck, teardown_deck or swap_deck. Logged for collection_changes.',
    schema: z
      .object({
        from: binderName,
        to: binderName,
        cards: cardList,
        create: z.boolean().default(false),
        protected: z
          .boolean()
          .default(false)
          .describe('With create: protect the new binder, so other decks never use its cards'),
        note,
      })
      .strict(),
    annotations: { ...WRITES, destructiveHint: false },
    handler: moveCards,
  },
  {
    name: 'collection_changes',
    title: 'Collection changes',
    description:
      'What changed in the person’s collection since a date (default 30 days): net copies per card, printing and finish per binder, the decks naming changed cards, and each change made, with its note.',
    schema: z
      .object({
        since: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('YYYY-MM-DD'),
        binder: binderName.optional(),
      })
      .strict(),
    handler: collectionChanges,
  },
];
