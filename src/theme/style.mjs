// mtg-manager's full-art card look (its HTML lists, such as docs/conrad/lists/staples-to-buy.html), shared
// by the Worker's own pages (src/http.mjs) and the reports it writes (src/report/): smoky charcoal art
// behind everything, chrome-bevelled parchment name bars, and a small white credit line along the bottom.
// One dark world by design: the parchment carries the contrast. Each page adds its own layout after this.

export const FONTS_CSS =
  'https://fonts.googleapis.com/css2?family=Crimson+Pro:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Spectral:wght@600;700;800&display=swap';

// The mottled parchment inside a name bar: fractal noise tinted brown, as an inline SVG.
const PARCHMENT_NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='120'%3E%3Cfilter id='m'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.035 0.09' numOctaves='3' seed='7' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.36 0 0 0 0 0.31 0 0 0 0 0.24 0 0 0 0.32 -0.05'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23m)'/%3E%3C/svg%3E")`;

export const BASE_CSS = `
  :root { color-scheme: dark; --smoke-0: #121315; --smoke-1: #1d1f22; --smoke-2: #2e3034; --smoke-3: #4a4d53;
    --mist: #c9ccd2; --silver: #9da2aa; --white: #f4f1ea; --text: #dcd8d0; --parch-hi: #f3eee2; --parch-lo: #d8d0bc;
    --parch-box: rgba(241, 236, 224, 0.93); --ink: #17140f; --ink-soft: #4d463b; --bar-line: #121212;
    --ember: #e8843a; --ember-ink: #8c3a0e; --pad: 16px;
    --display: 'Spectral', 'Crimson Pro', Georgia, serif; --serif: 'Crimson Pro', Georgia, 'Times New Roman', serif; }
  @media (min-width: 600px) { :root { --pad: 24px; } }
  html { -webkit-text-size-adjust: 100%; }
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; background: var(--smoke-0); color: var(--white); }
  /* The "art": smoke, a cold flash of light from the upper right and a few embers low left. */
  body::before { content: ''; position: fixed; inset: 0; z-index: -1; pointer-events: none;
    background:
      radial-gradient(2px 2px at 8% 82%, rgba(240, 150, 70, 0.9), transparent 70%),
      radial-gradient(3px 3px at 14% 74%, rgba(240, 150, 70, 0.75), transparent 70%),
      radial-gradient(2px 2px at 5% 64%, rgba(240, 150, 70, 0.6), transparent 70%),
      radial-gradient(2px 2px at 21% 88%, rgba(240, 150, 70, 0.7), transparent 70%),
      radial-gradient(3px 3px at 92% 92%, rgba(240, 150, 70, 0.55), transparent 70%),
      radial-gradient(2px 2px at 86% 70%, rgba(240, 150, 70, 0.45), transparent 70%),
      radial-gradient(900px 520px at 88% -8%, rgba(205, 215, 235, 0.2), transparent 62%),
      radial-gradient(700px 480px at -5% 105%, rgba(232, 132, 58, 0.13), transparent 60%),
      radial-gradient(600px 600px at 30% 40%, rgba(90, 95, 105, 0.22), transparent 70%),
      linear-gradient(180deg, #2a2c30 0%, #1d1e21 48%, #111214 100%); }
  .wrap { max-width: 720px; margin: 0 auto; padding: 0 var(--pad); }
  .eyebrow { margin: 0 0 12px; font: 600 0.8rem/1.3 var(--serif); letter-spacing: 0.14em; text-transform: uppercase; color: var(--mist); }
  /* Name bar. .frame is a chrome bevel running white to charcoal, with elliptical ends (about a quarter of
     the bar's height across, half its height down). .plaque is the mottled parchment inside, its corners
     concentric with the frame's. Per-bar sizes: --bevel, --rx (end radius), --band (dark bottom band) and
     --side (left shadow and right light band); these defaults are the full-size title bar's. */
  .frame { --bevel: 4px; --rx: 0.46em; --band: 4px; --side: 7px; padding: var(--bevel); border-radius: var(--rx) / 50%;
    background: linear-gradient(90deg, #fefefe 0%, #fdfdfd 26%, #d5d5d8 38%, #939393 50%, #515152 61%, #2b2c2c 70%, #242424 100%);
    box-shadow: 0 0 0 1.5px #0d0d0d, 0 4px 12px rgba(0, 0, 0, 0.5); }
  .plaque { color: var(--ink); border-radius: calc(var(--rx) - var(--bevel)) / 50%;
    background:
      ${PARCHMENT_NOISE},
      linear-gradient(180deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0) 30%),
      linear-gradient(180deg, rgba(70, 58, 40, 0) 45%, rgba(70, 58, 40, 0.14) 100%),
      linear-gradient(90deg, #ece9dd 0%, #e9e5d7 26%, #e1ddd0 36%, #d7d3c9 48%, #cac2b8 58%, #c2b8ad 68%, #bfb4a8 84%, #c2b7ab 100%);
    /* A thin black line, then a raised plaque lit from the upper right. Top layer first. */
    box-shadow:
      inset 0 0 0 1.5px #0a0807,
      inset 0 2.5px 0 0 rgba(255, 253, 245, 0.9),
      inset 0 calc(-1.5px - var(--band)) 0 0 #433e37,
      inset 0 calc(-3px - var(--band)) 2px -0.5px rgba(70, 62, 52, 0.5),
      inset calc(-1 * var(--side)) 0 5px -2px rgba(255, 251, 243, 0.6),
      inset var(--side) 0 5px -2px rgba(28, 24, 20, 0.7); }
  /* Credit: the card's bottom legal line. */
  .credit { margin: 20px 4px 30px; font-size: 0.85rem; color: var(--mist); letter-spacing: 0.02em; }
  .credit p { margin: 0; }
  .credit b { font-variant: small-caps; letter-spacing: 0.06em; color: var(--white); }
  .credit a { color: var(--white); font-weight: 600; text-decoration-color: rgba(244, 241, 234, 0.35); text-underline-offset: 3px; }
  .credit a:hover, .credit a:focus-visible { text-decoration-color: var(--ember); }
`;

// Past the layout's widest breakpoint, zoom the whole page to fill the window instead of centering it.
// Short landscape screens keep their compact layout. For pages that may run script (reports).
export const ZOOM_TO_FIT_SCRIPT = `(function () {
  var DESIGN_WIDTH = 768;
  var root = document.documentElement;
  function fit() {
    root.style.zoom = '';
    var width = root.clientWidth;
    var zoom = width > DESIGN_WIDTH && window.innerHeight > 520 ? width / DESIGN_WIDTH : 1;
    if (zoom > 1) root.style.zoom = String(zoom);
  }
  fit();
  window.addEventListener('resize', fit);
})();`;
