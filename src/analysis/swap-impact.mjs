// swap_impact: what a set of swaps would change in a deck, as facts and flags for whoever judges them.
// Each swap is compared with the deck just before it: the roles, engine tags, commander themes and tribes
// the out card covers that the in card doesn't, plus mana value, Game Changers and EDHREC's numbers for
// both cards. Then the whole set is compared with the deck before any of it. The tests are rough rules-text
// tests like ROLE_PATTERNS and THEMES, which point at cards to read rather than decide anything.
import { isLand, normalizeName } from '../core/card.mjs';
import { THEMES, commanderThemeIndexes, commanderTribes, tribesFed, vocabularyOf } from '../core/commander-themes.mjs';
import { roleLabels } from '../core/deck.mjs';
import { textRoles } from '../core/search.mjs';
import { CURVE_TOP_BUCKET, deckStats } from '../core/stats.mjs';
import { creatureTypes } from '../core/card.mjs';

export const THEME_NAMES = THEMES.map((theme) => theme.name);
const THEME_BY_NAME = new Map(THEMES.map((theme) => [theme.name, theme]));

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A phrase at a word start, so "treasure" also finds "treasures".
const phrase = (text) => new RegExp(`\\b${escapeRegex(text.trim())}`, 'i');

// How an engine tag matches a card: a theme name (tokens, sacrifice, treasure...) uses that theme's test,
// "type: X" or "creature type: X" the type line (changelings have every creature type), "keyword: X" the
// keywords, and anything else the phrase in the rules text or type line.
export function engineTest(tag) {
  const theme = THEME_BY_NAME.get(tag.trim().toLowerCase());
  if (theme) return theme.feeds;
  const typed = tag.match(/^\s*(creature )?type:\s*(.+)$/i);
  if (typed) {
    const pattern = phrase(typed[2]);
    return (card) => pattern.test(card.typeLine) || (Boolean(typed[1]) && card.keywords.includes('Changeling'));
  }
  const keyword = tag.match(/^\s*keyword:\s*(.+)$/i);
  if (keyword) return (card) => card.keywords.some((name) => normalizeName(name) === normalizeName(keyword[1]));
  const pattern = phrase(tag);
  return (card) => pattern.test(card.oracleText) || pattern.test(card.typeLine);
}

const splitRoles = (role) =>
  role
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean);

const findEntry = (entries, name) => entries.find((entry) => normalizeName(entry.name) === normalizeName(name));

// The in card's roles: the ones the swap gives, else its own if the deck already plays it, else what its
// rules text suggests (a lead, not a label), so a swap can't hide a lost role behind an inherited one.
function inRoles(swap, mainboard, card) {
  if (swap.role) return { roles: splitRoles(swap.role), source: 'given' };
  const existing = findEntry(mainboard, swap.in);
  if (existing && roleLabels(existing).length) return { roles: roleLabels(existing), source: 'in the deck' };
  return { roles: textRoles(card).filter((role) => role !== 'other'), source: 'rules text' };
}

// The mainboard after one swap; an out card the mainboard can't cover is an input error.
function applySwap(mainboard, swap, roles) {
  const next = mainboard.map((entry) => ({ ...entry }));
  const out = findEntry(next, swap.out);
  if (!out || out.quantity < swap.quantity) {
    throw new Error(`${swap.out}: the deck has ${out?.quantity ?? 0}, fewer than the ${swap.quantity} to swap out`);
  }
  out.quantity -= swap.quantity;
  const existing = findEntry(next, swap.in);
  if (existing) existing.quantity += swap.quantity;
  else next.push({ name: swap.in, quantity: swap.quantity, ...(roles.length ? { role: roles.join(', ') } : {}) });
  return next.filter((entry) => entry.quantity > 0);
}

// Copies in a mainboard whose card passes test.
function copiesMatching(mainboard, index, test) {
  let count = 0;
  for (const entry of mainboard) {
    const { card } = index.lookup(entry);
    if (card && test(card)) count += entry.quantity;
  }
  return count;
}

// What the deck's plan cares about: its engine tags, its commanders' themes and the tribes they name.
function planOf(deck, index) {
  const commanders = deck.commanders.map((entry) => index.lookup(entry).card).filter(Boolean);
  const deckCards = deck.mainboard.map((entry) => index.lookup(entry).card).filter(Boolean);
  const vocabulary = vocabularyOf([...new Set([...commanders, ...deckCards].flatMap(creatureTypes))]);
  const tribes = new Set(commanders.flatMap((card) => commanderTribes(card, vocabulary)));
  const themeIndexes = [...new Set(commanders.flatMap(commanderThemeIndexes))];
  const tests = [
    ...(deck.engine ?? []).map((tag) => ({ kind: 'engine tag', name: tag, test: engineTest(tag) })),
    ...themeIndexes.map((position) => ({
      kind: 'commander theme',
      name: THEMES[position].name,
      test: THEMES[position].feeds,
    })),
    ...[...tribes].map((tribe) => ({
      kind: 'commander tribe',
      name: tribe,
      test: (card) => {
        const fed = tribesFed(card, vocabulary);
        return fed.has(tribe) || fed.has('*');
      },
    })),
  ];
  return { commanders, tests };
}

// EDHREC's numbers for a card on each cached commander page: the share of the commander's decks that play
// it, and its synergy.
function edhrecOf(pages, card) {
  return pages.flatMap(({ commander, page }) => {
    const listing = page.cards.find((candidate) => normalizeName(candidate.name) === normalizeName(card.name));
    if (!listing) return [{ commander, listed: false }];
    const inclusion = listing.potential ? listing.decks / listing.potential : null;
    return [{ commander, listed: true, inclusion, synergy: listing.synergy }];
  });
}

const targetFor = (stats, role) => stats.roleTargets.targets.find((target) => target.role === role);
const range = ({ min, max }) => (max === null ? `${min}+` : `${min}–${max}`);

function swapFlags({ outCard, inCard, outRoles, inRoleInfo, after, plan, lostPlan, keyCard }) {
  const flags = [];
  for (const role of outRoles.filter((label) => label !== 'land' && !inRoleInfo.roles.includes(label))) {
    const target = targetFor(after, role);
    const where = target
      ? ` (${role} ${target.count} after, target ${range(target)}${target.status === 'under' ? ', under' : ''})`
      : '';
    flags.push(`loses role ${role}${where}`);
  }
  for (const { kind, name, after: count } of lostPlan) {
    flags.push(`loses ${kind} ${name} (${count} cards still feed it)`);
  }
  if (keyCard) flags.push(`cuts key card ${outCard.name}: ${keyCard.why}`);
  if (inCard.manaValue > outCard.manaValue) flags.push(`costs ${inCard.manaValue - outCard.manaValue} more mana`);
  if (inCard.gameChanger && !outCard.gameChanger) flags.push(`${inCard.name} is a Game Changer`);
  if (isLand(outCard) !== isLand(inCard)) {
    flags.push(isLand(outCard) ? 'cuts a land for a spell' : 'cuts a spell for a land');
  }
  if (!plan.tests.length) flags.push('no engine tags and no commander themes or tribes to judge the plan by');
  return flags;
}

// Evaluates swaps in order against the deck. pages holds the commanders' cached EDHREC pages.
export function swapImpact(deck, index, swaps, { pages = [] } = {}) {
  const plan = planOf(deck, index);
  const keyCards = new Map((deck.key_cards ?? []).map((key) => [normalizeName(key.name), key]));
  const statsOf = (mainboard) => deckStats({ ...deck, mainboard }, index);
  const planCounts = (mainboard) => plan.tests.map((item) => copiesMatching(mainboard, index, item.test));
  let mainboard = deck.mainboard.map((entry) => ({ ...entry }));
  const start = { mainboard, stats: statsOf(mainboard), plan: planCounts(mainboard) };
  const results = [];
  for (const swap of swaps) {
    const outCard = index.lookup({ name: swap.out }).card;
    const inCard = index.lookup({ name: swap.in }).card;
    const outEntry = findEntry(mainboard, swap.out);
    const outRoles = outEntry ? roleLabels(outEntry) : [];
    const inRoleInfo = inRoles(swap, mainboard, inCard);
    mainboard = applySwap(mainboard, swap, inRoleInfo.roles);
    const after = statsOf(mainboard);
    const afterPlan = planCounts(mainboard);
    const lostPlan = plan.tests
      .map((item, position) => ({ ...item, after: afterPlan[position] }))
      .filter(({ test }) => test(outCard) && !test(inCard));
    const gainedPlan = plan.tests.filter(({ test }) => test(inCard) && !test(outCard));
    const keyCard = keyCards.get(normalizeName(outCard.name));
    results.push({
      swap,
      outCard,
      inCard,
      outRoles,
      inRoleInfo,
      lostPlan,
      gainedPlan,
      edhrec: { out: edhrecOf(pages, outCard), in: edhrecOf(pages, inCard) },
      flags: swapFlags({ outCard, inCard, outRoles, inRoleInfo, after, plan, lostPlan, keyCard }),
    });
  }
  const end = { mainboard, stats: statsOf(mainboard), plan: planCounts(mainboard) };
  return { plan, results, start, end, pages };
}

const percent = (value) => `${Math.round(value * 100)}%`;
const cardFacts = (card) => {
  const body = card.power !== null && card.power !== undefined ? ` ${card.power}/${card.toughness}` : '';
  const keywords = card.keywords.length ? `; ${card.keywords.join(', ')}` : '';
  return `${card.name} ${card.manaCost || '(no cost)'} MV ${card.manaValue} — ${card.typeLine}${body}${keywords}`;
};
const list = (items) => (items.length ? items.join(', ') : 'none');

function edhrecLine(label, numbers) {
  return numbers.map(({ commander, listed, inclusion, synergy }) =>
    listed
      ? `  EDHREC (${commander}) ${label}: in ${inclusion === null ? 'an unknown share' : percent(inclusion)} of decks, synergy ${percent(synergy)}`
      : `  EDHREC (${commander}) ${label}: not listed`,
  );
}

function swapLines({ swap, outCard, inCard, outRoles, inRoleInfo, lostPlan, gainedPlan, edhrec, flags }, position) {
  const quantity = swap.quantity > 1 ? `${swap.quantity} × ` : '';
  return [
    `Swap ${position + 1}: -${quantity}${outCard.name}, +${quantity}${inCard.name}`,
    `  Out: ${cardFacts(outCard)}`,
    `  In: ${cardFacts(inCard)}`,
    `  Roles: ${list(outRoles)} → ${list(inRoleInfo.roles)} (in card's roles from ${inRoleInfo.source})`,
    `  Plan: loses ${list(lostPlan.map(({ kind, name }) => `${kind} ${name}`))}; gains ${list(gainedPlan.map(({ kind, name }) => `${kind} ${name}`))}`,
    ...edhrecLine('out', edhrec.out),
    ...edhrecLine('in', edhrec.in),
    flags.length
      ? `  Flags: ${flags.join('; ')}`
      : '  Flags: none found; read both cards in full before calling it a strict upgrade',
  ];
}

const changed = (before, after) => before !== after;
const arrow = (before, after) => (changed(before, after) ? `${before} → ${after}` : `${after}`);

function totalLines({ plan, start, end, results }) {
  const [before, after] = [start.stats, end.stats];
  const lines = [`Together (${results.length} swap${results.length === 1 ? '' : 's'}), before → after:`];
  const targets = after.roleTargets.targets.map((target) => {
    const was = targetFor(before, target.role)?.count ?? 0;
    return `${target.role} ${arrow(was, target.count)} (${range(target)}${target.status === 'within' ? '' : `, ${target.status}`})`;
  });
  if (targets.length) lines.push(`  Role targets (${after.roleTargets.source}): ${targets.join(', ')}`);
  const average = (stats) =>
    stats.cards - stats.lands ? (stats.nonlandManaValue / (stats.cards - stats.lands)).toFixed(2) : 'n/a';
  lines.push(`  Nonland average mana value: ${arrow(average(before), average(after))}`);
  const karsten = (stats) => (stats.suggestedLands === null ? 'n/a' : stats.suggestedLands.toFixed(1));
  lines.push(
    `  Lands: ${arrow(before.lands, after.lands)} against Karsten's ~${arrow(karsten(before), karsten(after))}`,
  );
  const curve = Array.from({ length: CURVE_TOP_BUCKET + 1 }, (_, value) => value)
    .filter((value) => (before.curve.get(value) ?? 0) !== (after.curve.get(value) ?? 0))
    .map(
      (value) =>
        `${value === CURVE_TOP_BUCKET ? `${value}+` : value}: ${before.curve.get(value) ?? 0} → ${after.curve.get(value) ?? 0}`,
    );
  lines.push(`  Curve changes: ${list(curve)}`);
  const colors = [...new Set([...before.pips.keys(), ...after.pips.keys()])]
    .filter(
      (color) =>
        before.pips.get(color) !== after.pips.get(color) ||
        before.landSources.get(color) !== after.landSources.get(color),
    )
    .map(
      (color) =>
        `${color} pips ${arrow(before.pips.get(color) ?? 0, after.pips.get(color) ?? 0)}, sources ${arrow(before.landSources.get(color) ?? 0, after.landSources.get(color) ?? 0)}`,
    );
  lines.push(`  Colors: ${colors.length ? colors.join('; ') : 'no change in pips or land sources'}`);
  if (plan.tests.length) {
    const counts = plan.tests.map(
      (item, position) => `${item.name} ${arrow(start.plan[position], end.plan[position])}`,
    );
    lines.push(`  Plan (cards feeding each engine tag, commander theme and tribe): ${counts.join(', ')}`);
  }
  if (after.bracket) {
    const reasons = after.bracket.raises.map(({ reason }) => reason).join('; ');
    lines.push(
      `  Lowest legal bracket: ${arrow(before.bracket.bracket, after.bracket.bracket)}${reasons ? ` (${reasons})` : ''}`,
    );
  }
  return lines;
}

export function swapImpactLines(report) {
  const lines = [];
  if (!report.pages.length) lines.push('No EDHREC page cached for the commanders; refresh_edhrec fetches one.');
  report.results.forEach((result, position) => lines.push(...swapLines(result, position)));
  lines.push(...totalLines(report));
  lines.push(
    'Not checked: combos (find_combos with the adds) and what each card does beyond its type line and these tests.',
  );
  return lines;
}
