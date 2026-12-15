// The upgrade report from a person's saved deck: its data (for upgrade_report's summary) and its page
// (built when the signed link is opened, as collection downloads are, and never stored).
import { comboQuestion, upgradeReportData } from './upgrade-data.mjs';
import { upgradeReportHtml } from './upgrade-html.mjs';
import { embedImages } from './images.mjs';
import { combosAmong } from '../mcp/tools/combos.mjs';
import { commanderPages, deckContext } from '../mcp/tools/decks.mjs';
import { ToolError } from '../mcp/tools/shared.mjs';

export const REPORT_KIND = 'upgrades';

// The report's data for one of the person's decks, or { data: null } when it has no upgrades. With
// withCombos, Commander Spellbook is asked once about the deck's cards and its adds together; if it
// can't be, the combo rows are left out and comboProblem says why.
export async function loadUpgradeReport(db, user, slug, { pricing, now, env, withCombos = false }) {
  const { deck, index, meta, collections } = await deckContext(db, user.id, slug, { withCollections: true });
  if (!deck.upgrades?.length) return { deck, meta, data: null };
  const pages = await commanderPages(db, deck, index);
  let combos = null;
  let comboProblem = null;
  if (withCombos) {
    try {
      combos = await combosAmong(env, user, comboQuestion(deck));
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      comboProblem = error.message;
    }
  }
  try {
    const data = upgradeReportData({ deck, slug, index, collections, pages, combos, pricing, now });
    return { deck, meta, data, comboProblem };
  } catch (error) {
    throw new ToolError(error.message);
  }
}

const safeFileName = (slug) => slug.replace(/[^a-z0-9-]/g, '_');

// The whole page for one of the person's decks, with combos and (for embed) its images, as
// { html, loaded, failedImages }, or { html: null, loaded } when the deck has no upgrades. Throws
// ToolError for a missing deck.
export async function buildUpgradePage(env, user, slug, { pricing, images, now, note = null }) {
  const loaded = await loadUpgradeReport(env.DB, user, slug, { pricing, now, env, withCombos: true });
  const { data } = loaded;
  if (!data) return { html: null, loaded };
  const { images: embedded, failed } =
    images === 'embed'
      ? await embedImages(data.swaps.flatMap((swap) => [swap.cut.printingId, swap.add.printingId]))
      : { images: new Map(), failed: 0 };
  return { html: upgradeReportHtml(data, { images, embedded, note }), loaded, failedImages: failed };
}

// The page for a download link's claims ({ user, report, deck, pricing, images }), or null when the
// deck is gone or has no upgrades any more.
export async function upgradeReportFile(env, claims, now) {
  let page;
  try {
    page = await buildUpgradePage(env, { id: claims.user }, claims.deck, {
      pricing: claims.pricing,
      images: claims.images,
      now,
    });
  } catch (error) {
    if (error instanceof ToolError) return null;
    throw error;
  }
  if (!page.html) return null;
  return {
    body: page.html,
    name: `${safeFileName(claims.deck)}-upgrades.html`,
    type: 'text/html; charset=utf-8',
  };
}
