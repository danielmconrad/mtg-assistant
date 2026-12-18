// How often a deck can cast its commander by each turn without the commander's own help: a seeded
// simulation of opening hands and early turns with lands and the ramp that works on its own. It follows
// Frank Karsten's Commander models ("What's an Optimal Mana Curve and Land/Ramp Count for Commander?" and
// "How Many Sources Do You Need to Consistently Cast Your Spells? A 2022 Update", 2022): a free first
// mulligan and a draw on turn one in multiplayer (Comprehensive Rules 103.4c and 800.7), keeping hands
// with three to five lands first and two to five after. Draw spells, one-shot mana and opponents are
// left out, so the numbers describe the mana base and ramp, not a whole game.

export const DEFAULT_GAMES = 2000;
export const MAX_TURN = 10;
const SEED = 0x9e3779b9;
const MULTIPLAYER_HAND = 7;

// xorshift32: small, fast and deterministic, so a deck's numbers repeat between calls and tests.
function random(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

function shuffle(cards, next) {
  const deck = [...cards];
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const other = Math.floor(next() * (index + 1));
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  return deck;
}

const landsIn = (hand) => hand.filter((card) => card.type === 'land').length;

// Put count cards on the bottom, aiming for three lands: lands first when there are more than three,
// then the most expensive spells.
function bottom(hand, count) {
  const kept = [...hand];
  for (let step = 0; step < count; step += 1) {
    const lands = landsIn(kept);
    const spells = kept.filter((card) => card.type !== 'land').sort((first, second) => second.cost - first.cost);
    const drop = lands > 3 || !spells.length ? kept.find((card) => card.type === 'land') : spells[0];
    kept.splice(kept.indexOf(drop), 1);
  }
  return kept;
}

// The kept hand and the library left after mulligans. In multiplayer the first mulligan is free.
function openingHand(cards, next, { multiplayer }) {
  const keepRanges = multiplayer
    ? [
        [3, 5],
        [2, 5],
        [2, 4],
        [2, 4],
      ]
    : [
        [2, 5],
        [2, 4],
        [2, 4],
      ];
  for (let attempt = 0; ; attempt += 1) {
    const library = shuffle(cards, next);
    const bottoms = Math.max(0, attempt - (multiplayer ? 1 : 0));
    const hand = bottom(library.slice(0, MULTIPLAYER_HAND), bottoms);
    const range = keepRanges[attempt];
    const lands = landsIn(hand);
    if (!range || (lands >= range[0] && lands <= range[1])) {
      return { hand, library: library.slice(MULTIPLAYER_HAND) };
    }
  }
}

// Whether mana units (each a set of colors it can make, '*' for any) pay a cost: enough in total, and
// for every group of the cost's colors, enough units that make one of them (Hall's condition, exact for
// paying pips one unit each).
export function canPay(units, { total, pips }) {
  if (units.length < total) return false;
  const colors = Object.keys(pips);
  for (let mask = 1; mask < 1 << colors.length; mask += 1) {
    const group = colors.filter((_, position) => mask & (1 << position));
    const needed = group.reduce((sum, color) => sum + pips[color], 0);
    const able = units.filter((unit) => unit.has('*') || group.some((color) => unit.has(color))).length;
    if (able < needed) return false;
  }
  return true;
}

// Spend amount units on a spell, keeping the most flexible for the commander.
const spend = (units, amount) => [...units].sort((first, second) => first.size - second.size).slice(amount);

// One game: the turn the commander could first be cast, or null by MAX_TURN.
function playGame(cards, commander, next, options) {
  const { hand, library } = openingHand(cards, next, options);
  const battlefield = []; // { units: [Set], from: turn it can first be used }
  let drawn = 0;
  for (let turn = 1; turn <= MAX_TURN; turn += 1) {
    if (turn > 1 || options.multiplayer) hand.push(library[drawn++]);
    playLand(hand, battlefield, turn);
    let mana = battlefield.filter((source) => source.from <= turn).flatMap((source) => source.units);
    if (canPay(mana, commander)) return turn;
    mana = castRamp(hand, battlefield, mana, turn);
    if (canPay(mana, commander)) return turn;
  }
  return null;
}

// Play one land: a tapped one on turn one, when there is one, else an untapped one first.
function playLand(hand, battlefield, turn) {
  const lands = hand.filter((card) => card.type === 'land');
  if (!lands.length) return;
  const preferTapped = turn === 1;
  const land = lands.find((card) => card.tapped === preferTapped) ?? lands[0];
  hand.splice(hand.indexOf(land), 1);
  battlefield.push({ units: [land.colors], from: land.tapped ? turn + 1 : turn });
}

// Cast the cheapest ramp the mana allows, again and again; returns the mana left this turn.
function castRamp(hand, battlefield, mana, turn) {
  let left = mana;
  for (;;) {
    const ramp = hand
      .filter((card) => card.type === 'ramp' && card.cost <= left.length)
      .sort((first, second) => first.cost - second.cost)[0];
    if (!ramp) return left;
    hand.splice(hand.indexOf(ramp), 1);
    left = spend(left, ramp.cost);
    const units = Array.from({ length: ramp.produces }, () => ramp.colors);
    const from = ramp.delayed ? turn + 1 : turn;
    battlefield.push({ units, from });
    if (!ramp.delayed) left = [...left, ...units];
  }
}

// The share of games the commander is castable by each turn, and the median turn (null past MAX_TURN).
// cards are { type: 'land' | 'ramp' | 'spell', cost, colors: Set, tapped, produces, delayed }; commander is
// { total, pips: { W: 2, ... } }.
export function castability(cards, commander, { games = DEFAULT_GAMES, multiplayer = true } = {}) {
  const next = random(SEED);
  const turns = [];
  for (let game = 0; game < games; game += 1) turns.push(playGame(cards, commander, next, { multiplayer }));
  const byTurn = Array.from({ length: MAX_TURN }, (_, position) => {
    const turn = position + 1;
    return { turn, chance: turns.filter((value) => value !== null && value <= turn).length / games };
  });
  const sorted = turns.map((value) => value ?? Infinity).sort((first, second) => first - second);
  const median = sorted[Math.floor(games / 2)];
  return { games, byTurn, median: Number.isFinite(median) ? median : null };
}
