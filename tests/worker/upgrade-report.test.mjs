// upgrade_report through /mcp and its page through /share, on the shared fixture's bears deck, with
// Commander Spellbook and Scryfall's image files mocked. share-report.test.mjs covers the shared links
// themselves: keys, expiry, revoking and the page's headers.
import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOWNLOAD_PURPOSE } from '../../src/downloads.mjs';
import { signLink } from '../../src/links.mjs';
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

// The page is viewed without signing in, as the people it's sent to view it.
const pageIn = async (text) => {
  const url = new URL(text.match(/https:\/\/\S+\/share\?key=\S+/)[0]);
  return call(url.pathname + url.search);
};

describe('upgrade_report', () => {
  it('summarizes the upgrades and links a page anyone can view in a browser', async () => {
    const fetched = mockSites();
    const { text, isError } = await callTool(owner, 'upgrade_report', { slug: 'bears' });
    expect(isError).toBe(false);
    expect(text).toMatch(/^Bears: 1 upgrade swap, priced as if every add were bought\./);
    // The add takes its cut's role label (ramp), but ramp is counted by rules text, and it makes no mana.
    expect(text).toContain(
      'Before → after: ramp by rules text 2 → 1, card advantage 0, opening 7 with a ramp card 14% → 7%, Ayula, Queen Among Bears cast on turn 2 (median), average mana value 1.00 → 1.50, lands 97.',
    );
    expect(text).toContain('Cost: $1.00 (no budget set).');
    expect(text).not.toContain('/download');
    // Commander Spellbook was asked once, about the deck's cards and its adds together, when the page was made.
    expect(fetched.filter(({ url }) => url === SPELLBOOK)).toEqual([
      {
        url: SPELLBOOK,
        body: {
          commanders: [{ card: 'Ayula, Queen Among Bears', quantity: 1 }],
          main: ['Sol Ring', 'Llanowar Elves', 'Forest', 'Bearded Bear'].map((card) => ({ card, quantity: 1 })),
        },
      },
    ]);

    const response = await pageIn(text);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    // Shown in the browser, never saved as a file.
    expect(response.headers.get('Content-Disposition')).toBeNull();
    const html = await response.text();
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<h1>Bears</h1>');
    expect(html).toContain('>Bearded Bear</a>');
    expect(html).toContain('Replaces <i>Llanowar Elves</i>');
    expect(html).toContain('<b>Two-card combos removed</b> Sol Ring + Llanowar Elves (Infinite mana)');
    expect(html).toContain('<b>Two-card combos added</b> Sol Ring + Bearded Bear (Infinite mana)');
    expect(html).toContain('<img src="data:image/jpeg;base64,/9j/4AECA//Z"');
    expect(html).not.toContain('cards.scryfall.io');
    expect(html).not.toContain('api.scryfall.com');
  });

  it('prices only what the person would buy when asked, and says the page shows what they own', async () => {
    mockSites();
    const { text } = await callTool(owner, 'upgrade_report', { slug: 'bears', pricing: 'unowned' });
    expect(text).toMatch(/^Bears: 1 upgrade swap, priced for the adds the collection can’t supply\./);
    expect(text).toContain('the page shows which adds you already own');
  });

  it('names the protected binder holding an add in its text, but not on the page', async () => {
    mockSites();
    await env.DB.prepare(
      `UPDATE decks SET doc = json_set(doc, '$.upgrades[0].add.name', 'Reanimate')
       WHERE slug = 'bears' AND user_id = (SELECT id FROM users WHERE email = ?)`,
    )
      .bind(OWNER)
      .run();
    const { text } = await callTool(owner, 'upgrade_report', { slug: 'bears', pricing: 'unowned' });
    expect(text).toContain(
      'Your copies of the adds (protected ones never supply this deck):\n  Reanimate: 1 in protected/precons/Spooky (protected)',
    );
    const html = await (await pageIn(text)).text();
    expect(html).toContain('(+1 protected)');
    expect(html).not.toContain('Spooky');
  });

  it('leaves out combos when Commander Spellbook can’t be reached, and fetches nothing when viewed', async () => {
    const fetched = mockSites({ spellbook: () => new Response('down', { status: 503 }) });
    const { text } = await callTool(owner, 'upgrade_report', { slug: 'bears' });
    expect(text).toMatch(/No combo rows: /);
    const made = fetched.length;
    const html = await (await pageIn(text)).text();
    expect(html).not.toContain('Two-card combos');
    expect(html).not.toContain('Commander Spellbook');
    // Bearded Bear's fixture ID isn't a Scryfall ID, so it gets the name tile instead.
    expect(html).toContain('<span class="tile">Bearded Bear</span></span>');
    await pageIn(text);
    expect(fetched.length).toBe(made);
  });

  it('returns a message, and no link, for a deck without upgrades', async () => {
    await callTool(owner, 'update_deck', { slug: 'bears', ops: [{ op: 'remove_upgrade', add: 'Bearded Bear' }] });
    const { text } = await callTool(owner, 'upgrade_report', { slug: 'bears' });
    expect(text).toBe(
      'bears has no saved upgrades, so there is no report to make. update_deck’s add_upgrade records them.',
    );
  });

  it('opens nothing through /download, even for a link made for a report', async () => {
    const userId = (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(OWNER).first()).id;
    const { token } = await signLink(
      env.DOWNLOAD_SIGNING_KEY,
      DOWNLOAD_PURPOSE,
      { user: userId, report: 'upgrades', deck: 'bears', pricing: 'unowned', images: 'link' },
      { now: Date.now(), ttlMs: 60_000 },
    );
    const response = await call(`/download?token=${token}`, {
      headers: { 'Cf-Access-Jwt-Assertion': await accessAssertion(OWNER) },
    });
    expect(response.status).toBe(403);
    const reasons = (
      await env.DB.prepare("SELECT detail FROM auth_events WHERE type = 'download_refused'").all()
    ).results.map((row) => JSON.parse(row.detail).reason);
    expect(reasons).toEqual(['report links are retired']);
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
