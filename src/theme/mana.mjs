// Mana costs as symbols: an inline SVG sprite holding only the symbols a page uses, and each cost as
// <use> references to it. The colors and 1–4 are the Mana font's glyphs (mana-glyphs.mjs); other
// numbers and letters are set in the page's display face on the generic disc, colorless is a concave
// diamond, and hybrid symbols split the disc between their halves, each with its glyph at half size.
import { GLYPHS } from './mana-glyphs.mjs';

const GENERIC = '#CAC5C0';
const INK = '#0D0F0F';
const COLOR_NAMES = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless', S: 'snow' };
const COLORS = ['W', 'U', 'B', 'R', 'G'];

const escapeXml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// A symbol's id in the sprite: its text with / as -, and anything else unusual dropped.
const symbolId = (symbol) =>
  `ms-${symbol
    .toUpperCase()
    .replace(/\//g, '-')
    .replace(/[^A-Z0-9-]/g, '')}`;

function label(symbol) {
  const parts = symbol.toUpperCase().split('/');
  if (parts.length === 1) {
    if (/^\d+$/.test(symbol)) return `${symbol} generic`;
    return COLOR_NAMES[parts[0]] ?? symbol;
  }
  const phyrexian = parts.at(-1) === 'P';
  const named = (phyrexian ? parts.slice(0, -1) : parts).map((part) => COLOR_NAMES[part] ?? part).join(' or ');
  return phyrexian ? `Phyrexian ${named}` : named;
}

// A glyph drawn at scale around (x, y); the glyphs are drawn on a 100 × 100 disc.
function placement(known, { x, y, scale }) {
  const shift = known?.shift ? 1 : 0;
  if (scale !== 1) return ` transform="translate(${x} ${y}) scale(${scale}) translate(-50 ${-50 - shift})"`;
  return shift ? ' transform="translate(0 -1)"' : '';
}

function glyphAt(part, { x = 50, y = 50, scale = 1 } = {}) {
  const known = GLYPHS[part];
  const place = placement(known, { x, y, scale });
  if (known) return `<path fill="${INK}"${place} d="${known.glyph}"/>`;
  if (part === 'C') {
    return `<path fill="${INK}"${place} d="M50 12C54 37 63 46 88 50 63 54 54 63 50 88 46 63 37 54 12 50 37 46 46 37 50 12Z"/>`;
  }
  const size = part.length > 1 ? 54 : 66;
  return `<text${place} x="50" y="50" dy="0.35em" text-anchor="middle" font-family="Spectral, Georgia, serif" font-weight="800" font-size="${size}" fill="${INK}">${escapeXml(part)}</text>`;
}

const discColor = (part) => (COLORS.includes(part) ? GLYPHS[part].fill : GENERIC);

// One <symbol>: a plain disc, a Phyrexian disc (its color with a Φ) or a two-way hybrid split corner to
// corner, top left the first half.
function symbolSvg(symbol) {
  const parts = symbol.toUpperCase().split('/');
  let body;
  if (parts.length === 2 && parts[1] === 'P') {
    body = `<circle cx="50" cy="50" r="50" fill="${discColor(parts[0])}"/>${glyphAt('Φ')}`;
  } else if (parts.length === 2) {
    const [first, second] = parts;
    body =
      `<path fill="${discColor(first)}" d="M85.355 14.645A50 50 0 0 0 14.645 85.355Z"/>` +
      `<path fill="${discColor(second)}" d="M85.355 14.645A50 50 0 0 1 14.645 85.355Z"/>${glyphAt(first, {
        x: 31,
        y: 31,
        scale: 0.46,
      })}${glyphAt(second, { x: 69, y: 69, scale: 0.46 })}`;
  } else {
    body = `<circle cx="50" cy="50" r="50" fill="${discColor(parts[0])}"/>${glyphAt(parts.join('/'))}`;
  }
  return `<symbol id="${symbolId(symbol)}" viewBox="0 0 100 100">${body}</symbol>`;
}

// A collector for one page: cost() renders a mana cost and notes its symbols; sprite() is the <svg> to
// put once in the page, holding every symbol cost() used.
export function manaSymbols() {
  const used = new Map();
  const icon = (symbol) => {
    const id = symbolId(symbol);
    if (!used.has(id)) used.set(id, symbol);
    const name = escapeXml(label(symbol));
    return `<svg class="ms" role="img" aria-label="${name}"><title>${name}</title><use href="#${id}"/></svg>`;
  };
  return {
    // A mana cost such as {2}{R/W}{R/W}; faces of a split or modal card are joined with //. An empty
    // cost (a land) renders nothing.
    cost(manaCost) {
      const faces = String(manaCost ?? '')
        .split('//')
        .map((face) => [...face.matchAll(/\{([^}]{1,6})\}/g)].map(([, symbol]) => icon(symbol)).join(''))
        .filter(Boolean);
      return faces.length ? `<span class="cost">${faces.join('<span class="faces">//</span>')}</span>` : '';
    },
    sprite() {
      const symbols = [...used.values()].map(symbolSvg).join('');
      return `<svg class="sprite" aria-hidden="true" focusable="false">${symbols}</svg>`;
    },
  };
}

// CSS for the sprite and the symbols in a cost.
export const MANA_CSS = `
  .sprite { position: absolute; width: 0; height: 0; overflow: hidden; }
  .cost { flex: none; display: inline-flex; align-items: center; gap: 2px; }
  .cost .faces { margin: 0 3px; font-size: 0.8rem; color: var(--ink-soft); }
  .ms { width: 1.15em; height: 1.15em; flex: none; display: inline-block; vertical-align: -0.2em; border-radius: 50%; }
  .cost .ms { width: 1.2rem; height: 1.2rem; box-shadow: -1px 1.5px 0 var(--bar-line); }
`;
