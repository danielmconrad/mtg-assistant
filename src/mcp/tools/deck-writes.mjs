// draft_deck and update_deck: mtg-manager's deck:new, deck:swap and hand edits to deck.yaml, as
// structured changes. Every save validates against schemas/deck.schema.json and records
// lowest_legal_bracket from the cards, removing plays_like_bracket when the card list changed, as
// deck:files did. A save is refused if the deck changed since it was read.
import { z } from 'zod';
import { normalizeName } from '../../core/card.mjs';
import {
  applyUpgrades,
  newDeck,
  parseDeck,
  serializeDeck,
  validateDeck,
  withMainboardSwaps,
} from '../../core/deck.mjs';
import { FORMAT_NAMES } from '../../core/formats.mjs';
import { matchesGlob } from '../../core/glob.mjs';
import { lowestLegalBracket } from '../../core/rules.mjs';
import { cardIndexFor, loadCardRows, nameSuggester } from '../../storage/cards.mjs';
import { listCollections } from '../../storage/collections.mjs';
import { insertDeck, loadDeck, saveDeck } from '../../storage/decks.mjs';
import { namesIn, slug } from './decks.mjs';
import { ToolError, textResult } from './shared.mjs';

const MAX_OPS = 200;
const cardName = z.string().min(1).max(200);
const text = z.string().min(1).max(4000);
const quantity = z.number().int().min(1).max(10000);
const role = z
  .string()
  .min(1)
  .max(100)
  .describe('land, ramp, draw, removal, wipe, protection, wincon or synergy; comma-separate several');
const money = z.object({ amount: z.number().min(0).max(1_000_000), currency: z.enum(['USD', 'EUR']) }).strict();
const bracket = z.number().int().min(1).max(5);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe('YYYY-MM-DD; today when left out');

// Fields set may change. lowest_legal_bracket is written from the cards, and a deck's own binder and
// status built belong to the physical-deck tools. collection_source is kept beside the doc, as binder ids.
const SETTABLE_FIELDS = [
  'name',
  'format',
  'status',
  'primer',
  'notes',
  'power_notes',
  'target_bracket',
  'plays_like_bracket',
  'budget',
  'max_card_price',
  'role_targets',
  'allow_proxies',
  'unlimited_basics',
  'collection_source',
  'engine',
  'key_cards',
  'table',
];
const roleTarget = z.object({
  min: z.number().int().min(0).max(200),
  max: z.number().int().min(0).max(200).optional(),
});
const fieldValue = z.union([
  z.string().max(20000),
  z.number(),
  z.boolean(),
  z.null(),
  money,
  z.array(z.string().min(1).max(200)).max(20),
  z.array(z.object({ name: cardName, why: z.string().min(1).max(500) }).strict()).max(40),
  z.record(z.string().max(20), roleTarget.strict()),
]);

const operation = z.discriminatedUnion('op', [
  z
    .object({ op: z.literal('add'), name: cardName, quantity: quantity.default(1), role: role.optional() })
    .strict()
    .describe('Add copies to the mainboard (to an entry already there, or as a new one)'),
  z
    .object({
      op: z.literal('remove'),
      name: cardName,
      quantity: quantity.optional().describe('All copies when left out'),
      reason: text.optional().describe('Why it left; recorded as its considered reason'),
    })
    .strict(),
  z
    .object({
      op: z.literal('swap'),
      out: cardName,
      in: cardName,
      reason: text,
      role: role.optional().describe('The in card’s roles; the out card’s when left out'),
    })
    .strict()
    .describe('Swap one copy, as deck:swap: the in card takes role (else the out card’s), and history records it'),
  z.object({ op: z.literal('set_role'), name: cardName, role: role.nullable() }).strict(),
  z.object({ op: z.literal('set_commanders'), names: z.array(cardName).max(2) }).strict(),
  z.object({ op: z.literal('consider'), name: cardName, reason: text }).strict(),
  z.object({ op: z.literal('unconsider'), name: cardName }).strict(),
  z
    .object({
      op: z.literal('add_upgrade'),
      add: cardName,
      cut: cardName,
      reason: text,
      role: role.optional().describe('The add’s roles; the cut’s when left out'),
      add_quantity: quantity.default(1),
      cut_quantity: quantity.default(1),
    })
    .strict(),
  z.object({ op: z.literal('remove_upgrade'), add: cardName }).strict(),
  z.object({ op: z.literal('add_history'), changes: text, notes: text.optional(), date }).strict(),
  z.object({ op: z.literal('add_playtest'), notes: text, changes: text.optional(), date }).strict(),
  z
    .object({ op: z.literal('set'), field: z.enum(SETTABLE_FIELDS), value: fieldValue })
    .strict()
    .describe('Set a deck field; null removes an optional one'),
]);

// collection_source names the binders a deck reads its cards from: binder names, where * matches any part
// of a name (precons/*). They're saved as the ids of the binders they name now, so renaming a binder changes
// no deck, and a binder made later joins only when the deck's sources are set again. Globs become regexes,
// and stacked ** turn into nested repeats that can backtrack badly, so a pattern may hold only a few
// wildcards. One that doesn't compile, or that names no binder, is refused.
const MAX_GLOB_STARS = 4;
export async function sourceBinderIds(db, userId, patterns) {
  const binders = await listCollections(db, userId);
  const ids = new Set();
  for (const pattern of patterns) {
    if ((pattern.match(/\*/g) ?? []).length > MAX_GLOB_STARS) {
      throw new ToolError(`collection_source: ${pattern} has more than ${MAX_GLOB_STARS} * wildcards`);
    }
    let matched;
    try {
      matched = binders.filter((binder) => binder.name === pattern || matchesGlob(binder.name, pattern));
    } catch {
      throw new ToolError(`collection_source: ${pattern} is not a valid pattern`);
    }
    if (!matched.length) throw new ToolError(`collection_source: no binder is named ${pattern}`);
    for (const binder of matched) ids.add(binder.id);
  }
  return [...ids];
}

// The sources a deck ends with after ops: the ids collection_source names, null when set to null (every
// binder), and current when no op sets it.
async function sourcesAfter(db, userId, ops, current) {
  let ids = current;
  for (const op of ops.filter((candidate) => candidate.op === 'set' && candidate.field === 'collection_source')) {
    if (op.value !== null && !Array.isArray(op.value)) {
      throw new ToolError('set: collection_source is a list of binder names, or null for every binder');
    }
    ids = op.value === null ? null : await sourceBinderIds(db, userId, op.value);
  }
  return ids;
}

const sameName = (first, second) => normalizeName(first) === normalizeName(second);
const findEntry = (entries, name) => entries.find((entry) => sameName(entry.name, name));
const today = (now) => new Date(now).toISOString().slice(0, 10);

// The names an operation brings into the deck, which must be real cards.
const NEW_NAMES = {
  add: (op) => [op.name],
  swap: (op) => [op.in],
  set_commanders: (op) => op.names,
  consider: (op) => [op.name],
  add_upgrade: (op) => [op.add, op.cut],
  set: (op) => (op.field === 'key_cards' && Array.isArray(op.value) ? op.value.map((key) => key.name) : []),
};

// Each name as the card data spells it. Unknown names are refused, with suggestions.
async function canonicalNames(db, names) {
  const unique = [...new Set(names)];
  if (!unique.length) return new Map();
  const { index } = await cardIndexFor(db, await loadCardRows(db, { names: unique }));
  const canonical = new Map();
  const problems = [];
  for (const name of unique) {
    const { card, problem } = index.lookup({ name });
    if (card) canonical.set(name, card.name);
    else problems.push({ name, problem });
  }
  if (!problems.length) return canonical;
  const suggest = await nameSuggester(db);
  throw new ToolError(
    problems
      .map(({ name, problem }) => {
        if (/ambiguous/.test(problem)) return `${name}: more than one card has that name`;
        const suggestions = suggest(name);
        return suggestions.length
          ? `${name}: no card by that name; did you mean ${suggestions.join(', ')}?`
          : `${name}: no card by that name; check the spelling`;
      })
      .join('\n'),
  );
}

function setConsidered(deck, name, reason) {
  deck.considered = (deck.considered ?? []).filter((entry) => !sameName(entry.name, name));
  if (reason) deck.considered.push({ name, reason });
}

function mainboardEntry(deck, name) {
  const entry = findEntry(deck.mainboard, name);
  if (!entry) throw new ToolError(`The mainboard has no ${name}`);
  return entry;
}

// Each operation changes the deck in place and returns it (a swap returns a fresh one). named(name)
// gives a new card's spelling from the card data.
const OPERATIONS = {
  add(deck, op, { named }) {
    const name = named(op.name);
    const entry = findEntry(deck.mainboard, name);
    if (entry) {
      entry.quantity += op.quantity;
      if (op.role) entry.role = op.role;
    } else {
      deck.mainboard.push({ name, quantity: op.quantity, ...(op.role ? { role: op.role } : {}) });
    }
    setConsidered(deck, name);
    return deck;
  },
  remove(deck, op) {
    const entry = mainboardEntry(deck, op.name);
    if (op.quantity === undefined || op.quantity >= entry.quantity) {
      deck.mainboard = deck.mainboard.filter((candidate) => candidate !== entry);
    } else {
      entry.quantity -= op.quantity;
    }
    if (op.reason) setConsidered(deck, entry.name, op.reason);
    return deck;
  },
  swap(deck, op, { named, now }) {
    mainboardEntry(deck, op.out);
    const swap = { out: op.out, in: named(op.in), ...(op.role ? { role: op.role } : {}) };
    return withMainboardSwaps(serializeDeck(deck), [swap], { date: today(now), reasons: [op.reason] }).deck;
  },
  set_role(deck, op) {
    const entry = mainboardEntry(deck, op.name);
    if (op.role === null) delete entry.role;
    else entry.role = op.role;
    return deck;
  },
  set_commanders(deck, op, { named }) {
    deck.commanders = op.names.map((name) => ({ name: named(name), quantity: 1 }));
    return deck;
  },
  consider(deck, op, { named }) {
    setConsidered(deck, named(op.name), op.reason);
    return deck;
  },
  unconsider(deck, op) {
    if (!findEntry(deck.considered ?? [], op.name)) throw new ToolError(`considered has no ${op.name}`);
    setConsidered(deck, op.name);
    return deck;
  },
  add_upgrade(deck, op, { named }) {
    const add = { name: named(op.add), quantity: op.add_quantity, ...(op.role ? { role: op.role } : {}) };
    const cut = { name: named(op.cut), quantity: op.cut_quantity };
    deck.upgrades = [...(deck.upgrades ?? []), { add, cut, reason: op.reason }];
    return deck;
  },
  remove_upgrade(deck, op) {
    const kept = (deck.upgrades ?? []).filter((upgrade) => !sameName(upgrade.add.name, op.add));
    if (kept.length === (deck.upgrades ?? []).length) throw new ToolError(`No upgrade adds ${op.add}`);
    deck.upgrades = kept;
    return deck;
  },
  add_history(deck, op, { now }) {
    const entry = { date: op.date ?? today(now), changes: op.changes, ...(op.notes ? { notes: op.notes } : {}) };
    deck.history = [...(deck.history ?? []), entry];
    return deck;
  },
  add_playtest(deck, op, { now }) {
    const entry = { date: op.date ?? today(now), notes: op.notes, ...(op.changes ? { changes: op.changes } : {}) };
    deck.playtests = [...(deck.playtests ?? []), entry];
    return deck;
  },
  set(deck, op, { named }) {
    if (op.field === 'status' && op.value === 'built') {
      throw new ToolError('A deck becomes built when build_deck moves its physical cards into a deck binder');
    }
    if (op.field === 'collection_source') return deck;
    if (op.value === null) delete deck[op.field];
    else if (op.field === 'key_cards' && Array.isArray(op.value)) {
      deck.key_cards = op.value.map(({ name, why }) => ({ name: named(name), why }));
    } else deck[op.field] = op.value;
    return deck;
  },
};

const applyOperation = (deck, op, { names, now }) =>
  OPERATIONS[op.op](deck, op, { named: (name) => names.get(name) ?? name, now });

// The card list as a comparable string: which cards, how many, commanders apart.
const cardList = (deck) =>
  [
    ...deck.commanders.map((entry) => `commander:${normalizeName(entry.name)}:${entry.quantity}`),
    ...deck.mainboard.map((entry) => `${normalizeName(entry.name)}:${entry.quantity}`),
  ]
    .sort()
    .join('\n');

function checked(deck, deckSlug) {
  try {
    validateDeck(deck, deckSlug);
    applyUpgrades(deck);
  } catch (error) {
    throw new ToolError(error.message);
  }
  return deck;
}

// Records lowest_legal_bracket from the cards (casual decks have none) and removes a plays_like_bracket
// judged for an older card list, unless this change set it. Returns the notes for the reply.
export async function recordBrackets(db, deck, { listChanged, judged }) {
  const { index } = await cardIndexFor(db, await loadCardRows(db, { names: namesIn(deck) }));
  const bracket = lowestLegalBracket(deck, index);
  const notes = [];
  if (bracket === undefined) delete deck.lowest_legal_bracket;
  else if (deck.lowest_legal_bracket !== bracket) {
    deck.lowest_legal_bracket = bracket;
    notes.push(`lowest_legal_bracket is now ${bracket}`);
  }
  if (listChanged && !judged && deck.plays_like_bracket !== undefined) {
    delete deck.plays_like_bracket;
    notes.push('removed plays_like_bracket because the card list changed; judge it again');
  }
  return notes;
}

const copies = (entries) => entries.reduce((sum, entry) => sum + entry.quantity, 0);
const sizeLine = (deck) =>
  `${copies(deck.commanders) + copies(deck.mainboard)} cards: ${copies(deck.commanders)} commanders, ${copies(deck.mainboard)} mainboard.`;

async function applyOperations(db, deck, ops, now) {
  const names = await canonicalNames(
    db,
    ops.flatMap((op) => NEW_NAMES[op.op]?.(op) ?? []),
  );
  let updated = structuredClone(deck);
  for (const op of ops) {
    try {
      updated = applyOperation(updated, op, { names, now });
    } catch (error) {
      // A swap's YAML edit throws plain Errors for problems with the request.
      throw new ToolError(`${op.op}: ${error.message}`);
    }
  }
  return updated;
}

export const draftSchema = z
  .object({
    slug: slug.describe('A new slug: lowercase words joined by hyphens, e.g. kwia-lotus-engine'),
    name: z.string().min(1).max(200).optional().describe('Titled from the slug when left out'),
    format: z.enum(FORMAT_NAMES).default('commander'),
    commanders: z.array(cardName).max(2).default([]),
    primer: text.optional().describe('How the deck wins, in a sentence or two'),
    target_bracket: bracket.optional().describe('Commander bracket, 1 to 5'),
    budget: money.optional().describe('What the cards still to buy may cost in all'),
    max_card_price: money.optional().describe('The most any one card may cost'),
    allow_proxies: z.boolean().default(false).describe('Proxies count as owned copies'),
    unlimited_basics: z.boolean().default(false).describe('The person has basics their collection doesn’t list'),
    collection_source: z
      .array(z.string().min(1).max(200))
      .min(1)
      .max(20)
      .optional()
      .describe(
        'Only these binders supply cards: binder names, with * for any part of a name (e.g. precons/*), saved as the binders they name now',
      ),
    mainboard: z
      .array(z.object({ name: cardName, quantity: quantity.default(1), role: role.optional() }).strict())
      .max(150)
      .default([]),
  })
  .strict();

// Creates the deck and returns the reply's lines. import_deck creates decks through it too, and saves a
// deck binder as a built deck whose cards are that binder (builtInto, the binder's id).
export async function draftDeckLines(args, { db, user, now }, { builtInto } = {}) {
  const sourceIds = args.collection_source ? await sourceBinderIds(db, user.id, args.collection_source) : null;
  const names = await canonicalNames(db, [...args.commanders, ...args.mainboard.map((entry) => entry.name)]);
  let deck;
  try {
    deck = newDeck(args.slug, {
      format: args.format,
      commanderNames: args.commanders.map((name) => names.get(name)),
      name: args.name,
      allowProxies: args.allow_proxies,
      unlimitedBasics: args.unlimited_basics,
      header: {
        primer: args.primer,
        target_bracket: args.target_bracket,
        budget: args.budget,
        max_card_price: args.max_card_price,
      },
    });
  } catch (error) {
    throw new ToolError(error.message.replace('--commander "<name>" (repeat it for a partner pair)', 'commanders'));
  }
  for (const entry of args.mainboard) deck = applyOperation(deck, { op: 'add', ...entry }, { names, now });
  if (builtInto) deck = { ...deck, status: 'built' };
  checked(deck, args.slug);
  const notes = await recordBrackets(db, deck, { listChanged: false, judged: false });
  if (!(await insertDeck(db, user.id, args.slug, deck, now, { collectionId: builtInto ?? null, sourceIds }))) {
    throw new ToolError(`A deck named ${args.slug} already exists; update_deck changes it`);
  }
  return [`Created ${args.slug} (${deck.format}, ${deck.status}). ${sizeLine(deck)}`, ...notes];
}

const draftDeck = async (args, ctx) => textResult(await draftDeckLines(args, ctx));

const updateSchema = z
  .object({
    slug,
    ops: z.array(operation).min(1).max(MAX_OPS).describe('Changes, applied in order; all are saved or none'),
  })
  .strict();

// Changes the deck and returns the reply's lines. import_deck merges and replaces decks through it too.
export async function updateDeckLines(args, { db, user, now }) {
  const loaded = await loadDeck(db, user.id, args.slug);
  if (!loaded) throw new ToolError(`No deck named ${args.slug}; list_decks shows yours`);
  const sourceIds = await sourcesAfter(db, user.id, args.ops, loaded.sourceIds);
  const deck = checked(await applyOperations(db, loaded.deck, args.ops, now), args.slug);
  const listChanged = cardList(deck) !== cardList(loaded.deck);
  if (listChanged && loaded.collectionId) {
    throw new ToolError(
      `${args.slug} is built: its cards are in its deck binder. Change its cards only when the physical cards change`,
    );
  }
  const judged = args.ops.some((op) => op.op === 'set' && op.field === 'plays_like_bracket');
  const notes = await recordBrackets(db, deck, { listChanged, judged });
  // Reparsing proves the saved document is what a later load reads back.
  parseDeck(serializeDeck(deck), args.slug);
  if (!(await saveDeck(db, user.id, args.slug, deck, { updatedAt: loaded.updatedAt, sourceIds, now }))) {
    throw new ToolError(`${args.slug} changed while this was being saved; read it again and redo the changes`);
  }
  const count = args.ops.length;
  return [`Saved ${args.slug}: ${count} change${count === 1 ? '' : 's'}. ${sizeLine(deck)}`, ...notes];
}

const updateDeck = async (args, ctx) => textResult(await updateDeckLines(args, ctx));

const WRITES = { readOnlyHint: false, openWorldHint: false };

export const DECK_WRITE_TOOLS = [
  {
    name: 'draft_deck',
    title: 'Draft a deck',
    description:
      'Start a new draft deck from the brief: format, commanders, target bracket, budget, price cap, ownership policies, primer, and optionally its first mainboard cards with roles. Card names are checked against the card data.',
    schema: draftSchema,
    annotations: { ...WRITES, destructiveHint: false, idempotentHint: false },
    handler: draftDeck,
  },
  {
    name: 'update_deck',
    title: 'Edit a deck',
    description:
      'Change a deck with a list of operations, all saved together or not at all: add, remove (with an optional considered reason), swap (recorded in history), set_role, set_commanders, consider, unconsider, add_upgrade, remove_upgrade (swap and add_upgrade take the in card’s role, defaulting to the out card’s), add_history, add_playtest, and set for fields such as primer, notes, power_notes, plays_like_bracket, budget, role_targets, and the deck profile: engine (tags for what the plan runs on), key_cards ([{ name, why }]) and table (multiplayer or 1v1). Built decks keep their card list. lowest_legal_bracket is recorded on every save.',
    schema: updateSchema,
    annotations: { ...WRITES, destructiveHint: true, idempotentHint: false },
    handler: updateDeck,
  },
];
