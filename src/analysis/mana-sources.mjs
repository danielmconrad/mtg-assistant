// What a card does for a deck's mana, read from its rules text: ramp that works on its own, one-shot
// mana, ramp that waits on something else, ramp that only works through a commander, and land searches
// that fill the hand rather than the battlefield. A card is ramp if it helps cast the commander on
// curve when it's the only ramp drawn. These are rough rules-text tests like ROLE_PATTERNS: a deck
// entry's `mana` field overrides them where they misread a card.
import { isLand } from '../core/card.mjs';
import { THEMES } from '../core/commander-themes.mjs';

export const MANA_KINDS = ['ramp', 'one-shot', 'conditional', 'commander', 'filtering'];
// A deck entry's `mana` field: one of the kinds, or none for a card that does nothing for mana.
export const MANA_OVERRIDES = [...MANA_KINDS, 'none'];

// Mana value 2 or less is early, 3–4 mid, 5 or more late.
export function speedOf(manaValue) {
  if (manaValue <= 2) return 'early';
  return manaValue <= 4 ? 'mid' : 'late';
}

const BASIC_TYPES = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G', wastes: 'C' };
const ADDS_MANA = /\badd (?:\{|one mana|two mana|three mana|x mana|mana|an amount|that much|an additional)/i;
const TREASURE = /\bcreate[^.]*\btreasure\b/i;
// Your own search, or one every player makes; not the land Path to Exile gives the creature's controller.
const LAND_SEARCH =
  /\b(?:search(?:es)? your library|each player (?:may )?searches? their library) for [^.]*?\b(?:lands?|plains|islands?|swamps?|mountains?|forests?)\b/i;
const LAND_ONTO_BATTLEFIELD = /\bput[^.]*\blands? cards?[^.]*onto the battlefield|\bput[^.]*\bonto the battlefield/i;
const EXTRA_LAND = /\bplay (?:an|two|up to \w+) additional lands?\b/i;
const LANDCYCLING = /\b(?:basic )?(?:land|plains|island|swamp|mountain|forest|desert|wastes)cycling\b/i;
const TO_HAND = /\binto your hand\b/i;
const TRIGGER = /^(when|whenever|at)\b/i;
const UNCONDITIONAL_TRIGGER = /^at the beginning of\b/i;
const ENTERS_TRIGGER = /^when [^,]*\benters\b/i;
const REPLACEMENT = /^if you would\b/i;
// An activated ability: a cost with no sentence in it, a colon, then the effect.
const ACTIVATED = /^([^:."]+):\s*(.*)$/;
// Costs that make an ability a mana source on its own: tapping, mana and the like, not sacrificing or
// discarding another card.
const SELF_CONTAINED_COST = /^(?:\{[^}]+\}|,|\s|[+−-]?(?:\d+|X)|tap an untapped [^,]+ you control)+$/i;
// An ability word ("Landfall — ") names a trigger without changing it.
const ABILITY_WORD = /^[A-Z][\w' ]+ — /;

// Each ability of a card on its own line, with reminder text and quoted granted abilities kept.
const abilities = (card) =>
  card.oracleText
    .split('\n')
    .map((line) =>
      line
        .replace(/\([^)]*\)/g, '')
        .trim()
        .replace(ABILITY_WORD, ''),
    )
    .filter(Boolean);

const sentences = (text) => text.split(/(?<=\.)\s+/);

// A land search that ends on the battlefield (ramp) or only in the hand (filtering), sentence by sentence.
function landSearch(text) {
  let filtering = false;
  for (const sentence of sentences(text)) {
    if (!LAND_SEARCH.test(sentence)) continue;
    if (LAND_ONTO_BATTLEFIELD.test(sentence)) return 'battlefield';
    if (TO_HAND.test(sentence)) filtering = true;
  }
  return filtering ? 'hand' : null;
}

// The colors a land search can find: the basic types it names, else any basic in the deck's colors.
function searchedColors(text, identity) {
  const named = Object.entries(BASIC_TYPES)
    .filter(([type]) => new RegExp(`\\b${type}s?\\b`, 'i').test(text))
    .map(([, color]) => color);
  return named.length ? named : identity;
}

// The condition a trigger or replacement waits on, as its opening clause: "whenever you gain life".
const conditionOf = (line) => line.split(',')[0].trim();

const PRIORITY = ['ramp', 'one-shot', 'conditional', 'filtering'];
const better = (current, next) =>
  current && PRIORITY.indexOf(current.kind) <= PRIORITY.indexOf(next.kind) ? current : next;

const isSpell = (card) =>
  /\b(?:Instant|Sorcery)\b/.test(card.frontType) || /\/\/ (?:Instant|Sorcery)/.test(card.typeLine);

// A line that makes mana or finds a land but isn't ramp on its own: filtering, or a role that waits
// on a replacement or trigger. Undefined when the line needs a closer look.
function waitingKind(line, makes, search) {
  if (!makes && !search) return LANDCYCLING.test(line) ? { kind: 'filtering' } : null;
  if (search === 'hand' && !makes) return { kind: 'filtering' };
  if (REPLACEMENT.test(line)) return { kind: 'conditional', condition: conditionOf(line) };
  if (!TRIGGER.test(line)) return undefined;
  if (UNCONDITIONAL_TRIGGER.test(line)) return { kind: 'ramp' };
  if (ENTERS_TRIGGER.test(line)) return { kind: search === 'battlefield' ? 'ramp' : 'one-shot' };
  return { kind: 'conditional', condition: conditionOf(line) };
}

// An activated mana ability: ramp when its cost is self-contained, else conditional on the cost.
function activatedKind(line, card) {
  const activated = line.match(ACTIVATED);
  if (!activated || line.startsWith('"')) return undefined;
  const cost = activated[1];
  if (!SELF_CONTAINED_COST.test(cost)) return { kind: 'conditional', condition: `costs ${cost.trim()}` };
  return { kind: 'ramp', dork: /\{T\}/.test(cost) && card.frontType.includes('Creature') };
}

// One ability's mana role, if it has one.
function abilityKind(line, card) {
  if (EXTRA_LAND.test(line)) return { kind: 'ramp' };
  const makes = ADDS_MANA.test(line) || TREASURE.test(line);
  const search = landSearch(line);
  const waiting = waitingKind(line, makes, search);
  if (waiting !== undefined) return waiting;
  const activated = activatedKind(line, card);
  if (activated) return activated;
  // A granted ability ("Creatures you control have "{T}: Add …"") or a static effect.
  if (/"[^"]*\badd\b[^"]*"/i.test(line) && !TREASURE.test(line)) {
    return { kind: 'ramp', dork: /creatures?/i.test(line) };
  }
  if (search === 'battlefield' || !isSpell(card)) return { kind: 'ramp' };
  return { kind: 'one-shot' };
}

// What a commander's mana abilities wait on: each trigger's condition ("Whenever you gain life") or
// activated ability's cost. A card feeding one of these is the commander's ramp; a card feeding some
// other theme the commander cares about isn't.
function manaNeeds(commander) {
  return abilities(commander)
    .filter((line) => ADDS_MANA.test(line) || TREASURE.test(line))
    .map((line) => {
      if (TRIGGER.test(line) || REPLACEMENT.test(line)) return conditionOf(line);
      const activated = line.match(ACTIVATED);
      return activated && !line.startsWith('"') ? activated[1] : null;
    })
    .filter(Boolean);
}

// The commanders a card feeds through what their mana abilities wait on.
function feedsManaCommander(card, commanders) {
  return commanders.find((commander) =>
    manaNeeds(commander).some((need) => THEMES.some((theme) => theme.cares.test(need) && theme.feeds(card))),
  );
}

// The card's mana role, or null for a card that does nothing for mana (lands included, since they're
// counted as lands). commanders are card objects; identity is the deck's colors.
export function manaSource(card, { commanders = [], identity = ['W', 'U', 'B', 'R', 'G'] } = {}) {
  if (isLand(card)) return null;
  const found = abilities(card).reduce((best, line) => {
    const kind = abilityKind(line, card);
    return kind ? better(best, kind) : best;
  }, null);
  const base = { speed: speedOf(card.manaValue), dork: false, landRamp: false, condition: null, via: null };
  if (!found) {
    const commander = feedsManaCommander(card, commanders);
    return commander ? { ...base, kind: 'commander', colors: [], via: commander.name } : null;
  }
  const search = landSearch(card.oracleText) === 'battlefield';
  return {
    ...base,
    kind: found.kind,
    dork: Boolean(found.dork),
    landRamp: found.kind === 'ramp' && search,
    condition: found.condition ?? null,
    colors: manaColors(card, search, identity),
  };
}

// The colors a source makes for the deck: Scryfall's produced mana, else what a land search finds, else
// any of the deck's colors (Treasure), clipped to the deck's colors and colorless.
function manaColors(card, search, identity) {
  const fallback = search ? searchedColors(card.oracleText, identity) : identity;
  const colors = card.producedMana.length ? card.producedMana : fallback;
  return colors.filter((color) => color === 'C' || identity.includes(color));
}

// A deck entry's mana role: its `mana` override when set (none means no role), else the rules text.
export function entryManaSource(entry, card, context) {
  if (!entry.mana) return manaSource(card, context);
  if (entry.mana === 'none') return null;
  return {
    ...(manaSource(card, context) ?? { colors: context.identity ?? [], dork: false, landRamp: false }),
    kind: entry.mana,
    speed: speedOf(card.manaValue),
    condition: null,
    via: entry.mana === 'commander' ? (context.commanders?.[0]?.name ?? null) : null,
    overridden: true,
  };
}
