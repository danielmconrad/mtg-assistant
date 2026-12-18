// How a card gets its controller more cards, read from rules text. The Command Zone's 2025 template counts
// card advantage as two or more cards from one card; EDHREC's card-advantage guide names engines, burst
// draw, impulse draw and wheels; cantrips only replace themselves, and scry, surveil and looking at the
// top are selection. Rough rules-text tests like ROLE_PATTERNS: leads to read, not verdicts.

export const FLOW_KINDS = ['engine', 'burst', 'impulse', 'wheel', 'cantrip', 'selection'];
export const CARD_ADVANTAGE = ['engine', 'burst', 'impulse', 'wheel'];

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
// "Draw two cards", "you draw a card", "draws X cards", "draw cards equal to".
const DRAW = /\bdraws? (a|an|one|two|three|four|five|six|seven|x|that many|cards equal to)\b(?: cards?)?/i;
const OTHERS_DRAW =
  /\b(?:target opponent|each opponent|an opponent|that player|each player|target player)\b[^.]*\bdraws?\b/i;
const ADDITIONAL = /\bdraws? an additional card\b/i;
const IMPULSE =
  /\bexile the top [^.]*\bof your library\b[^.]*(?:\.|,)?[^.]*\byou may (?:play|cast)\b|\bexile the top [^.]*\bof your library\b[^.]*\buntil\b/i;
const TOP_OF_LIBRARY = /\b(?:cast|play) [^.]*\bfrom the top of your library\b/i;
const WHEEL = /\bdiscards? (?:their|your|his or her) hand\b[^.]*\bdraws? seven\b|\bthen draws? seven cards\b/i;
const SELECTION = /\bscry \d|\bsurveil \d|\blook at the top\b/i;
const CLUE = /\binvestigate\b|\bcreate[^.]*\bclue\b/i;
const TRIGGER = /^(?:when|whenever|at)\b/i;
const ENTERS = /^when [^,]*\benters\b/i;
const ACTIVATED = /^([^:."]+):/;
const ABILITY_WORD = /^[A-Z][\w' ]+ — /;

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

const isSpell = (card) => /\b(?:Instant|Sorcery)\b/.test(card.frontType);

// How many cards a draw gives: a number, or 2 for X and "that many".
function drawCount(line) {
  const match = line.match(DRAW);
  if (!match) return 0;
  return NUMBERS[match[1].toLowerCase()] ?? 2;
}

// Kinds that need no count: wheels, impulse draw, and engines that dig from the library's top.
function shapeKind(line) {
  if (WHEEL.test(line)) return 'wheel';
  if (IMPULSE.test(line)) return 'impulse';
  if (TOP_OF_LIBRARY.test(line) || ADDITIONAL.test(line)) return 'engine';
  return null;
}

// Cards the controller draws from a line: drawn by them (not only an opponent), or a Clue's one.
function ownDraws(line) {
  const yours = DRAW.test(line) && !(OTHERS_DRAW.test(line) && !/\byou\b/i.test(line));
  if (yours) return drawCount(line);
  return CLUE.test(line) ? 1 : 0;
}

// An activated draw repeats (an engine) unless it sacrifices its card.
function activatedKind(cost, count) {
  if (!/\bsacrifice (?:this|~)/i.test(cost)) return 'engine';
  return count >= 2 ? 'burst' : 'cantrip';
}

// One ability's kind, or null.
function lineKind(line, card) {
  const shape = shapeKind(line);
  if (shape) return shape;
  const count = ownDraws(line);
  if (!count) return SELECTION.test(line) ? 'selection' : null;
  const activated = line.match(ACTIVATED);
  if (activated && !line.startsWith('"')) return activatedKind(activated[1], count);
  if (TRIGGER.test(line) && !ENTERS.test(line)) return 'engine';
  if (count >= 2) return 'burst';
  return isSpell(card) || ENTERS.test(line) ? 'cantrip' : 'engine';
}

const rank = (kind) => FLOW_KINDS.indexOf(kind);

// The card's best way of getting cards, or null.
export function cardFlow(card) {
  let best = null;
  for (const line of abilities(card)) {
    const kind = lineKind(line, card);
    if (kind && (best === null || rank(kind) < rank(best))) best = kind;
  }
  return best;
}

export const isCardAdvantage = (kind) => CARD_ADVANTAGE.includes(kind);
