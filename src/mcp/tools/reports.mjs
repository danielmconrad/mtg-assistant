// upgrade_report: a page showing a deck before and after its saved upgrades, delivered as a signed
// download link (src/downloads.mjs builds it when opened), with the headline numbers as text.
import { z } from 'zod';
import { readConfig } from '../../config.mjs';
import { DOWNLOAD_PURPOSE, DOWNLOAD_TTL_MS, MAX_DOWNLOAD_USES } from '../../downloads.mjs';
import { LinkKeyMissing, signLink } from '../../links.mjs';
import { IMAGE_MODES, PRICING_MODES, money } from '../../report/upgrade-data.mjs';
import { REPORT_KIND, loadUpgradeReport } from '../../report/upgrade-report.mjs';
import { slug } from './decks.mjs';
import { ToolError, staleDataWarning, textResult } from './shared.mjs';

const percent = (chance) => `${Math.round(chance * 100)}%`;
const arrow = (before, after) => (before === after ? `${after}` : `${before} → ${after}`);
const average = (value) => (value === null ? 'n/a' : value.toFixed(2));

function summaryLines(data) {
  const { before, after, totals, rows } = data;
  const role = (name) => arrow(before.roles.get(name) ?? 0, after.roles.get(name) ?? 0);
  const targets = rows
    .filter((row) => row.min !== null && row.role !== 'lands')
    .map((row) => `${row.role} ${arrow(row.before, row.after)}${row.status === 'within' ? '' : ` (${row.status})`}`);
  const hand =
    before.openingHand && after.openingHand
      ? `, opening 7 with a ramp card ${arrow(percent(before.openingHand.someRamp), percent(after.openingHand.someRamp))}`
      : '';
  const budget =
    totals.budgetCents === null
      ? ' (no budget set)'
      : ` of a ${money(totals.budgetCents, totals.budgetCurrency)} budget${totals.outcome === 'incomplete' ? '' : `, ${totals.outcome}`}`;
  return [
    `${data.deck.name}: ${data.swaps.length} upgrade swap${data.swaps.length === 1 ? '' : 's'}, priced ${data.pricing === 'all' ? 'as if every add were bought' : 'for the adds the collection can’t supply'}.`,
    data.headline,
    `Before → after: ramp ${role('ramp')}, draw ${role('draw')}${hand}, average mana value ${arrow(average(before.averageManaValue), average(after.averageManaValue))}, lands ${arrow(before.lands, after.lands)}.`,
    ...(targets.length ? [`Role targets: ${targets.join(', ')}.`] : []),
    `Cost: ${money(totals.knownCents, totals.currency)}${totals.unknown ? ` in known prices, ${totals.unknown} unknown` : ''}${budget}${totals.owned ? `; ${totals.owned} adds owned` : ''}.`,
  ];
}

async function upgradeReportTool(args, { db, user, env, now }) {
  const { meta, data } = await loadUpgradeReport(db, user, args.slug, { pricing: args.pricing, now });
  if (!data) {
    return textResult([
      `${args.slug} has no saved upgrades, so there is no report to make. update_deck’s add_upgrade records them.`,
    ]);
  }
  let signed;
  try {
    signed = await signLink(
      env.DOWNLOAD_SIGNING_KEY,
      DOWNLOAD_PURPOSE,
      { user: user.id, report: REPORT_KIND, deck: args.slug, pricing: args.pricing, images: args.images },
      { now, ttlMs: DOWNLOAD_TTL_MS },
    );
  } catch (error) {
    if (error instanceof LinkKeyMissing) throw new ToolError('Downloads are not set up on this server yet.');
    throw error;
  }
  const url = new URL('/download', readConfig(env).origin);
  url.searchParams.set('token', signed.token);
  const lines = [
    ...summaryLines(data),
    '',
    `Download the page (HTML, images ${args.images === 'embed' ? 'embedded, so it works offline' : 'linked from Scryfall'}):`,
    url.toString(),
    `The link expires at ${new Date(signed.claims.exp).toISOString().slice(11, 16)} UTC (${DOWNLOAD_TTL_MS / 60_000} minutes) and works ${MAX_DOWNLOAD_USES} times. It opens only in a browser signed in through Cloudflare Access as ${user.email}. The page is built when it's opened, so it shows the deck as it is then, and asks Commander Spellbook for combos the upgrades remove or add.`,
  ];
  const warnings = [
    ...(data.totals.unknown
      ? [
          `No recent price for ${data.swaps
            .filter((swap) => swap.price.status === 'unknown')
            .map((swap) => swap.add.name)
            .join(', ')}; the total leaves them out`,
        ]
      : []),
    ...data.swaps
      .filter((swap) => !swap.changes)
      .map((swap) => `${swap.add.name}: changes not recorded yet; any update_deck save records them`),
    ...data.problems,
    staleDataWarning(meta, now),
  ].filter(Boolean);
  return textResult(lines, warnings);
}

export const REPORT_TOOLS = [
  {
    name: 'upgrade_report',
    title: 'Upgrade report',
    description:
      'A link to a visual HTML page of a deck before and after its saved upgrades: curve, roles against targets, colors, opening hands, plan coverage, the lowest legal bracket and two-card combos removed or added, every swap in buying order with its reason, verdict, changes, price and card images, and a shopping list against the budget. The text answer has the headline numbers. pricing unowned (the default) prices only the adds the collection can’t supply, as deck_upgrades does; all prices every add. images link uses Scryfall’s image files; embed inlines them so the page works where remote images are blocked.',
    schema: z
      .object({
        slug,
        pricing: z
          .enum(PRICING_MODES)
          .default('unowned')
          .describe('unowned: only adds the available collection can’t supply; all: every add as a purchase'),
        images: z
          .enum(IMAGE_MODES)
          .default('link')
          .describe(
            'link: Scryfall’s image files; embed: images inside the page, for offline use or a Claude artifact',
          ),
      })
      .strict(),
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true, destructiveHint: false },
    handler: upgradeReportTool,
  },
];
