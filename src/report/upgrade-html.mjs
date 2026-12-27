// upgrade_report's page: one self-contained HTML file in mtg-manager's full-art card look
// (src/theme/), from upgradeReportData's data. Charts are HTML bars with percentage sizes; the only
// script fits the page to wide windows, falls back from a missing image to the card's name, and copies
// the shopping list. Every value from the data is escaped.
import { escapeHtml as e } from '../http.mjs';
import { CHEAP_MANA_VALUE, CURVE_TOP_BUCKET, MANA_SYMBOLS, OPENING_HAND } from '../core/stats.mjs';
import { manaSymbols, MANA_CSS } from '../theme/mana.mjs';
import { BASE_CSS, FONTS_CSS, ZOOM_TO_FIT_SCRIPT } from '../theme/style.mjs';
import { imageUrl } from './images.mjs';
import { money } from './upgrade-data.mjs';

const SECTIONS = [
  ['curve', 'Curve'],
  ['roles', 'Roles'],
  ['colors', 'Colors'],
  ['hands', 'Hands'],
  ['swaps', 'Swaps'],
  ['buy', 'Buy'],
];
const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
const VERDICTS = { strict: 'Strict upgrade', tradeoff: 'Trade-off' };
const STATUS_WORDS = { under: 'under', over: 'over' };

const percent = (chance) => `${Math.round(chance * 100)}%`;
const share = (value, of) => (of > 0 ? `${((100 * value) / of).toFixed(2)}%` : '0%');
const arrow = (before, after) => (before === after ? `${after}` : `${before} → ${after}`);
const averageText = (value) => (value === null ? 'n/a' : value.toFixed(2));
const range = ({ min, max }) => (max === null ? `${min}+` : `${min}–${max}`);
const scryfallSearch = (name) => `https://scryfall.com/search?q=${encodeURIComponent(`!"${name}"`)}`;

// How many copies of an add protected binders hold, as "1 protected": never their names, which stay
// private. Shown only when the page shows ownership (pricing unowned).
const protectedCount = (swap) => swap.copies?.protectedIn.reduce((sum, { copies }) => sum + copies, 0) ?? 0;
const protectedNote = (swap, pricing) =>
  pricing === 'unowned' && protectedCount(swap) ? ` (+${protectedCount(swap)} protected)` : '';
const protectedTitle = (swap, pricing) =>
  pricing === 'unowned' && protectedCount(swap)
    ? `; ${protectedCount(swap)} more in protected binders, such as built decks, which this deck doesn't use`
    : '';

function priceText(price, currency) {
  if (price.status === 'owned') return 'Owned';
  if (price.status === 'unknown') return 'Price unknown';
  const each = price.quantity > 1 ? ` (${price.quantity} × ${money(price.unitCents, currency)})` : '';
  return `${money(price.cents, currency)}${each}`;
}

function priceTitle(price) {
  if (price.status === 'owned') return 'The available collection supplies it';
  if (price.status === 'unknown') return price.problem;
  const owned = price.owned ? `; ${price.owned} owned` : '';
  return `Cheapest recent price: ${price.source}${price.date ? `, ${price.date}` : ''}${owned}`;
}

function totalText(totals) {
  const known = money(totals.knownCents, totals.currency);
  const unknown = totals.unknown ? ` + ${totals.unknown} unknown` : '';
  const budget = totals.budgetCents === null ? '' : ` / ${money(totals.budgetCents, totals.budgetCurrency)}`;
  return `${known}${unknown}${budget}`;
}

// A card thumbnail: the image over a parchment tile with the card's name, which shows when the image is
// missing or fails.
function thumb(card, { images, embedded, className = '' }) {
  const fallback = `<span class="tile">${e(card.name)}</span>`;
  let image = '';
  if (images === 'embed') {
    const uri = embedded.get(card.printingId);
    if (uri) image = `<img src="${e(uri)}" alt="" decoding="async" />`;
  } else {
    const small = imageUrl(card.printingId, 'small');
    const normal = imageUrl(card.printingId, 'normal');
    if (small) {
      image = `<img src="${e(small)}" srcset="${e(small)} 146w, ${e(normal)} 488w" sizes="(min-width: 600px) 104px, 76px" alt="" loading="lazy" decoding="async" />`;
    }
  }
  return `<span class="thumb${className}" title="${e(card.name)}">${fallback}${image}</span>`;
}

function header(data, mana) {
  const { deck, before, after, swaps, totals } = data;
  const commanders = deck.commanders.map((card) => card.name).join(' + ');
  const turn = (median) => (median === null ? 'late' : `turn ${median}`);
  const casting = after.castable.map(({ name, median }, position) => [
    arrow(turn(before.castable[position]?.median ?? null), turn(median)),
    `${after.castable.length > 1 ? `${name.split(',')[0]} ` : ''}cast on (median)`,
  ]);
  const readout = [
    [arrow(before.rampByText, after.rampByText), 'ramp by rules text'],
    [arrow(before.cardAdvantage, after.cardAdvantage), 'card advantage'],
    ...casting,
    ...(after.openingHand && before.openingHand
      ? [
          [
            arrow(percent(before.openingHand.someRamp), percent(after.openingHand.someRamp)),
            `opening ${OPENING_HAND} with ramp`,
          ],
        ]
      : []),
    [arrow(averageText(before.averageManaValue), averageText(after.averageManaValue)), 'average mana value'],
    [totalText(totals), totals.budgetCents === null ? 'total cost' : 'cost / budget'],
  ];
  const tags = [...(deck.table ? [`Table: ${deck.table}`] : []), ...deck.engine.map((tag) => `Engine: ${tag}`)];
  return `<header class="wrap" id="top">
<p class="eyebrow">Upgrade report · ${e(commanders || deck.format)} · <span class="nowrap">${e(data.generatedAt)}</span></p>
<div class="titlebar frame"><div class="plaque"><h1>${e(deck.name)}</h1><span class="count" title="Upgrade swaps">${swaps.length}</span></div></div>
<p class="lede">${e(data.headline)}</p>
<ul class="readout">${readout.map(([value, label]) => `<li><b>${e(value)}</b>${e(label)}</li>`).join('')}</ul>
${deck.commanders.length ? `<p class="commanders">${deck.commanders.map((card) => `<span>${e(card.name)} ${mana.cost(card.manaCost)}</span>`).join('')}</p>` : ''}
${deck.primer ? `<p class="primer">${e(deck.primer)}</p>` : ''}
${tags.length ? `<ul class="tags">${tags.map((tag) => `<li>${e(tag)}</li>`).join('')}</ul>` : ''}
</header>`;
}

function nav() {
  const arrowIcon =
    '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 10.5V2M2.2 5.6 6 1.8l3.8 3.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return `<nav class="bar" aria-label="Sections"><div class="wrap"><div class="jumps"><a class="top" href="#top">${arrowIcon}Top</a>${SECTIONS.map(
    ([id, label]) => `<a href="#${id}">${label}</a>`,
  ).join('')}</div></div></nav>`;
}

const legend = `<p class="legend"><span class="key before"></span>Before <span class="key after"></span>After upgrades</p>`;

function curveSection(data) {
  const { before, after } = data;
  const top = Math.max(1, ...before.curve, ...after.curve);
  const columns = before.curve
    .map((count, value) => {
      const label = value === CURVE_TOP_BUCKET ? `${value}+` : `${value}`;
      const bar = (side, n) =>
        `<span class="vbar ${side}" style="height:${share(n, top)}"><span class="num">${n}</span></span>`;
      return `<div class="col" role="listitem" aria-label="Mana value ${label}: ${count} before, ${after.curve[value]} after"><div class="bars">${bar('before', count)}${bar('after', after.curve[value])}</div><span class="mv">${label}</span></div>`;
    })
    .join('');
  return `<section id="curve" class="panel"><h2>Mana curve</h2>${legend}
<div class="curve" role="list">${columns}</div>
<p class="caption">${e(data.curveSentence)} Nonland average: ${e(arrow(averageText(before.averageManaValue), averageText(after.averageManaValue)))}.</p></section>`;
}

// A row of before and after bars on a shared scale, with the target range as a band behind them.
function barRow({ label, before, after, min = null, max = null, status = null, note = '' }, top) {
  const band =
    min === null
      ? ''
      : `<span class="band" style="left:${share(min, top)};width:${share((max ?? top) - min, top)}" title="Target ${e(range({ min, max }))}"></span>`;
  const off = status === 'under' || status === 'over';
  const target = min === null ? '' : ` <small>target ${e(range({ min, max }))}${note ? ` (${e(note)})` : ''}</small>`;
  return `<li class="hrow${off ? ' off' : ''}"><span class="label">${e(label)}</span><span class="track">${band}<span class="hbar before" style="width:${share(before, top)}"></span><span class="hbar after" style="width:${share(after, top)}"></span></span><span class="value">${e(arrow(before, after))}${off ? ` <em>${e(STATUS_WORDS[status])}</em>` : ''}${target}</span></li>`;
}

function rolesSection(data) {
  const { rows, plan, before, after, combos } = data;
  const top = Math.max(1, ...rows.flatMap((row) => [row.before, row.after, row.max ?? row.min ?? 0]));
  const roleList = rows
    .map((row) =>
      barRow(
        {
          label: row.role,
          before: row.before,
          after: row.after,
          min: row.min,
          max: row.max,
          status: row.status,
          note:
            row.role === 'lands' && row.targetSource === 'Karsten' ? `Karsten ~${after.suggestedLands.toFixed(1)}` : '',
        },
        top,
      ),
    )
    .join('');
  const source = after.targets.source
    ? `Role targets from the ${after.targets.source === 'role_targets' ? 'deck’s role_targets' : after.targets.source}.`
    : 'The deck sets no role targets.';
  const planTop = Math.max(1, ...plan.flatMap((item) => [item.before, item.after]));
  const planBlock = plan.length
    ? `<h3>Plan coverage</h3><p class="caption">Cards feeding each engine tag, commander theme and tribe.</p><ul class="hrows">${plan
        .map((item) => barRow({ label: item.name, before: item.before, after: item.after }, planTop))
        .join('')}</ul>`
    : '';
  const karsten = (side) => `~${side.suggestedLands.toFixed(1)}`;
  const lands =
    before.suggestedLands === null || after.suggestedLands === null
      ? ''
      : `<p class="facts"><b>Karsten’s land count</b> ${e(arrow(karsten(before), karsten(after)))}, counting ${e(arrow(before.cheapRampAndDraw, after.cheapRampAndDraw))} cheap ramp and draw spells (mana value ${CHEAP_MANA_VALUE} or less)</p>`;
  const bracket =
    before.bracket === null
      ? ''
      : `<p class="facts"><b>Lowest legal bracket</b> ${e(arrow(before.bracket, after.bracket))}</p>`;
  const comboLine = (label, items) =>
    items.length
      ? `<p class="facts"><b>${label}</b> ${items.map((combo) => `${e(combo.cards.join(' + '))}${combo.produces.length ? ` (${e(combo.produces.join('; '))})` : ''}`).join('; ')}</p>`
      : `<p class="facts"><b>${label}</b> none</p>`;
  const comboBlock = combos
    ? `${comboLine('Two-card combos removed', combos.removed)}${comboLine('Two-card combos added', combos.added)}`
    : '';
  return `<section id="roles" class="panel"><h2>Roles</h2>${legend}<ul class="hrows">${roleList}</ul>
<p class="caption">${e(source)} Lands count land cards; the band is the target range.</p>${planBlock}${lands}${bracket}${comboBlock}</section>`;
}

function stacked(label, counts) {
  const total = MANA_SYMBOLS.reduce((sum, color) => sum + counts[color], 0);
  const segments = MANA_SYMBOLS.filter((color) => counts[color] > 0)
    .map(
      (color) =>
        `<span class="seg c${color}" style="width:${share(counts[color], total)}" title="${COLOR_NAMES[color]} ${counts[color]}">${color} ${counts[color]}</span>`,
    )
    .join('');
  return `<div class="stack"><span class="label">${e(label)}</span><span class="segs">${segments || '<span class="seg empty">none</span>'}</span></div>`;
}

function colorsSection(data) {
  const { before, after, lands } = data;
  const tile = (land) => {
    const colors = land.colors.filter((color) => MANA_SYMBOLS.includes(color));
    return `<li class="land${land.isNew ? ' new' : ''}" title="${e(`${land.name}: ${colors.join('') || 'no colors'}${land.isNew ? ', added by an upgrade' : ''}`)}"><span class="swatches">${(colors.length ? colors : ['none']).map((color) => `<i class="c${color}"></i>`).join('')}</span><span class="land-name">${land.quantity > 1 ? `${land.quantity} × ` : ''}${e(land.name)}</span></li>`;
  };
  return `<section id="colors" class="panel"><h2>Colors</h2>
<h3>Color pips (nonland)</h3>${stacked('Before', before.pips)}${stacked('After', after.pips)}
<h3>Land color sources</h3>${stacked('Before', before.sources)}${stacked('After', after.sources)}
<h3>Lands after the upgrades</h3><ul class="lands">${lands.map(tile).join('')}</ul>
<p class="caption">Each land shows the colors it makes for this deck; outlined lands are new.</p></section>`;
}

function handsSection(data) {
  const { before, after } = data;
  if (!before.openingHand || !after.openingHand) {
    return `<section id="hands" class="panel"><h2>Opening hands</h2><p class="caption">Too few cards to work out opening-hand odds.</p></section>`;
  }
  const rows = [
    ['0–1 lands', 'fewLands'],
    ['2–4 lands', 'keepableLands'],
    ['5+ lands', 'manyLands'],
    ['A ramp card', 'someRamp'],
  ]
    .map(([label, key]) => {
      const was = before.openingHand[key];
      const now = after.openingHand[key];
      return `<li class="hrow"><span class="label">${label}</span><span class="track"><span class="hbar before" style="width:${(was * 100).toFixed(2)}%"></span><span class="hbar after" style="width:${(now * 100).toFixed(2)}%"></span></span><span class="value">${e(arrow(percent(was), percent(now)))}</span></li>`;
    })
    .join('');
  return `<section id="hands" class="panel"><h2>Opening hands</h2>${legend}<ul class="hrows">${rows}</ul>
<p class="caption">Odds for an opening ${OPENING_HAND} from the mainboard.</p></section>`;
}

function changeChips(changes) {
  if (!changes) return '<p class="meta">Changes not recorded yet; any update_deck save records them.</p>';
  if (!changes.length) return '<p class="meta">Changes no tracked stat.</p>';
  return `<ul class="chips">${changes.map((chip) => `<li class="chip ${chip.tone}">${e(chip.label)}</li>`).join('')}</ul>`;
}

function swapRow(swap, { mana, images, embedded, currency, pricing }) {
  const verdict = swap.verdict
    ? `<span class="verdict ${swap.verdict}">${VERDICTS[swap.verdict]}</span>`
    : '<span class="verdict">No verdict</span>';
  const times = (card) => (card.quantity > 1 ? `${card.quantity} × ` : '');
  const chips = changeChips(swap.changes);
  const roles = swap.roles.map((role) => `<b class="role">${e(role)}</b>`).join('');
  return `<li class="card" id="swap-${swap.position}"><div class="content">
<div class="namebar frame"><div class="plaque"><span class="pos">${swap.position}</span><a class="nm" href="${e(scryfallSearch(swap.add.name))}">${times(swap.add)}${e(swap.add.name)}</a>${mana.cost(swap.add.manaCost)}</div></div>
<div class="typebar"><span class="type">${e(swap.add.typeLine)}</span>${verdict}</div>
<p class="replaces">Replaces <i>${times(swap.cut)}${e(swap.cut.name)}</i></p>
<p class="note">${roles}${e(swap.reason)}</p>
${chips}
<p class="meta"><span class="price ${swap.price.status}" title="${e(priceTitle(swap.price) + protectedTitle(swap, pricing))}">${e(priceText(swap.price, currency) + protectedNote(swap, pricing))}</span></p>
</div><div class="thumbs" aria-hidden="true">${thumb(swap.cut, { images, embedded, className: ' cut' })}<span class="to">→</span>${thumb(swap.add, { images, embedded })}</div></li>`;
}

// The shopping list: every add, most expensive first (owned at 0, unknowns last), and the cards to buy
// as "1 Card Name" lines for Moxfield, Archidekt and store bulk-entry boxes.
function shoppingSection(data) {
  const { swaps, totals } = data;
  const order = (swap) => (swap.price.status === 'unknown' ? -1 : swap.price.cents);
  const sorted = swaps.toSorted((first, second) => order(second) - order(first) || first.position - second.position);
  const rows = sorted
    .map(
      (swap) =>
        `<tr class="${swap.price.status}"><td>${swap.add.quantity > 1 ? `${swap.add.quantity} × ` : ''}${e(swap.add.name)}</td><td class="amount" title="${e(priceTitle(swap.price) + protectedTitle(swap, data.pricing))}">${e(priceText(swap.price, totals.currency) + protectedNote(swap, data.pricing))}</td></tr>`,
    )
    .join('');
  const toBuy = sorted.filter((swap) => swap.price.status !== 'owned');
  const lines = toBuy.map((swap) => `${swap.price.quantity || swap.add.quantity} ${swap.add.name}`).join('\n');
  const verdict = { over: ', over it', within: ', within it' }[totals.outcome] ?? '';
  const budget =
    totals.budgetCents === null
      ? ''
      : ` against a ${money(totals.budgetCents, totals.budgetCurrency)} budget${verdict}`;
  const unknown = totals.unknown
    ? `<p class="warn">${totals.unknown} price${totals.unknown === 1 ? ' is' : 's are'} unknown and not counted, so the total is incomplete.</p>`
    : '';
  const pricing =
    data.pricing === 'all'
      ? 'Every add is priced as a purchase.'
      : `Cards the available collection supplies are owned, at no cost${totals.owned ? ` (${totals.owned})` : ''}.`;
  return `<section id="buy" class="about"><h2>Shopping list</h2>
<table class="shop"><tbody>${rows}</tbody><tfoot><tr><th>Total</th><td class="amount">${e(totalText(totals))}</td></tr></tfoot></table>
<p>${e(`${money(totals.knownCents, totals.currency)}${totals.unknown ? ' in known prices' : ''}${budget}.`)} ${e(pricing)} Prices are the cheapest recent ones, as deck_upgrades finds them.</p>${unknown}
${toBuy.length ? `<p class="copy"><button type="button" id="copy">Copy list</button> <span id="copied" role="status"></span></p><textarea id="list" readonly hidden rows="${Math.min(12, toBuy.length)}">${e(lines)}</textarea>` : '<p>Nothing to buy.</p>'}
</section>`;
}

function credit(data, note) {
  const decks = data.edhrec
    .filter((item) => item.decks)
    .map((item) => `EDHREC (${item.decks.toLocaleString('en-US')} ${item.commander} decks)`);
  const sources = ['MTG Assistant', ...decks, ...(data.combos ? ['Commander Spellbook'] : [])];
  return `<footer class="credit"><p><b>${e(data.slug)}</b><span class="sep"> · </span>Data: ${e(sources.join(', '))}<span class="sep"> · </span>Card images © Wizards of the Coast, via <a href="https://scryfall.com">Scryfall</a><span class="sep"> · </span>Made ${e(data.generatedAt)}${note ? `<span class="sep"> · </span>${e(note)}` : ''}</p></footer>`;
}

const PAGE_SCRIPT = `(function () {
  document.querySelectorAll('.thumb img').forEach(function (img) {
    function fail() { img.remove(); }
    if (img.complete && !img.naturalWidth) fail();
    else img.addEventListener('error', fail);
  });
  var button = document.getElementById('copy');
  if (!button) return;
  var list = document.getElementById('list');
  var status = document.getElementById('copied');
  function fallback() {
    list.hidden = false;
    list.focus();
    list.select();
    status.textContent = 'Select all and copy';
  }
  button.addEventListener('click', function () {
    if (!navigator.clipboard || !navigator.clipboard.writeText) return fallback();
    navigator.clipboard.writeText(list.value).then(function () {
      status.textContent = 'Copied';
    }, fallback);
  });
})();`;

// The page's inline scripts, exactly as written into it, so a shared page's CSP can allow them by hash.
export const PAGE_SCRIPTS = [ZOOM_TO_FIT_SCRIPT, PAGE_SCRIPT];

// The whole page. images: link (Scryfall's files) or embed (data URIs from embedded, by printing ID);
// note, a line added to the credit (a shared page's expiry).
export function upgradeReportHtml(data, { images = 'link', embedded = new Map(), note = null } = {}) {
  const mana = manaSymbols();
  const currency = data.totals.currency;
  const body = [
    header(data, mana),
    nav(),
    '<main class="wrap">',
    curveSection(data),
    rolesSection(data),
    colorsSection(data),
    handsSection(data),
    `<section id="swaps" class="panel swaps"><h2>Swaps</h2><p class="caption">In buying order: what each upgrade adds and cuts, why, and what it changes.</p><ol class="list">${data.swaps
      .map((swap) => swapRow(swap, { mana, images, embedded, currency, pricing: data.pricing }))
      .join('')}</ol></section>`,
    shoppingSection(data),
    credit(data, note),
    '</main>',
  ].join('\n');
  const fonts =
    images === 'embed'
      ? ''
      : `<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${e(`${data.deck.name}: upgrades`)}</title>${fonts}<link rel="stylesheet" href="${FONTS_CSS}" />
<style>${BASE_CSS}${MANA_CSS}${REPORT_CSS}</style></head>
<body><script>${ZOOM_TO_FIT_SCRIPT}</script>
${mana.sprite()}
${body}
<script>${PAGE_SCRIPT}</script></body></html>
`;
}

// The report's own layout, after BASE_CSS: the staples list's header, sticky bar, card rows and text box,
// plus the charts.
const REPORT_CSS = `
  :root { --before: #9da2aa; --after: #e8843a; --good: #9fcf8f; --bad: #f08a76; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); }
  body { font: 400 17px/1.4 var(--serif); }
  a { color: inherit; }
  @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
  header.wrap { padding-top: 26px; padding-bottom: 18px; }
  .eyebrow .nowrap { white-space: nowrap; }
  .titlebar { margin: 0 2px; font-size: clamp(1.7rem, 7vw, 2.6rem); }
  .titlebar .plaque { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0.2em 0.3em 0.24em 0.45em; }
  h1 { margin: 0; font: 800 1em/1.05 var(--display); letter-spacing: -0.005em; overflow-wrap: anywhere; }
  .titlebar .count { flex: none; width: 2.2em; height: 2.2em; display: grid; place-items: center; border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #e9e5de, #b9b3a8); color: var(--ink); font: 800 1rem/1 var(--display);
    box-shadow: -1px 2px 0 var(--bar-line), 0 0 0 1px rgba(0, 0, 0, 0.25); }
  .lede { margin: 16px 2px 0; color: var(--white); font-size: 1.1rem; max-width: 40em; }
  .readout { display: flex; flex-wrap: wrap; gap: 12px 26px; margin: 16px 2px 0; padding: 0; list-style: none; }
  .readout li { padding: 1px 0 2px 12px; border-left: 2px solid rgba(201, 204, 210, 0.3); font-size: 0.9rem; color: var(--silver); }
  .readout b { display: block; font: 800 1.3rem/1.1 var(--display); color: var(--parch-hi); font-variant-numeric: tabular-nums; }
  .commanders { margin: 14px 2px 0; display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--mist); }
  .commanders span { display: inline-flex; align-items: center; gap: 6px; }
  .commanders .cost .ms { width: 1rem; height: 1rem; }
  .primer { margin: 10px 2px 0; color: var(--mist); font-style: italic; max-width: 40em; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 2px 0; padding: 0; list-style: none; }
  .tags li { padding: 2px 9px; border: 1px solid rgba(201, 204, 210, 0.3); border-radius: 999px; font-size: 0.82rem; color: var(--silver); }

  /* Sticky section bar */
  .bar { position: sticky; top: 0; z-index: 5; background: rgba(18, 19, 21, 0.86); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
    border-bottom: 1px solid rgba(201, 204, 210, 0.18); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35); }
  .bar .wrap { display: flex; align-items: center; padding-top: 8px; padding-bottom: 8px; }
  .jumps { display: flex; align-items: center; gap: 2px; overflow-x: auto; scrollbar-width: none; flex: 1; min-width: 0; padding: 3px;
    -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 20px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 20px), transparent); }
  .jumps::-webkit-scrollbar { display: none; }
  .jumps a { flex: none; padding: 0 9px; height: 32px; display: grid; place-items: center; border-radius: 8px; font: 700 0.98rem/1 var(--display);
    text-decoration: none; color: var(--mist); }
  .jumps a.top { display: inline-flex; align-items: center; gap: 4px; position: relative; padding: 0 14px 0 6px; margin-right: 6px; color: var(--white); }
  .jumps a.top svg { width: 0.8em; height: 0.8em; flex: none; }
  .jumps a.top::after { content: ''; position: absolute; right: 0; top: 8px; bottom: 8px; width: 1px; background: rgba(201, 204, 210, 0.35); }
  .jumps a:hover, .jumps a:focus-visible { background: rgba(243, 238, 226, 0.14); color: var(--white); }
  .jumps a.top:hover, .jumps a.top:focus-visible { color: var(--ember); background: transparent; }

  main.wrap { padding-top: 18px; padding-bottom: 8px; }
  section { scroll-margin-top: 64px; }
  .panel { margin: 0 0 22px; }
  h2 { display: flex; align-items: center; gap: 12px; margin: 8px 4px 10px; font: 800 1.35rem/1 var(--display); color: var(--parch-hi);
    text-shadow: 0 2px 6px rgba(0, 0, 0, 0.7); }
  .panel > h2::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(201, 204, 210, 0.5), transparent); }
  h3 { margin: 16px 4px 6px; font: 700 0.78rem/1.3 var(--display); letter-spacing: 0.1em; text-transform: uppercase; color: var(--ember); }
  .caption, .facts { margin: 8px 4px 0; color: var(--mist); font-size: 0.95rem; }
  .facts b { color: var(--white); font-weight: 600; }
  .legend { margin: 0 4px 10px; font-size: 0.88rem; color: var(--silver); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .key { display: inline-block; width: 12px; height: 12px; border-radius: 3px; }
  .key.before { background: var(--before); }
  .key.after { background: var(--after); margin-left: 10px; }

  /* Curve: grouped columns, values on every bar. */
  .curve { display: grid; grid-template-columns: repeat(${CURVE_TOP_BUCKET + 1}, 1fr); gap: 6px; height: 190px; padding: 22px 6px 0;
    border-radius: 12px; background: linear-gradient(160deg, rgba(74, 77, 83, 0.55), rgba(29, 31, 34, 0.55)); }
  .col { display: flex; flex-direction: column; min-width: 0; }
  .bars { flex: 1; display: flex; align-items: flex-end; justify-content: center; gap: 3px; border-bottom: 1px solid rgba(201, 204, 210, 0.35); }
  .vbar { position: relative; width: 42%; max-width: 22px; min-height: 1px; border-radius: 3px 3px 0 0; }
  .vbar.before { background: var(--before); }
  .vbar.after { background: var(--after); }
  .vbar .num { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); padding-bottom: 2px; font: 700 0.75rem/1 var(--display);
    color: var(--white); font-variant-numeric: tabular-nums; }
  .vbar.before .num { color: var(--mist); }
  .mv { padding: 5px 0 8px; text-align: center; font: 700 0.85rem/1 var(--display); color: var(--mist); }

  /* Horizontal rows: before and after bars on a shared scale, with a target band. */
  .hrows { list-style: none; margin: 0; padding: 0; }
  .hrow { display: grid; grid-template-columns: 6.5rem 1fr; grid-template-areas: 'label track' '. value'; gap: 2px 10px; align-items: center;
    padding: 6px 4px; border-bottom: 1px solid rgba(201, 204, 210, 0.08); }
  @media (min-width: 560px) { .hrow { grid-template-columns: 7rem 1fr 11rem; grid-template-areas: 'label track value'; } }
  .hrow .label { grid-area: label; font: 700 0.95rem/1.15 var(--display); color: var(--parch-hi); text-transform: capitalize; overflow-wrap: anywhere; }
  .track { grid-area: track; position: relative; display: flex; flex-direction: column; gap: 3px; padding: 3px 0; }
  .band { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: rgba(159, 207, 143, 0.16); border: 1px dashed rgba(159, 207, 143, 0.55); }
  .hbar { position: relative; height: 8px; min-width: 1px; border-radius: 0 3px 3px 0; }
  .hbar.before { background: var(--before); }
  .hbar.after { height: 11px; background: var(--after); }
  .hrow .value { grid-area: value; font-size: 0.92rem; color: var(--white); font-variant-numeric: tabular-nums; }
  .hrow .value small { color: var(--silver); font-size: 0.82rem; }
  .hrow .value em { font-style: normal; font-weight: 700; color: var(--bad); }
  .hrow.off .hbar.after { box-shadow: 0 0 0 2px var(--bad); }
  .hrow.off .label { color: var(--bad); }

  /* Colors */
  .stack { display: grid; grid-template-columns: 4rem 1fr; gap: 10px; align-items: center; margin: 6px 4px; }
  .stack .label { font: 700 0.9rem/1 var(--display); color: var(--mist); }
  .segs { display: flex; height: 26px; border-radius: 5px; overflow: hidden; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5); }
  .seg { display: flex; align-items: center; justify-content: center; min-width: 0; overflow: hidden; white-space: nowrap; font: 700 0.78rem/1 var(--display); color: var(--ink); }
  .seg.empty { flex: 1; color: var(--silver); background: rgba(0, 0, 0, 0.3); }
  .cW { background: #f2efd2; } .cU { background: #8fbde6; } .cB { background: #6d6661; color: var(--white); }
  .cR { background: #e8805f; } .cG { background: #7fbf7a; } .cC { background: #c3beb6; } .cnone { background: #4a4d53; }
  .lands { list-style: none; margin: 6px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: 6px; }
  .land { display: flex; flex-direction: column; overflow: hidden; border-radius: 6px; background: rgba(0, 0, 0, 0.35); box-shadow: 0 0 0 1px rgba(201, 204, 210, 0.18); }
  .land.new { box-shadow: 0 0 0 2px var(--ember); }
  .swatches { display: flex; height: 7px; }
  .swatches i { flex: 1; }
  .land-name { padding: 4px 7px 5px; font-size: 0.86rem; line-height: 1.2; color: var(--text); }

  /* Swaps: each a small full-art frame with its images on the right. */
  ol.list { list-style: none; margin: 0; padding: 0; }
  li.card { position: relative; display: flex; gap: 10px; margin-bottom: 12px; padding: 8px 8px 7px; border-radius: 14px;
    background: radial-gradient(260px 120px at 92% 0%, rgba(205, 215, 235, 0.14), transparent 70%),
      linear-gradient(160deg, var(--smoke-3) 0%, var(--smoke-2) 38%, var(--smoke-1) 100%);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35); scroll-margin-top: 64px; }
  .content { flex: 1; min-width: 0; }
  .namebar { --bevel: 3px; --rx: 0.6em; --band: 2.5px; --side: 5px; font-size: 1.12rem; box-shadow: 0 0 0 1.5px #0d0d0d, 0 2px 6px rgba(0, 0, 0, 0.45); }
  .namebar .plaque { display: flex; align-items: center; gap: 8px; padding: 6px 10px calc(5px + var(--band)) 9px; }
  .pos { flex: none; min-width: 1.5em; font: 800 0.85rem/1 var(--display); color: var(--ink-soft); font-variant-numeric: tabular-nums; }
  .nm { flex: 1; min-width: 0; font: 700 1.08rem/1.15 var(--display); text-decoration: underline; text-decoration-color: rgba(23, 20, 15, 0.22);
    text-decoration-thickness: 1.5px; text-underline-offset: 3px; overflow-wrap: anywhere; }
  .nm:hover, .nm:focus-visible { text-decoration-color: var(--ember-ink); }
  .typebar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; margin: 8px 10px 0; }
  .type { font: 600 0.9rem/1.2 var(--display); letter-spacing: 0.01em; color: var(--silver); min-width: 0; }
  .verdict { flex: none; padding: 1px 8px; border-radius: 999px; font: 700 0.72rem/1.5 var(--display); letter-spacing: 0.06em; text-transform: uppercase;
    color: var(--silver); border: 1px solid rgba(201, 204, 210, 0.35); }
  .verdict.strict { color: var(--good); border-color: rgba(159, 207, 143, 0.6); }
  .verdict.tradeoff { color: var(--ember); border-color: rgba(232, 132, 58, 0.6); }
  .replaces { margin: 4px 10px 0; color: var(--mist); font-size: 0.95rem; }
  .replaces i { color: var(--white); }
  .note { margin: 5px 10px 0; color: var(--text); font-size: 1rem; line-height: 1.32; }
  .role { font: 700 0.72rem/1 var(--display); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ember); margin-right: 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 7px 10px 0; padding: 0; list-style: none; }
  .chip { padding: 1px 7px; border-radius: 999px; font-size: 0.8rem; line-height: 1.45; font-variant-numeric: tabular-nums; border: 1px solid; }
  .chip.good { color: var(--good); border-color: rgba(159, 207, 143, 0.5); background: rgba(159, 207, 143, 0.1); }
  .chip.bad { color: var(--bad); border-color: rgba(240, 138, 118, 0.5); background: rgba(240, 138, 118, 0.1); }
  .chip.neutral { color: var(--silver); border-color: rgba(201, 204, 210, 0.3); }
  .meta { margin: 6px 10px 1px; font-size: 0.85rem; color: var(--silver); font-variant-numeric: tabular-nums; }
  .price { font-weight: 700; color: var(--white); }
  .price.owned { color: var(--good); }
  .price.unknown { color: var(--bad); }
  .thumbs { flex: none; align-self: center; display: flex; align-items: center; gap: 2px; }
  .to { color: var(--silver); font-size: 0.9rem; }
  .thumb { position: relative; display: block; width: 76px; aspect-ratio: 488 / 680; border-radius: 5px; overflow: hidden;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45); }
  .thumb.cut { width: 46px; opacity: 0.45; filter: grayscale(0.7); }
  @media (min-width: 600px) { .thumb { width: 104px; } .thumb.cut { width: 64px; } }
  .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 4px; text-align: center;
    font: 700 0.62rem/1.15 var(--display); color: var(--ink); overflow-wrap: break-word; hyphens: auto;
    background: linear-gradient(160deg, var(--parch-hi), var(--parch-lo)); }
  .thumb.cut .tile { font-size: 0.5rem; }
  @media (max-width: 420px) { li.card { flex-direction: column; } .thumbs { align-self: flex-end; } }

  /* Shopping list: the parchment text box. */
  section.about { margin: 28px 0 0; padding: 16px 18px 10px; background: var(--parch-box); color: var(--ink); border-radius: 10px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35); font-size: 1rem; scroll-margin-top: 64px; }
  section.about h2 { margin: 0 0 8px; color: var(--ink); text-shadow: none; }
  section.about p { margin: 8px 0; }
  .shop { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .shop td, .shop th { padding: 4px 2px; border-bottom: 1px solid rgba(23, 20, 15, 0.12); text-align: left; vertical-align: top; }
  .shop .amount { text-align: right; white-space: nowrap; padding-left: 12px; }
  .shop tr.owned td { color: var(--ink-soft); }
  .shop tr.unknown td { color: #8c2a14; font-weight: 600; }
  .shop tfoot th, .shop tfoot td { font: 800 1.05rem/1.3 var(--display); border-bottom: 0; padding-top: 8px; }
  .warn { padding: 8px 10px; border-left: 3px solid var(--ember-ink); background: rgba(140, 58, 14, 0.1); }
  .copy { display: flex; align-items: center; gap: 10px; }
  .copy button { font: 700 0.95rem/1 var(--serif); color: #1a120b; background: var(--ember); border: 0; border-radius: 999px; padding: 9px 16px; cursor: pointer; }
  .copy button:hover { background: #f09550; }
  .copy button:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  #copied { font-size: 0.9rem; color: var(--ink-soft); }
  #list { width: 100%; margin: 4px 0 8px; font: 0.9rem/1.4 ui-monospace, Menlo, Consolas, monospace; color: var(--ink); background: #fffdf6;
    border: 1px solid rgba(23, 20, 15, 0.3); border-radius: 6px; padding: 8px; }
  @media (max-width: 480px) { .credit .sep { display: none; } .readout b { font-size: 1.15rem; } }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`;
