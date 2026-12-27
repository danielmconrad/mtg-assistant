// upgrade_report: a page showing a deck before and after its saved upgrades, frozen into a link anyone
// can view in a browser (src/shares.mjs), with the headline numbers as text. It's never a download: the
// link is what people pass around. list_shares and revoke_share manage those links.
import { z } from 'zod';
import { readConfig } from '../../config.mjs';
import { copiesNote } from '../../core/collection.mjs';
import { PRICING_MODES, money } from '../../report/upgrade-data.mjs';
import { REPORT_KIND, buildUpgradePage } from '../../report/upgrade-report.mjs';
import { MAX_SHARES, SHARE_DAYS, createShare, listShares, revokeShare, shareUrl } from '../../shares.mjs';
import { slug } from './decks.mjs';
import { ToolError, staleDataWarning, textResult } from './shared.mjs';

const percent = (chance) => `${Math.round(chance * 100)}%`;
const arrow = (before, after) => (before === after ? `${after}` : `${before} → ${after}`);
const average = (value) => (value === null ? 'n/a' : value.toFixed(2));

function summaryLines(data) {
  const { before, after, totals, rows } = data;
  const turn = (median) => (median === null ? 'after turn 10' : `turn ${median}`);
  const casting = after.castable
    .map(
      ({ name, median }, position) =>
        `, ${name} cast on ${arrow(turn(before.castable[position]?.median ?? null), turn(median))} (median)`,
    )
    .join('');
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
    `Before → after: ramp by rules text ${arrow(before.rampByText, after.rampByText)}, card advantage ${arrow(before.cardAdvantage, after.cardAdvantage)}${hand}${casting}, average mana value ${arrow(average(before.averageManaValue), average(after.averageManaValue))}, lands ${arrow(before.lands, after.lands)}.`,
    ...(targets.length ? [`Role targets: ${targets.join(', ')}.`] : []),
    `Cost: ${money(totals.knownCents, totals.currency)}${totals.unknown ? ` in known prices, ${totals.unknown} unknown` : ''}${budget}${totals.owned ? `; ${totals.owned} adds owned` : ''}.`,
    ...ownedAddLines(data.swaps),
  ];
}

// The adds the person has copies of, by binder, protected ones (other built decks, precons) marked:
// for them only, since the page never names binders.
function ownedAddLines(swaps) {
  const held = swaps.filter(({ copies }) => copies.availableIn.length || copies.protectedIn.length);
  if (!held.length) return [];
  const seen = new Set();
  const unique = held.filter(({ add }) => !seen.has(add.name) && seen.add(add.name));
  return [
    'Your copies of the adds (protected ones never supply this deck):',
    ...unique.map(({ add, copies }) => `  ${add.name}: ${copiesNote(copies)}`),
  ];
}

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const noUpgrades = (slug) =>
  textResult([`${slug} has no saved upgrades, so there is no report to make. update_deck’s add_upgrade records them.`]);

async function upgradeReportTool(args, { user, env, now }) {
  const expiresAt = now + args.days * 86_400_000;
  const page = await buildUpgradePage(env, user, args.slug, {
    pricing: args.pricing,
    images: 'embed',
    now,
    note: `Shared snapshot; the link stops working ${day(expiresAt)}`,
  });
  if (!page.html) return noUpgrades(args.slug);
  const { data, meta, comboProblem } = page.loaded;
  const share = await createShare(env, user.id, {
    kind: REPORT_KIND,
    deckSlug: args.slug,
    title: `${data.deck.name}: upgrades`,
    pricing: args.pricing,
    html: page.html,
    days: args.days,
    now,
  });
  if (share.problem === 'too many') {
    throw new ToolError(
      `You have ${MAX_SHARES} shared pages already; revoke_share one that's done with (list_shares lists them).`,
    );
  }
  if (share.problem) throw new ToolError('The page is too big to share.');
  return textResult(
    [
      ...summaryLines(data),
      '',
      'The page (a snapshot as of now, with its images inside it):',
      shareUrl(readConfig(env).origin, share.key),
      `Anyone with this link can open it, without signing in, until ${day(share.expiresAt)} (${args.days} days). It shows this deck and its upgrades as they are now; later edits don't change it. It shows no binders, purchase prices or anything else of yours. revoke_share with id ${share.id} takes it down at once. The link can't be shown again, so keep it.`,
    ],
    [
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
      ...(args.pricing === 'unowned'
        ? ['Priced for the adds you can’t supply, so the page shows which adds you already own']
        : []),
      ...(page.failedImages ? [`${page.failedImages} card images couldn’t be fetched; their names show instead`] : []),
      ...(comboProblem ? [`No combo rows: ${comboProblem}`] : []),
      staleDataWarning(meta, now),
    ].filter(Boolean),
  );
}

async function listSharesTool(_args, { user, env, now }) {
  const shares = await listShares(env, user.id, now);
  if (!shares.length) return textResult(['No shared pages.']);
  return textResult([
    `${shares.length} shared page${shares.length === 1 ? '' : 's'} (of at most ${MAX_SHARES}), newest first:`,
    ...shares.map(
      (share) =>
        `- ${share.id}: ${share.title} (${share.deck_slug}, priced ${share.pricing}), shared ${day(share.created_at)}, expires ${day(share.expires_at)}, ${share.views} view${share.views === 1 ? '' : 's'}${share.last_viewed_at ? `, last ${day(share.last_viewed_at)}` : ''}`,
    ),
    'Links can’t be shown again; upgrade_report makes a new one.',
  ]);
}

async function revokeShareTool(args, { user, env }) {
  if (!(await revokeShare(env, user.id, args.id))) {
    throw new ToolError(`No shared page with id ${args.id}; list_shares lists yours`);
  }
  return textResult([`Revoked ${args.id}: its link no longer opens.`]);
}

export const REPORT_TOOLS = [
  {
    name: 'upgrade_report',
    title: 'Upgrade report',
    description: `A link to a visual page of a deck before and after its saved upgrades, which anyone with the link can view in a browser, with no sign-in or download: curve, roles against targets, colors, opening hands, plan coverage, the lowest legal bracket and two-card combos removed or added, every swap in buying order with its reason, verdict, changes, price and card images, and a shopping list against the budget. The text answer has the headline numbers. It's a snapshot taken now with its images inside it, so later edits don't change it (make a new one to see them), and it holds nothing but that deck's page. It lasts days (default ${SHARE_DAYS.default}, at most ${SHARE_DAYS.max}); revoke_share takes it down sooner. pricing all (the default) prices every add, so the page doesn't show which cards the person owns; unowned prices only the adds the collection can’t supply, as deck_upgrades does, and shows which adds they own.`,
    schema: z
      .object({
        slug,
        pricing: z
          .enum(PRICING_MODES)
          .default('all')
          .describe(
            'all: every add as a purchase (hides what you own); unowned: only adds the collection can’t supply',
          ),
        days: z.number().int().min(1).max(SHARE_DAYS.max).default(SHARE_DAYS.default).describe('Days the link works'),
      })
      .strict(),
    annotations: { readOnlyHint: false, openWorldHint: true, idempotentHint: false, destructiveHint: false },
    handler: upgradeReportTool,
  },
  {
    name: 'list_shares',
    title: 'List shared pages',
    description:
      'The person’s live shared pages: id, deck, pricing, when shared and when each expires, and how often it was viewed. The links themselves can’t be shown again.',
    schema: z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true, destructiveHint: false },
    handler: listSharesTool,
  },
  {
    name: 'revoke_share',
    title: 'Revoke a shared page',
    description:
      'Takes down one of the person’s shared pages by its id (from upgrade_report or list_shares); its link stops working at once.',
    schema: z
      .object({
        id: z
          .string()
          .regex(/^[A-Za-z0-9_-]{12}$/)
          .describe('The shared page’s id'),
      })
      .strict(),
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true, destructiveHint: true },
    handler: revokeShareTool,
  },
];
