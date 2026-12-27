// upgrade_report's data assembly and page (src/report/) on a small fixture deck: numbers agree with
// deck_stats, swap_impact's plan counts and deck_upgrades's pricing, chips are classified, unknown
// prices stay unknown, and every card name is escaped.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { planTotals, upgradeChanges, upgradesMade } from '../../src/analysis/swap-impact.mjs';
import { measuredStats } from '../../src/analysis/deck-profile.mjs';
import { upgradeReport } from '../../src/core/upgrades.mjs';
import { imageUrl } from '../../src/report/images.mjs';
import { changeTone, upgradeReportData, verdictOf } from '../../src/report/upgrade-data.mjs';
import { upgradeReportHtml } from '../../src/report/upgrade-html.mjs';
import { NOW, card, entry, indexOf, row } from '../core/fixtures.mjs';

const SWORDS_ID = '0a1b2c3d-1111-4222-8333-444455556666';
const leader = card('Test Iroas', {
  typeLine: 'Legendary Enchantment Creature — God',
  manaCost: '{2}{R}{W}',
  manaValue: 4,
  colorIdentity: ['R', 'W'],
  oracleText:
    'Creatures you control have menace. Prevent all damage that would be dealt to attacking creatures you control.',
});
const mountain = card('Mountain', { typeLine: 'Basic Land — Mountain', producedMana: ['R'], prices: { usd: '0.10' } });
const plains = card('Plains', { typeLine: 'Basic Land — Plains', producedMana: ['W'], prices: { usd: '0.10' } });
const spell = (name, manaCost, manaValue, fields = {}) =>
  card(name, { manaCost, manaValue, typeLine: 'Artifact — Equipment', ...fields });
const chakrams = spell("Dancer's Chakrams", '{3}{W}', 4);
const greatPower = spell('With Great Power . . .', '{3}{W}', 4, { typeLine: 'Enchantment — Aura' });
const battleMenu = spell('Battle Menu', '{1}{W}', 2, { typeLine: 'Instant' });
const nahiri = spell('Nahiri, Storm of Stone', '{2}{R/W}{R/W}', 4, { typeLine: 'Legendary Planeswalker — Nahiri' });
const bigX = spell('Big X', '{X}{5}{C}', 6, { typeLine: 'Sorcery' });
const crackdown = spell('Crackdown Construct', '{4}', 4, { typeLine: 'Artifact Creature — Construct' });
const swords = spell('Swords to Plowshares', '{W}', 1, { id: SWORDS_ID, typeLine: 'Instant', prices: { usd: '2.00' } });
const signet = spell('Arcane Signet', '{2}', 2, {
  typeLine: 'Artifact',
  oracleText: "{T}: Add one mana of any color in your commander's color identity.",
  prices: { usd: '0.50' },
});
const kongming = spell('Kongming, "Sleeping Dragon"', '{2}{W}{W}', 4, {
  typeLine: 'Legendary Creature — Human Advisor',
  prices: { usd: '3.25' },
});
const mystery = spell('Mystery Card', '{1}{R}', 2, { prices: { usd: null, eur: null } });
const clifftop = card('Clifftop Retreat', { typeLine: 'Land', producedMana: ['R', 'W'], prices: { usd: '1.00' } });

const index = indexOf(
  leader,
  mountain,
  plains,
  chakrams,
  greatPower,
  battleMenu,
  nahiri,
  bigX,
  crackdown,
  swords,
  signet,
  kongming,
  mystery,
  clifftop,
);

function fixtureDeck(fields = {}) {
  const deck = {
    schema_version: 1,
    name: 'Iroas <Test>',
    format: 'commander',
    status: 'draft',
    allow_proxies: false,
    primer: 'Attack with equipped creatures.',
    engine: ['equipment'],
    budget: { amount: 5, currency: 'USD' },
    commanders: [entry(leader.name)],
    mainboard: [
      entry(mountain.name, 46, { role: 'land' }),
      entry(plains.name, 47, { role: 'land' }),
      entry(chakrams.name, 1, { role: 'synergy' }),
      entry(greatPower.name, 1, { role: 'synergy' }),
      entry(battleMenu.name, 1, { role: 'removal' }),
      entry(nahiri.name, 1, { role: 'removal' }),
      entry(bigX.name, 1, { role: 'wincon' }),
      entry(crackdown.name, 1, { role: 'synergy' }),
    ],
    upgrades: [
      {
        add: entry(swords.name),
        cut: entry(battleMenu.name),
        reason: 'Strict upgrade: Swords exiles any creature for W.',
      },
      {
        add: entry(signet.name, 1, { role: 'ramp' }),
        cut: entry(crackdown.name),
        reason: 'Ramp is far under target.',
        verdict: 'tradeoff',
      },
      { add: entry(kongming.name), cut: entry(chakrams.name), reason: 'Trade-off: "Sleeping Dragon" pumps the team.' },
      { add: entry(mystery.name), cut: entry(greatPower.name), reason: "Nobody's priced it." },
      { add: entry(clifftop.name), cut: entry(mountain.name), reason: 'Strict upgrade: an untapped dual.' },
    ],
    ...fields,
  };
  const changes = upgradeChanges(deck, index);
  deck.upgrades = deck.upgrades.map((upgrade, position) => ({ ...upgrade, changes: changes[position] }));
  return deck;
}

const ownsSignet = { available: [row(signet, 1)], protected: [] };
const dataFor = (pricing, deck = fixtureDeck(), extra = {}) =>
  upgradeReportData({ deck, slug: 'iroas-test', index, collections: ownsSignet, pricing, now: NOW, ...extra });

describe('verdictOf', () => {
  it('reads the verdict field, else the reason’s prefix, dropping a prefix that agrees', () => {
    expect(verdictOf({ reason: 'Strict upgrade: better.' })).toEqual({ verdict: 'strict', reason: 'better.' });
    expect(verdictOf({ reason: 'Trade-off: costs more.' })).toEqual({ verdict: 'tradeoff', reason: 'costs more.' });
    expect(verdictOf({ reason: 'tradeoff — costs more.' })).toEqual({ verdict: 'tradeoff', reason: 'costs more.' });
    expect(verdictOf({ reason: 'Plain reason.', verdict: 'strict' })).toEqual({
      verdict: 'strict',
      reason: 'Plain reason.',
    });
    expect(verdictOf({ reason: 'Trade-off: x', verdict: 'strict' })).toEqual({
      verdict: 'strict',
      reason: 'Trade-off: x',
    });
    expect(verdictOf({ reason: 'No verdict here.' })).toEqual({ verdict: null, reason: 'No verdict here.' });
  });
});

describe('changeTone', () => {
  it.each([
    ['ramp', 1, 'good'],
    ['ramp', -1, 'bad'],
    ['lands', 1, 'good'],
    ['lands', -1, 'bad'],
    ['plan_equipment', 2, 'good'],
    ['plan_equipment', -1, 'bad'],
    ['white_sources', 1, 'good'],
    ['white_sources', -1, 'neutral'],
    ['mana_value', -2, 'good'],
    ['mana_value', 1, 'bad'],
    ['white_pips', 1, 'neutral'],
    ['red_pips', -1, 'neutral'],
    ['game_changers', 1, 'neutral'],
  ])('%s %i is %s', (stat, delta, tone) => {
    expect(changeTone(stat, delta)).toBe(tone);
  });
});

describe('upgradeReportData', () => {
  it('measures before and after with deck_stats’s numbers, and plan totals as the changes sum', () => {
    const deck = fixtureDeck();
    const data = dataFor('all', deck);
    expect(data.before.stats).toEqual(measuredStats(deck, index));
    expect(data.after.stats).toEqual(measuredStats(upgradesMade(deck), index));
    expect(data.before.curve).toEqual([0, 0, 1, 0, 4, 0, 1, 0]);
    expect(data.after.curve).toEqual([0, 1, 2, 0, 2, 0, 1, 0]);
    expect(data.after.lands).toBe(93);
    expect(data.after.sources).toMatchObject({ R: 46, W: 48 });
    expect(data.plan).toEqual(planTotals(deck, index));
    for (const item of data.plan) {
      const summed = deck.upgrades.reduce((sum, upgrade) => sum + (upgrade.changes[item.key] ?? 0), 0);
      expect(item.before + summed, item.key).toBe(item.after);
    }
    const ramp = data.rows.find((row) => row.role === 'ramp');
    expect(ramp).toMatchObject({ before: 0, after: 1, min: 9, max: 12, status: 'under' });
    expect(data.rows.find((row) => row.role === 'protection')).toMatchObject({ min: null, status: null });
    expect(data.rows.at(-1)).toMatchObject({ role: 'lands', before: 93, after: 93, targetSource: 'Karsten' });
  });

  it('keeps the upgrades in saved order with their roles, verdicts, reasons and changes as chips', () => {
    const data = dataFor('all');
    expect(data.swaps.map((swap) => [swap.add.name, swap.cut.name, swap.roles, swap.verdict, swap.reason])).toEqual([
      ['Swords to Plowshares', 'Battle Menu', ['removal'], 'strict', 'Swords exiles any creature for W.'],
      ['Arcane Signet', 'Crackdown Construct', ['ramp'], 'tradeoff', 'Ramp is far under target.'],
      [
        'Kongming, "Sleeping Dragon"',
        "Dancer's Chakrams",
        ['synergy'],
        'tradeoff',
        '"Sleeping Dragon" pumps the team.',
      ],
      ['Mystery Card', 'With Great Power . . .', ['synergy'], null, "Nobody's priced it."],
      ['Clifftop Retreat', 'Mountain', ['land'], 'strict', 'an untapped dual.'],
    ]);
    expect(data.swaps[0].changes).toEqual([{ stat: 'mana_value', delta: -1, label: 'mana value −1', tone: 'good' }]);
    const signetChips = Object.fromEntries(data.swaps[1].changes.map((chip) => [chip.stat, chip.tone]));
    expect(signetChips).toMatchObject({ ramp: 'good', synergy: 'bad', mana_value: 'good' });
    expect(data.swaps[4].changes).toEqual([
      { stat: 'white_sources', delta: 1, label: 'white sources +1', tone: 'good' },
    ]);
  });

  it('prices every add with pricing all, counting unknown prices apart and never as zero', () => {
    const { swaps, totals } = dataFor('all');
    expect(swaps.map((swap) => [swap.price.status, swap.price.cents ?? null])).toEqual([
      ['priced', 200],
      ['priced', 50],
      ['priced', 325],
      ['unknown', null],
      ['priced', 100],
    ]);
    expect(totals).toMatchObject({ knownCents: 675, unknown: 1, owned: 0, budgetCents: 500, outcome: 'incomplete' });
    expect(swaps[0].price).toMatchObject({ source: 'TCGplayer', printingId: SWORDS_ID });
  });

  it('prices only what the collection can’t supply with pricing unowned, as deck_upgrades does', () => {
    const deck = fixtureDeck();
    const { swaps, totals } = dataFor('unowned', deck);
    expect(swaps[1].price).toEqual({ status: 'owned', quantity: 0, cents: 0 });
    const adds = new Set(deck.upgrades.map(({ add }) => add.name));
    const purchases = upgradeReport(deck, ownsSignet, index, { now: NOW }).purchases.filter((purchase) =>
      adds.has(purchase.card.name),
    );
    const expected = purchases.reduce(
      (sum, purchase) => sum + (purchase.problem ? 0 : purchase.unitCents * purchase.quantity),
      0,
    );
    expect(totals).toMatchObject({ knownCents: expected, unknown: 1, owned: 1 });
    expect(expected).toBe(625);
  });

  it('reports a fully priced total against the budget', () => {
    const deck = fixtureDeck();
    deck.upgrades = deck.upgrades.filter(({ add }) => add.name !== mystery.name);
    const { totals, headline } = dataFor('unowned', deck);
    expect(totals).toMatchObject({ knownCents: 625, unknown: 0, outcome: 'over' });
    expect(headline).toMatch(/They cost \$6\.25 against a \$5\.00 budget\.$/);
  });

  it('notes two-card combos the upgrades remove or add, and leaves them out when not asked', () => {
    const combo = (id, names) => ({ id, cards: names.map((name) => ({ name })), requires: [], produces: ['Win'] });
    const combos = [
      combo('a', [crackdown.name, nahiri.name]),
      combo('b', [kongming.name, swords.name]),
      combo('c', [kongming.name, swords.name, signet.name]),
    ];
    const data = dataFor('all', fixtureDeck(), { combos });
    expect(data.combos.removed.map((item) => item.id)).toEqual(['a']);
    expect(data.combos.added.map((item) => item.id)).toEqual(['b']);
    expect(dataFor('all').combos).toBeNull();
  });
});

describe('upgradeReportHtml', () => {
  const scripts = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, source]) => source);

  it('escapes every card name, deck name and reason, in text, attributes and the copy list', () => {
    const html = upgradeReportHtml(dataFor('all'));
    expect(html).toContain('<h1>Iroas &#60;Test&#62;</h1>');
    expect(html).not.toContain('Iroas <Test>');
    expect(html).toContain('Kongming, &#34;Sleeping Dragon&#34;');
    expect(html).not.toMatch(/Kongming, "Sleeping/);
    expect(html).toContain('Dancer&#39;s Chakrams');
    expect(html).not.toContain("Dancer's");
    expect(html).toContain('With Great Power . . .');
    expect(html).toContain('Nobody&#39;s priced it.');
    const list = /<textarea id="list"[^>]*>([^<]*)<\/textarea>/.exec(html)[1];
    expect(list.split('\n')).toEqual([
      '1 Kongming, &#34;Sleeping Dragon&#34;',
      '1 Swords to Plowshares',
      '1 Clifftop Retreat',
      '1 Arcane Signet',
      '1 Mystery Card',
    ]);
  });

  it('has every section, the mana symbols its costs need, and script that parses', () => {
    const html = upgradeReportHtml(dataFor('all'));
    for (const id of ['top', 'curve', 'roles', 'colors', 'hands', 'swaps', 'buy']) {
      expect(html, id).toContain(`id="${id}"`);
    }
    for (const symbol of ['ms-W', 'ms-2', 'ms-R']) expect(html, symbol).toContain(`<symbol id="${symbol}"`);
    for (const source of scripts(html)) expect(() => new vm.Script(source)).not.toThrow();
    expect(html).toContain('1 unknown');
    expect(html).toMatch(/1 price is unknown and not counted/);
    expect(html).toMatch(/<b>Karsten’s land count<\/b> ~[\d.]+ → ~[\d.]+, counting 0 → 1 cheap ramp and draw spells/);
    expect(html).toContain('<span class="value">0 → 1 <em>under</em> <small>target 9–12</small></span>');
  });

  it('counts protected copies of an add with pricing unowned, never naming their binders', () => {
    const collections = {
      available: [row(signet, 1, { collection: 'Trade binder' })],
      protected: [row(swords, 1, { collection: 'Secret built deck' })],
    };
    const unowned = dataFor('unowned', fixtureDeck(), { collections });
    const held = unowned.swaps.find((swap) => swap.add.name === swords.name);
    expect(held.copies).toEqual({ availableIn: [], protectedIn: [{ name: 'Secret built deck', copies: 1 }] });
    expect(unowned.swaps.find((swap) => swap.add.name === signet.name).copies.availableIn).toEqual([
      { name: 'Trade binder', copies: 1 },
    ]);
    const html = upgradeReportHtml(unowned);
    expect(html).toContain(' (+1 protected)</span>');
    expect(html).toContain('1 more in protected binders');
    for (const name of ['Secret built deck', 'Trade binder']) expect(html).not.toContain(name);
    // Priced as if every add were bought, the page shows no ownership at all.
    expect(upgradeReportHtml(dataFor('all', fixtureDeck(), { collections }))).not.toContain('protected');
  });

  it('draws generic numbers above 4, X, colorless and hybrid symbols', () => {
    const data = dataFor('all');
    data.swaps[0].add.manaCost = bigX.manaCost;
    data.swaps[1].add.manaCost = nahiri.manaCost;
    const html = upgradeReportHtml(data);
    for (const symbol of ['ms-X', 'ms-5', 'ms-C', 'ms-R-W']) expect(html, symbol).toContain(`<symbol id="${symbol}"`);
    expect(html).toContain('aria-label="red or white"');
  });

  it('links Scryfall’s image files, never its API, and falls back to the name without an image', () => {
    const html = upgradeReportHtml(dataFor('all'), { images: 'link' });
    expect(html).toContain(`src="${imageUrl(SWORDS_ID, 'small')}"`);
    expect(imageUrl(SWORDS_ID, 'small')).toBe(`https://cards.scryfall.io/small/front/0/a/${SWORDS_ID}.jpg`);
    expect(html).not.toContain('api.scryfall.com');
    // Fixture cards' IDs aren't Scryfall IDs, so they get only the name tile.
    expect(html).toContain('<span class="thumb cut" title="Battle Menu"><span class="tile">Battle Menu</span></span>');
  });

  it('inlines embedded images and links none', () => {
    const embedded = new Map([[SWORDS_ID, 'data:image/jpeg;base64,AAAA']]);
    const html = upgradeReportHtml(dataFor('all'), { images: 'embed', embedded });
    expect(html).toContain('<img src="data:image/jpeg;base64,AAAA"');
    expect(html).not.toContain('cards.scryfall.io');
  });
});
