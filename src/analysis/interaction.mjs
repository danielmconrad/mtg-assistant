// What a card can answer, read from rules text: the permanent types (or spells, or graveyards) a
// targeted answer reaches, whether a wipe spares its controller, and how fast and cheap it is. The
// Command Zone's 2025 template counts targeted disruption (removal, counterspells, bounce, graveyard hate)
// and mass disruption; EDHREC notes most of Commander's most-played cards are artifacts and enchantments
// and suggests at least two or three answers to them. Rough rules-text tests: leads to read.

export const ANSWER_TYPES = ['creature', 'artifact', 'enchantment', 'planeswalker', 'land', 'spell', 'graveyard'];
const PERMANENT_TYPES = ['creature', 'artifact', 'enchantment', 'planeswalker', 'land'];

const TARGETED = [
  /\b(?:destroy|exile) (?:up to (?:one|two|three) )?(?:other )?(?:another )?targets? ([^.]*)/i,
  /\breturn (?:up to (?:one|two) )?target ([^.]*?) to (?:its|their) owner(?:'s|s'|s)? hands?/i,
  /\bput target ([^.]*?) on (?:the )?(?:top|bottom) of its owner's library/i,
  /\b(?:gains? )?control of target ([^.]*)/i,
  /\btarget ([^.]*?) gets -\d+\/-\d+|\btarget ([^.]*?) gets -x\/-x/i,
  /\bfights? (?:up to one )?(?:another )?target ([^.]*)/i,
  /\b(?:target player|each opponent|target opponent) sacrifices (?:an?|one|two) ([^.]*)/i,
];
const DAMAGE = /\bdeals? (?:\d+|x|that much) damage to (any target|target [^.]*)/i;
const COUNTER = /\bcounter target ([^.]*?)spell/i;
const GRAVEYARD =
  /\bexile (?:target card from a graveyard|all cards from (?:all graveyards|target player's graveyard)|target player's graveyard|all graveyards|each opponent's graveyard|up to \w+ target cards? from (?:a|graveyards|a single graveyard))|\bexile target card from a graveyard/i;
const WIPE = [
  /\b(?:destroy|exile) (?:all|each) ([^.]*)/i,
  /\bdeals? (?:\d+|x) damage to each ([^.]*)/i,
  /\ball ([^.]*?) get -\d+\/-\d+|\ball ([^.]*?) get -x\/-x/i,
  /\breturn all ([^.]*?) to (?:their|its) owner(?:'s|s'|s)? hands?/i,
  /\beach (?:player|opponent) sacrifices (?:all|each) ([^.]*)/i,
];
const ONE_SIDED = /\byou don't control|\byour opponents control|\ban opponent controls|\bopponents? control/i;

// The types an object phrase ("creature or planeswalker", "nonland permanent") covers.
function typesIn(phrase) {
  const text = phrase.toLowerCase();
  if (/\bany target\b/.test(text)) return ['creature', 'planeswalker'];
  if (/\bnonland permanents?\b/.test(text)) return PERMANENT_TYPES.filter((type) => type !== 'land');
  if (/\bpermanents?\b/.test(text)) return PERMANENT_TYPES;
  return PERMANENT_TYPES.filter(
    (type) => new RegExp(`\\b${type}s?\\b`).test(text) && !new RegExp(`\\bnon${type}`).test(text),
  );
}

const abilities = (card) =>
  card.oracleText
    .split('\n')
    .map((line) => line.replace(/\([^)]*\)/g, '').trim())
    .filter(Boolean);

function targetedTypes(line) {
  const types = new Set();
  for (const pattern of TARGETED) {
    const match = line.match(pattern);
    if (match) for (const type of typesIn(match[1] ?? match[2] ?? '')) types.add(type);
  }
  const damage = line.match(DAMAGE);
  if (damage) for (const type of typesIn(damage[1])) types.add(type);
  if (COUNTER.test(line)) types.add('spell');
  if (GRAVEYARD.test(line)) types.add('graveyard');
  return types;
}

function wipeOf(line) {
  for (const pattern of WIPE) {
    const match = line.match(pattern);
    if (!match) continue;
    const phrase = match[1] ?? match[2] ?? '';
    const types = typesIn(phrase);
    if (types.length) return { types, oneSided: ONE_SIDED.test(phrase) || ONE_SIDED.test(line) };
  }
  return null;
}

// Instant speed: an instant, flash, or an activated ability that isn't sorcery-speed only.
function instantSpeed(card, lines) {
  if (card.frontType.includes('Instant') || card.keywords.includes('Flash')) return true;
  return lines.some(
    (line) => /^[^:."]+:/.test(line) && targetedTypes(line).size && !/activate only as a sorcery/i.test(line),
  );
}

// What a card answers, or null when it answers nothing.
export function interactionOf(card) {
  const lines = abilities(card);
  const targets = new Set();
  const wiped = new Set();
  let oneSided = false;
  // A modal card spreads its wipes over several lines (Austere Command), so they're merged.
  for (const line of lines) {
    for (const type of targetedTypes(line)) targets.add(type);
    const wipe = wipeOf(line);
    if (wipe) {
      for (const type of wipe.types) wiped.add(type);
      oneSided ||= wipe.oneSided;
    }
  }
  if (!targets.size && !wiped.size) return null;
  return {
    targets: ANSWER_TYPES.filter((type) => targets.has(type)),
    wipe: wiped.size ? { types: PERMANENT_TYPES.filter((type) => wiped.has(type)), oneSided } : null,
    instant: instantSpeed(card, lines),
    cheap: card.manaValue <= 2,
  };
}
