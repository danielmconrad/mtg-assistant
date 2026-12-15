// Response helpers shared by every route. Browser pages get a strict CSP with a per-response nonce for
// their one style block; nothing on them runs script.
import { BASE_CSS, FONTS_CSS } from './theme/style.mjs';

const BASE_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store',
};

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Adds the headers every response carries, without overriding ones a route already set.
export function withSecurityHeaders(response) {
  // Redirects and some library responses are immutable; copy before editing.
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(BASE_HEADERS)) {
    if (!secured.headers.has(name)) secured.headers.set(name, value);
  }
  return secured;
}

function nonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

// mtg-manager's full-art card look (src/theme/style.mjs), with the page as one card: a lighter smoke panel
// with its heading in a name bar inset at the top and light text on the art below, then the credit line.
// Fonts come from Google Fonts and the bar's mottling is an inline SVG, which the CSP allows for these
// and nothing else.
const STYLE = `${BASE_CSS}
  body { font: 400 18px/1.45 var(--serif); }
  header.wrap { padding-top: 22px; padding-bottom: 2px; }
  /* A name bar at about two-thirds of the title bar's height. */
  .frame { --bevel: 3px; --rx: 0.6em; --band: 2.5px; --side: 5px; font-size: clamp(1.3rem, 5vw, 1.6rem);
    box-shadow: 0 0 0 1.5px #0d0d0d, 0 2px 6px rgba(0, 0, 0, 0.45); }
  .plaque { padding: 0.25em 0.5em calc(0.22em + var(--band)); }
  h1, .plaque h2 { margin: 0; font: 800 1em/1.1 var(--display); letter-spacing: -0.005em; overflow-wrap: anywhere; }
  /* The card: a lighter smoke panel holding the name bar and, below it, the page on the art. */
  .card { padding: 8px 8px 4px; border-radius: 14px; overflow-wrap: anywhere;
    background:
      radial-gradient(260px 120px at 92% 0%, rgba(205, 215, 235, 0.14), transparent 70%),
      linear-gradient(160deg, var(--smoke-3) 0%, var(--smoke-2) 38%, var(--smoke-1) 100%);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35); }
  .card-body { margin: 14px 10px 12px; color: var(--text); }
  .card-body h2 { margin: 20px 0 8px; font: 800 1.2rem/1.2 var(--display); color: var(--parch-hi); }
  .card-body strong, .card-body b { color: var(--white); }
  p { margin: 0 0 12px; }
  ul, ol { margin: 0 0 12px; padding-left: 1.3em; }
  li { margin-bottom: 5px; }
  li::marker { color: var(--silver); }
  code { font-size: 0.88em; color: var(--white); background: rgba(0, 0, 0, 0.3); padding: 0 4px; border-radius: 3px; word-break: break-all; }
  code.url { display: block; margin: 6px 0 8px; padding: 8px 10px; font: 0.85rem/1.4 ui-monospace, Menlo, Consolas, monospace;
    border: 1px solid rgba(201, 204, 210, 0.18); user-select: all; }
  label { display: block; margin: 6px 0; }
  /* A choice: its radio, a short label, and a quieter line of detail below. */
  .choice { display: grid; grid-template-columns: auto 1fr; gap: 0 10px; align-items: baseline; margin: 10px 0; cursor: pointer; }
  .choice input { margin: 0; width: 1.1rem; height: 1.1rem; accent-color: var(--ember); transform: translateY(0.15rem); }
  .choice b { font-weight: 600; }
  .choice small { display: block; font-size: 0.86rem; line-height: 1.35; color: var(--silver); }
  fieldset { margin: 0 0 14px; padding: 0; border: 0; }
  legend { padding: 0; margin-bottom: 2px; font: 600 0.8rem/1.3 var(--serif); letter-spacing: 0.12em; text-transform: uppercase; color: var(--mist); }
  input:not([type=radio]):not([type=hidden]) { display: block; width: 100%; margin-top: 4px; padding: 8px 10px; font: inherit; color: var(--white);
    background: rgba(0, 0, 0, 0.28); border: 1px solid rgba(201, 204, 210, 0.25); border-radius: 6px; }
  /* Buttons: ember pills; the main action is filled. */
  form p:has(> button) { display: flex; flex-wrap: wrap; gap: 10px; }
  button { flex: 1 1 9rem; min-height: 46px; padding: 8px 18px; font: 700 1rem/1 var(--serif); color: var(--ember); cursor: pointer;
    background: transparent; border: 1.5px solid var(--ember); border-radius: 999px; }
  button:hover { background: rgba(232, 132, 58, 0.16); }
  button[value=approve], form > p > button:only-child { color: #1a120b; background: var(--ember); }
  button[value=approve]:hover, form > p > button:only-child:hover { background: #f09550; }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--white); outline-offset: 2px; }
  .warn { padding: 10px 12px; border-left: 3px solid var(--ember); border-radius: 4px; background: rgba(232, 132, 58, 0.13); color: var(--parch-hi); }
  /* The homepage: cards stacked, the first a larger hero. */
  .card + .card { margin-top: 18px; }
  .hero .frame { font-size: clamp(1.9rem, 8vw, 2.6rem); --bevel: 4px; --rx: 0.46em; --band: 4px; --side: 7px; }
  .lede { font-size: 1.2rem; line-height: 1.35; color: var(--white); }
  .hero .card-body { margin-top: 12px; }
  .asks { margin: 0 0 16px; padding: 0; list-style: none; }
  .asks li { margin: 0 0 8px; padding: 7px 12px; line-height: 1.35; font-style: italic; color: var(--parch-hi); border-left: 3px solid var(--ember);
    border-radius: 4px; background: rgba(0, 0, 0, 0.22); }
  .asks li::before { content: '“'; } .asks li::after { content: '”'; }
  .ctas { display: flex; flex-wrap: wrap; gap: 10px; margin: 4px 0 6px; }
  a.button { flex: 1 1 12rem; display: inline-flex; align-items: center; justify-content: center; min-height: 46px; padding: 8px 18px;
    font: 700 1rem/1 var(--serif); text-decoration: none; color: var(--ember); border: 1.5px solid var(--ember); border-radius: 999px; }
  a.button.primary { color: #1a120b; background: var(--ember); }
  a.button:hover { background: rgba(232, 132, 58, 0.16); } a.button.primary:hover { background: #f09550; }
  a.button:focus-visible { outline: 2px solid var(--white); outline-offset: 2px; }
  h3 { margin: 16px 0 6px; font: 700 0.78rem/1.3 var(--display); letter-spacing: 0.1em; text-transform: uppercase; color: var(--ember); }
  .tools { display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: 2px 18px; margin: 0 0 8px; padding: 0; list-style: none; }
  .tools li { margin: 0; padding: 3px 0; }
  .tools code { display: block; width: fit-content; margin-top: 1px; font-size: 0.75rem; color: var(--silver); background: none; padding: 0; }
  .playbooks { padding: 0; list-style: none; }
  .playbooks li { margin: 0 0 10px; }
  .playbooks small { display: block; color: var(--silver); font-size: 0.9rem; line-height: 1.35; }
  html { scroll-behavior: smooth; }
`;

// Renders a page from trusted markup; callers escape anything that came from a request or a client.
// formActions lists the origins a form post may redirect to (browsers apply form-action to redirects).
// A card: a heading (trusted markup) in its name bar, and the rest below it.
export const card = (heading, body, { id, className } = {}) =>
  `<article class="card${className ? ` ${className}` : ''}"${id ? ` id="${escapeHtml(id)}"` : ''}>${heading ? `<div class="frame"><div class="plaque">${heading}</div></div>` : ''}<div class="card-body">${body}</div></article>`;

// cards: bodyHtml is already a run of cards (the homepage); otherwise a leading <h1> becomes the one
// card's name bar and the rest goes below it.
export function htmlPage(
  title,
  bodyHtml,
  { status = 200, headers, formActions = [], cards = false, eyebrow = 'MTG Assistant' } = {},
) {
  const styleNonce = nonce();
  const [, heading = '', rest = bodyHtml] = /^\s*(<h1>[\s\S]*?<\/h1>)([\s\S]*)$/.exec(bodyHtml) ?? [];
  const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><link rel="stylesheet" href="${FONTS_CSS}">
<style nonce="${styleNonce}">${STYLE}</style></head>
<body><header class="wrap"><p class="eyebrow">${escapeHtml(eyebrow)}</p></header>
<main class="wrap">${cards ? bodyHtml : card(heading, rest)}
<footer class="credit"><p><b>MTG Assistant</b> · your collection and decks, in Claude</p></footer></main></body></html>`;
  const response = new Response(page, { status, headers });
  response.headers.set('Content-Type', 'text/html; charset=utf-8');
  response.headers.set(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'nonce-${styleNonce}' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action ${["'self'", ...formActions].join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
  );
  response.headers.set('X-Frame-Options', 'DENY');
  return response;
}

export const errorPage = (status, message) =>
  htmlPage('MTG Assistant', `<h1>Not allowed</h1><p>${escapeHtml(message)}</p>`, { status });

export const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';
