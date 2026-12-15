// upgrade_report through /mcp, and its page through /download, on the shared fixture's bears deck, with
// Commander Spellbook and Scryfall's image files mocked.
import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessAssertion, call } from './helpers.mjs';
import { ID, OWNER, callTool, loadFixtureCards, seedPeople } from './tool-fixtures.mjs';

let owner;

beforeAll(loadFixtureCards);

beforeEach(async () => {
  ({ owner } = await seedPeople());
});

const SPELLBOOK = 'https://backend.commanderspellbook.com/find-my-combos';
const ELVES_IMAGE = `https://cards.scryfall.io/small/front/1/1/${ID.elves}.jpg`;
const variant = (id, names) => ({
  id,
  uses: names.map((name) => ({ card: { name, oracleId: null }, quantity: 1 })),
  requires: [],
  produces: [{ feature: { name: 'Infinite mana' }, quantity: 1 }],
  identity: 'G',
  bracketTag: 'P',
  popularity: 1,
});
const COMBOS = {
  results: {
    included: [variant('old', ['Sol Ring', 'Llanowar Elves']), variant('new', ['Sol Ring', 'Bearded Bear'])],
    almostIncluded: [],
  },
};
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

// Mocks Commander Spellbook and Scryfall's image files, passing anything else (Access's keys) to the
// sign-in's mock. Returns the URLs fetched.
function mockSites({ spellbook = () => Response.json(COMBOS) } = {}) {
  const previous = globalThis.fetch;
  const fetched = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === SPELLBOOK) {
      fetched.push({ url, body: JSON.parse(init.body) });
      return spellbook();
    }
    if (url.startsWith('https://cards.scryfall.io/')) {
      fetched.push({ url });
      return url === ELVES_IMAGE
        ? new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } })
        : new Response('Not found', { status: 404 });
    }
    return previous(input, init);
  });
  return fetched;
}

const linkIn = (text) => new URL(text.match(/https:\/\/\S+\/download\?token=\S+/)[0]);
const open = async (url) =>
  call(url.pathname + url.search, { headers: { 'Cf-Access-Jwt-Assertion': await accessAssertion(OWNER) } });
const served = async () =>
  (await env.DB.prepare("SELECT detail FROM auth_events WHERE type = 'download_served'").all()).results.map((row) =>
    JSON.parse(row.detail),
  );

describe('upgrade_report', () => {
  it('summarizes the upgrades and links a page built when opened', async () => {
    const fetched = mockSites();
    const { text, isError } = await callTool(owner, 'upgrade_report', { slug: 'bears' });
    expect(isError).toBe(false);
    expect(text).toMatch(/^Bears: 1 upgrade swap, priced for the adds the collection can’t supply\./);
    // The add takes its cut's role (ramp), as deck_stats with upgrades applied counts it.
    expect(text).toContain(
      'Before → after: ramp 2, draw 0, opening 7 with a ramp card 14%, average mana value 1.00 → 1.50, lands 97.',
    );
    expect(text).toContain('Cost: $1.00 (no budget set).');
    expect(text).toMatch(/expires at \d\d:\d\d UTC \(15 minutes\) and works 3 times/);
    // Nothing is fetched until the page is opened.
    expect(fetched).toEqual([]);

    const response = await open(linkIn(text));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="bears-upgrades.html"');
    expect(response.headers.get('Content-Security-Policy')).toBe('sandbox allow-scripts');
    const html = await response.text();
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<h1>Bears</h1>');
    expect(html).toContain('>Bearded Bear</a>');
    expect(html).toContain('Replaces <i>Llanowar Elves</i>');
    expect(html).toContain('<b>Two-card combos removed</b> Sol Ring + Llanowar Elves (Infinite mana)');
    expect(html).toContain('<b>Two-card combos added</b> Sol Ring + Bearded Bear (Infinite mana)');
    expect(html).toContain(`src="${ELVES_IMAGE}"`);
    expect(html).not.toContain('api.scryfall.com');
    // Commander Spellbook was asked once, about the deck's cards and its adds together.
    expect(fetched).toEqual([
      {
        url: SPELLBOOK,
        body: {
          commanders: [{ card: 'Ayula, Queen Among Bears', quantity: 1 }],
          main: ['Sol Ring', 'Llanowar Elves', 'Forest', 'Bearded Bear'].map((card) => ({ card, quantity: 1 })),
        },
      },
    ]);
    expect(await served()).toEqual([{ report: 'upgrades', pricing: 'unowned', images: 'link' }]);
  });

  it('embeds each image once, and leaves out combos when Commander Spellbook can’t be reached', async () => {
    const fetched = mockSites({ spellbook: () => new Response('down', { status: 503 }) });
    const { text } = await callTool(owner, 'upgrade_report', { slug: 'bears', images: 'embed', pricing: 'all' });
    expect(text).toContain('images embedded, so it works offline');
    const link = linkIn(text);
    const html = await (await open(link)).text();
    expect(html).toContain('<img src="data:image/jpeg;base64,/9j/4AECA//Z"');
    expect(html).not.toContain('cards.scryfall.io');
    expect(html).not.toContain('Two-card combos');
    expect(html).not.toContain('Commander Spellbook');
    // Bearded Bear's fixture ID isn't a Scryfall ID, so it gets the name tile instead.
    expect(html).toContain('<span class="tile">Bearded Bear</span></span>');
    await open(link);
    expect(fetched.filter(({ url }) => url === ELVES_IMAGE).length).toBe(1);
  });

  it('returns a message, and no link, for a deck without upgrades', async () => {
    await callTool(owner, 'update_deck', { slug: 'bears', ops: [{ op: 'remove_upgrade', add: 'Bearded Bear' }] });
    const { text } = await callTool(owner, 'upgrade_report', { slug: 'bears' });
    expect(text).toBe(
      'bears has no saved upgrades, so there is no report to make. update_deck’s add_upgrade records them.',
    );
  });

  it('refuses a link once its deck has no upgrades', async () => {
    mockSites();
    const link = linkIn((await callTool(owner, 'upgrade_report', { slug: 'bears' })).text);
    await callTool(owner, 'update_deck', { slug: 'bears', ops: [{ op: 'remove_upgrade', add: 'Bearded Bear' }] });
    expect((await open(link)).status).toBe(403);
  });
});

describe('deck_stats plan totals', () => {
  it('counts the cards feeding each part of the plan, before and after the upgrades', async () => {
    expect((await callTool(owner, 'deck_stats', { slug: 'bears' })).text).toMatch(
      /^Plan \(cards feeding each engine tag, commander theme and tribe\): Bear 0$/m,
    );
    expect((await callTool(owner, 'deck_stats', { slug: 'bears', upgrades_applied: true })).text).toMatch(
      /^Plan \(cards feeding each engine tag, commander theme and tribe, before → after the upgrades\): Bear 0 → 1$/m,
    );
  });
});
