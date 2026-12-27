// upgrade_report's data: a deck before and after its saved upgrades, each upgrade with its cards, reason,
// verdict, recorded changes and price, and the totals. Every number comes from the code the other tools
// use: deck_stats's deckStats, swap_impact's plan counts, deck_upgrades's pricing. Nothing is recomputed
// another way, so the page agrees with those tools.
import { isLand, normalizeName } from '../core/card.mjs';
import { ROLE_VOCABULARY, roleLabels } from '../core/deck.mjs';
import { copiesByCollection } from '../core/collection.mjs';
import { isCommanderFormat } from '../core/formats.mjs';
import { measuredStats } from '../analysis/deck-profile.mjs';
import { CURVE_TOP_BUCKET, MANA_SYMBOLS } from '../core/stats.mjs';
import { CENTS_PER_UNIT, cheapestQuote, upgradeReport } from '../core/upgrades.mjs';
import { planTotals, upgradesMade } from '../analysis/swap-impact.mjs';

export const PRICING_MODES = ['unowned', 'all'];
export const CURRENCY_SIGNS = { USD: '$', EUR: '€' };

const sameName = (first, second) => normalizeName(first) === normalizeName(second);

export function money(cents, currency) {
  const amount = (cents / CENTS_PER_UNIT).toFixed(2);
  return CURRENCY_SIGNS[currency] ? `${CURRENCY_SIGNS[currency]}${amount}` : `${amount} ${currency}`;
}

// An upgrade's verdict: its verdict field, else the "Strict upgrade:" or "Trade-off:" its reason starts
// with, as upgrades saved before the field have it. The prefix is dropped from the reason it agrees with.
const VERDICT_PREFIX = /^\s*(strict upgrade|trade[- ]?off)\s*[:—–-]\s*/i;
export function verdictOf({ verdict, reason }) {
  const match = VERDICT_PREFIX.exec(reason);
  const stated = match && (/^strict/i.test(match[1]) ? 'strict' : 'tradeoff');
  const judged = verdict ?? stated ?? null;
  return { verdict: judged, reason: match && stated === judged ? reason.slice(match[0].length) : reason };
}

// Whether a recorded change helps the deck: more of a role, lands, sources or the plan is good, and less
// mana value; fewer roles, lands or plan cards and more mana value are bad. Pips, Game Changers and
// fewer sources are just facts.
export function changeTone(stat, delta) {
  if (stat.endsWith('_pips') || stat === 'game_changers') return 'neutral';
  if (stat === 'mana_value') return delta < 0 ? 'good' : 'bad';
  if (stat.endsWith('_sources')) return delta > 0 ? 'good' : 'neutral';
  return delta > 0 ? 'good' : 'bad';
}

const signed = (delta) => (delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`);

// Each recorded change as a chip: its label (plan stats by their name), signed delta and tone.
function changeChips(changes, planNames) {
  return Object.entries(changes).map(([stat, delta]) => {
    const name = stat.startsWith('plan_')
      ? `${planNames.get(stat) ?? stat.slice(5).replace(/_/g, ' ')} plan`
      : stat.replace(/_/g, ' ');
    return { stat, delta, label: `${name} ${signed(delta)}`, tone: changeTone(stat, delta) };
  });
}

// One side of the comparison, from deck_stats' measuredStats.
function sideOf(stats) {
  const nonland = stats.cards - stats.lands;
  return {
    stats,
    cards: stats.cards,
    lands: stats.lands,
    averageManaValue: nonland ? stats.nonlandManaValue / nonland : null,
    suggestedLands: stats.suggestedLands,
    cheapRampAndDraw: stats.cheapRampAndDraw,
    curve: Array.from({ length: CURVE_TOP_BUCKET + 1 }, (_, value) => stats.curve.get(value) ?? 0),
    roles: stats.roles,
    pips: Object.fromEntries(MANA_SYMBOLS.map((color) => [color, stats.pips.get(color) ?? 0])),
    sources: Object.fromEntries(MANA_SYMBOLS.map((color) => [color, stats.landSources.get(color) ?? 0])),
    openingHand: stats.openingHand,
    bracket: stats.bracket?.bracket ?? null,
    targets: stats.roleTargets,
    rampByText: stats.profile.ramp.ramp,
    cardAdvantage: stats.profile.flow.cardAdvantage,
    // Each commander's median turn castable from lands and ramp alone (null past the simulation's last turn).
    castable: stats.profile.casting.map(({ name, median }) => ({ name, median })),
  };
}

// The role rows: each role with a target (the deck's role_targets or the Command Zone template), then the
// vocabulary's other roles and any other label, without a band; and lands against the deck's land target,
// else Karsten's suggestion for the upgraded deck.
function roleRows(before, after, deck) {
  const targets = after.targets.targets.filter((target) => target.role !== 'land');
  const beforeTargets = new Map(before.targets.targets.map((target) => [target.role, target]));
  const named = new Set(targets.map((target) => target.role));
  const others = [...ROLE_VOCABULARY, ...before.roles.keys(), ...after.roles.keys()].filter(
    (role) => role !== 'land' && !named.has(role),
  );
  const rows = [
    ...targets.map((target) => ({
      role: target.role,
      before: before.roles.get(target.role) ?? 0,
      after: target.count,
      min: target.min,
      max: target.max,
      beforeStatus: beforeTargets.get(target.role)?.status ?? null,
      status: target.status,
    })),
    ...[...new Set(others)].map((role) => ({
      role,
      before: before.roles.get(role) ?? 0,
      after: after.roles.get(role) ?? 0,
      min: null,
      max: null,
      beforeStatus: null,
      status: null,
    })),
  ];
  const landTarget = deck.role_targets?.land
    ? { min: deck.role_targets.land.min, max: deck.role_targets.land.max ?? null, source: 'role_targets' }
    : after.suggestedLands !== null && { min: Math.round(after.suggestedLands), max: null, source: 'Karsten' };
  const statusOf = (count) => {
    if (!landTarget) return null;
    if (count < landTarget.min) return 'under';
    return landTarget.max !== null && count > landTarget.max ? 'over' : 'within';
  };
  rows.push({
    role: 'lands',
    before: before.lands,
    after: after.lands,
    min: landTarget ? landTarget.min : null,
    max: landTarget ? landTarget.max : null,
    targetSource: landTarget ? landTarget.source : null,
    beforeStatus: statusOf(before.lands),
    status: statusOf(after.lands),
  });
  return rows;
}

// The roles each upgrade's add plays: its own, else its cut's at that point in buying order (a later
// upgrade may cut an earlier add), as applyUpgrades gives them.
function addRoles(deck) {
  const roleOf = new Map(deck.mainboard.map((entry) => [normalizeName(entry.name), entry.role]));
  return (deck.upgrades ?? []).map(({ add, cut }) => {
    const role = add.role ?? roleOf.get(normalizeName(cut.name));
    roleOf.set(normalizeName(add.name), role);
    return role ? roleLabels({ role }) : [];
  });
}

// A printing to show for a card: the one given, else Scryfall's default printing of it.
function shownPrinting(index, card, printingId) {
  const given = printingId && index.byId.get(printingId);
  if (given) return given;
  return index.printingsOf(card.oracleId).find((printing) => printing.defaultPrinting) ?? card;
}

const quoteFields = (quote, quantity) => ({
  status: 'priced',
  quantity,
  unitCents: quote.unitCents,
  cents: quote.unitCents * quantity,
  source: quote.source,
  date: quote.printing.fetchedAt?.slice(0, 10) ?? null,
  printingId: quote.printing.id,
});

// Each upgrade's price. all: every add as a purchase, at deck_upgrades's cheapest fresh quote. unowned:
// deck_upgrades's own purchases, so a card the available collection supplies is owned at no cost; a
// card added by two upgrades is bought for the first first.
function upgradePrices(deck, index, collections, adds, { pricing, currency, now }) {
  if (pricing === 'all') {
    return adds.map(({ upgrade, card }) => {
      const quote = cheapestQuote(index, { card, printingId: upgrade.add.scryfall_id }, { currency, now });
      return quote.problem
        ? { status: 'unknown', quantity: upgrade.add.quantity, problem: quote.problem }
        : quoteFields(quote, upgrade.add.quantity);
    });
  }
  const report = upgradeReport({ ...deck, budget: deck.budget ?? { amount: 0, currency } }, collections, index, {
    now,
  });
  const toBuy = new Map(report.purchases.map((purchase) => [purchase.card.oracleId, { ...purchase }]));
  return adds.map(({ upgrade, card }) => {
    const purchase = toBuy.get(card.oracleId);
    const quantity = Math.min(upgrade.add.quantity, purchase?.quantity ?? 0);
    if (!quantity) return { status: 'owned', quantity: 0, cents: 0 };
    purchase.quantity -= quantity;
    return purchase.problem
      ? { status: 'unknown', quantity, problem: purchase.problem }
      : { ...quoteFields(purchase, quantity), owned: upgrade.add.quantity - quantity };
  });
}

function totalsOf(prices, deck, currency) {
  const knownCents = prices.reduce((sum, price) => sum + (price.status === 'priced' ? price.cents : 0), 0);
  const unknown = prices.filter((price) => price.status === 'unknown').length;
  const budgetCents = deck.budget ? Math.round(deck.budget.amount * CENTS_PER_UNIT) : null;
  let outcome = null;
  if (budgetCents !== null && unknown) outcome = 'incomplete';
  else if (budgetCents !== null) outcome = knownCents <= budgetCents ? 'within' : 'over';
  return {
    currency,
    knownCents,
    unknown,
    owned: prices.filter((price) => price.status === 'owned').length,
    budgetCents,
    outcome,
    // The budget may be in another currency than the quotes only if the deck has none; then USD.
    budgetCurrency: deck.budget?.currency ?? currency,
  };
}

// The upgraded deck's lands, merged by name, with the colors each makes for this deck (a commander
// deck's lands count only its commanders' colors and colorless, as deck_stats counts sources) and
// whether an upgrade adds it.
function landsAfter(made, deck, index) {
  const commanders = deck.commanders.map((entry) => index.lookup(entry).card);
  const producible =
    isCommanderFormat(deck.format) && commanders.length && commanders.every(Boolean)
      ? new Set(['C', ...commanders.flatMap((card) => card.colorIdentity)])
      : null;
  const added = new Set(made.added.map((entry) => normalizeName(entry.name)));
  const lands = new Map();
  for (const entry of made.mainboard) {
    const { card } = index.lookup(entry);
    if (!card || !isLand(card)) continue;
    const key = normalizeName(card.name);
    const known = lands.get(key);
    if (known) {
      known.quantity += entry.quantity;
      continue;
    }
    lands.set(key, {
      name: card.name,
      quantity: entry.quantity,
      colors: card.producedMana.filter((color) => !producible || producible.has(color)),
      isNew: added.has(key),
    });
  }
  return [...lands.values()];
}

// Two-card combos (no other requirements) among a deck's cards before and after the upgrades, from
// Commander Spellbook's combos among both lists together; null when it couldn't be asked.
function comboChanges(combos, beforeNames, afterNames) {
  if (!combos) return null;
  const twoCard = combos.filter((combo) => combo.cards.length === 2 && !combo.requires.length);
  const within = (names, combo) => combo.cards.every((card) => names.has(normalizeName(card.name)));
  const describe = (combo) => ({
    id: combo.id,
    cards: combo.cards.map((card) => card.name),
    produces: combo.produces,
    bracket: combo.bracket,
  });
  return {
    removed: twoCard.filter((combo) => within(beforeNames, combo) && !within(afterNames, combo)).map(describe),
    added: twoCard.filter((combo) => within(afterNames, combo) && !within(beforeNames, combo)).map(describe),
  };
}

const list = (items) =>
  items.length <= 2 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

// The header's sentence: which under-target roles the upgrades bring to target, which stay under, and the
// cost against the budget.
function headline(count, rows, totals) {
  const reached = rows.filter((row) => row.beforeStatus === 'under' && row.status && row.status !== 'under');
  const short = rows.filter((row) => row.status === 'under');
  const roleName = (row) => (row.role === 'lands' ? 'lands' : row.role);
  const swaps = `${count} swap${count === 1 ? '' : 's'}`;
  const parts = [
    reached.length
      ? `${swaps} bring ${list(reached.map(roleName))} up to target`
      : `${swaps}, none bringing a role that was under target up to it`,
  ];
  if (short.length) parts.push(`${list(short.map(roleName))} still ${short.length === 1 ? 'falls' : 'fall'} short`);
  const cost = money(totals.knownCents, totals.currency);
  const unknown = totals.unknown ? ` plus ${totals.unknown} unknown price${totals.unknown === 1 ? '' : 's'}` : '';
  const budget =
    totals.budgetCents === null ? '' : ` against a ${money(totals.budgetCents, totals.budgetCurrency)} budget`;
  return `${parts.join('; ')}. They cost ${cost}${unknown}${budget}.`;
}

// The curve's net change in words: what the upgrades add and cut at each mana value.
function curveSentence(before, after) {
  const label = (value) => (value === CURVE_TOP_BUCKET ? `${value}+` : `${value}`);
  const deltas = after.curve.map((count, value) => ({ value, delta: count - before.curve[value] }));
  const words = (items) => list(items.map(({ value, delta }) => `${Math.abs(delta)} at ${label(value)}`));
  const gains = deltas.filter(({ delta }) => delta > 0);
  const losses = deltas.filter(({ delta }) => delta < 0);
  if (!gains.length && !losses.length) return 'The upgrades leave the curve as it was.';
  const parts = [];
  if (losses.length) parts.push(`cut ${words(losses)}`);
  if (gains.length) parts.push(`add ${words(gains)}`);
  return `The upgrades ${parts.join(' and ')} mana value.`;
}

// Everything the page shows. pages are the commanders' cached EDHREC pages; combos, Commander
// Spellbook's combos among the deck's cards and its adds, or null when it wasn't asked or couldn't be.
export function upgradeReportData({ deck, slug, index, collections, pages = [], combos = null, pricing, now }) {
  const upgrades = deck.upgrades ?? [];
  const currency = deck.budget?.currency ?? 'USD';
  const made = upgradesMade(deck);
  const before = sideOf(measuredStats(deck, index));
  const after = sideOf(measuredStats(made, index));
  const plan = planTotals(deck, index);
  const planNames = new Map(plan.map((item) => [item.key, item.name]));
  const adds = upgrades.map((upgrade) => ({
    upgrade,
    card: index.lookup(upgrade.add).card,
    cutCard: index.lookup(upgrade.cut).card,
  }));
  const missing = adds.flatMap(({ upgrade, card, cutCard }) => [
    ...(card ? [] : [upgrade.add.name]),
    ...(cutCard ? [] : [upgrade.cut.name]),
  ]);
  if (missing.length) throw new Error(`No card data for ${list([...new Set(missing)])}`);
  const prices = upgradePrices(deck, index, collections, adds, { pricing, currency, now });
  const copiesOf = copiesByCollection(collections, index, { allowProxies: deck.allow_proxies });
  const roles = addRoles(deck);
  const swaps = adds.map(({ upgrade, card, cutCard }, position) => {
    const { verdict, reason } = verdictOf(upgrade);
    const price = prices[position];
    return {
      position: position + 1,
      add: {
        name: card.name,
        quantity: upgrade.add.quantity,
        manaCost: card.manaCost,
        typeLine: card.typeLine,
        printingId: shownPrinting(index, card, price.printingId ?? upgrade.add.scryfall_id).id,
      },
      cut: {
        name: cutCard.name,
        quantity: upgrade.cut.quantity,
        manaCost: cutCard.manaCost,
        typeLine: cutCard.typeLine,
        printingId: shownPrinting(index, cutCard, upgrade.cut.scryfall_id).id,
      },
      roles: roles[position],
      verdict,
      reason,
      changes: upgrade.changes ? changeChips(upgrade.changes, planNames) : null,
      price,
      // The person's copies of the add by binder. Binder names are private: the page shows only how
      // many copies protected binders hold; upgrade_report's text names them.
      copies: copiesOf(card),
    };
  });
  const totals = totalsOf(prices, deck, currency);
  const rows = roleRows(before, after, deck);
  const namesOf = (entries) => new Set(entries.map((entry) => normalizeName(entry.name)));
  const commanders = deck.commanders.map((entry) => index.lookup(entry).card).filter(Boolean);
  return {
    slug,
    deck: {
      name: deck.name,
      format: deck.format,
      commanders: commanders.map((card) => ({ name: card.name, manaCost: card.manaCost, typeLine: card.typeLine })),
      primer: deck.primer ?? null,
      budget: deck.budget ?? null,
      table: deck.table ?? null,
      engine: deck.engine ?? [],
    },
    pricing,
    before,
    after,
    rows,
    plan,
    lands: landsAfter(made, deck, index),
    combos: comboChanges(
      combos,
      namesOf([...deck.commanders, ...deck.mainboard]),
      namesOf([...deck.commanders, ...made.mainboard]),
    ),
    edhrec: pages.map(({ commander, page }) => ({ commander, decks: page.decks })),
    swaps,
    totals,
    headline: headline(swaps.length, rows, totals),
    curveSentence: curveSentence(before, after),
    problems: [...new Set([...before.stats.problems, ...after.stats.problems])],
    generatedAt: new Date(now).toISOString().slice(0, 10),
  };
}

// The names Commander Spellbook is asked about: the deck's commanders, and its mainboard with every add.
export function comboQuestion(deck) {
  const commanders = deck.commanders.map((entry) => entry.name);
  const main = [...deck.mainboard.map((entry) => entry.name), ...(deck.upgrades ?? []).map(({ add }) => add.name)];
  return {
    commanders,
    main: [...new Set(main)].filter((name) => !commanders.some((commander) => sameName(commander, name))),
  };
}
