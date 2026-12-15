// upgrade_report's shared links, list_shares and revoke_share through /mcp, and shared pages through /share, on the shared
// fixture's bears deck, with Commander Spellbook and Scryfall's image files mocked.
import { env } from 'cloudflare:test';
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { call } from './helpers.mjs';
import { ID, OWNER, callTool, loadFixtureCards, seedPeople } from './tool-fixtures.mjs';
import { MAX_SHARES } from '../../src/shares.mjs';

let owner;
let other;

beforeAll(loadFixtureCards);

beforeEach(async () => {
  ({ owner, other } = await seedPeople());
});

const ELVES_IMAGE = `https://cards.scryfall.io/small/front/1/1/${ID.elves}.jpg`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

function mockSites() {
  const previous = globalThis.fetch;
  const fetched = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://backend.commanderspellbook.com/find-my-combos') {
      fetched.push(url);
      return Response.json({ results: { included: [], almostIncluded: [] } });
    }
    if (url.startsWith('https://cards.scryfall.io/')) {
      fetched.push(url);
      return url === ELVES_IMAGE
        ? new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } })
        : new Response('Not found', { status: 404 });
    }
    return previous(input, init);
  });
  return fetched;
}

const linkIn = (text) => new URL(text.match(/https:\/\/\S+\/share\?key=\S+/)[0]);
const idIn = (text) => text.match(/revoke_share with id (\S+) /)[1];
// No Access assertion: a shared page is for people without an account.
const view = (url) => call(url.pathname + url.search);
const share = async (args = {}) => (await callTool(owner, 'upgrade_report', { slug: 'bears', ...args })).text;
const events = async (type) =>
  (await env.DB.prepare('SELECT detail FROM auth_events WHERE type = ?').bind(type).all()).results.map((row) =>
    JSON.parse(row.detail),
  );

describe('upgrade_report', () => {
  it('stores a snapshot anyone with the link can view, sandboxed', async () => {
    const fetched = mockSites();
    const text = await share();
    expect(text).toMatch(/^Bears: 1 upgrade swap, priced as if every add were bought\./);
    expect(text).toMatch(/Anyone with this link can open it, without signing in, until \d{4}-\d\d-\d\d \(30 days\)/);
    // Built once, when shared: Spellbook and each image once, and nothing again when viewed.
    const built = fetched.length;
    expect(fetched).toContain(ELVES_IMAGE);

    const link = linkIn(text);
    expect(link.searchParams.get('key')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const response = await view(link);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    const csp = response.headers.get('Content-Security-Policy');
    expect(csp).toMatch(/^sandbox allow-scripts; default-src 'none'; script-src 'sha256-/);
    expect(csp).toContain('img-src data:;');
    expect(csp).not.toContain('allow-same-origin');
    const html = await response.text();
    expect(html).toContain('data:image/jpeg;base64,');
    expect(html).not.toContain('https://cards.scryfall.io/');
    expect(html).toMatch(/Shared snapshot; the link stops working \d{4}-\d\d-\d\d/);
    // Every inline script is allowed by its hash, and nothing else is.
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, body]) => body);
    expect(scripts.length).toBe(2);
    for (const script of scripts) {
      expect(csp).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`);
    }
    expect(fetched.length).toBe(built);

    await view(link);
    const listed = (await callTool(owner, 'list_shares')).text;
    expect(listed).toMatch(
      new RegExp(`- ${idIn(text)}: Bears: upgrades \\(bears, priced all\\), shared .*, 2 views, last `),
    );
    expect(listed).not.toContain(link.searchParams.get('key'));
    expect(await events('share_viewed')).toEqual([
      { share: idIn(text), deck: 'bears' },
      { share: idIn(text), deck: 'bears' },
    ]);
  });

  it('keeps only the key’s hash', async () => {
    mockSites();
    const text = await share({ days: 7 });
    const key = linkIn(text).searchParams.get('key');
    const row = await env.DB.prepare('SELECT * FROM report_shares WHERE id = ?').bind(idIn(text)).first();
    expect(JSON.stringify(row)).not.toContain(key);
    expect(row.key_hash).toBe(createHash('sha256').update(key).digest('hex'));
    expect(row.expires_at - row.created_at).toBe(7 * 86_400_000);
  });

  it('stays as it was when the deck changes', async () => {
    mockSites();
    const link = linkIn(await share());
    await callTool(owner, 'update_deck', { slug: 'bears', ops: [{ op: 'remove_upgrade', add: 'Bearded Bear' }] });
    const response = await view(link);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Bearded Bear');
  });

  it('warns that unowned pricing shows what the person owns', async () => {
    mockSites();
    expect(await share({ pricing: 'unowned' })).toContain('the page shows which adds you already own');
  });

  it('refuses a deck without upgrades, and past the limit', async () => {
    mockSites();
    await callTool(owner, 'update_deck', { slug: 'bears', ops: [{ op: 'remove_upgrade', add: 'Bearded Bear' }] });
    expect(await share()).toBe(
      'bears has no saved upgrades, so there is no report to make. update_deck’s add_upgrade records them.',
    );
    const userId = (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(OWNER).first()).id;
    await env.DB.batch(
      Array.from({ length: MAX_SHARES }, (_, n) =>
        env.DB.prepare(
          `INSERT INTO report_shares (id, key_hash, user_id, kind, deck_slug, title, pricing, size, r2_key, created_at, expires_at)
           VALUES (?, ?, ?, 'upgrades', 'bears', 'Bears: upgrades', 'all', 1, ?, ?, ?)`,
        ).bind(
          `share${String(n).padStart(7, '0')}`,
          `hash${n}`,
          userId,
          `shares/x${n}`,
          Date.now(),
          Date.now() + 86_400_000,
        ),
      ),
    );
    await callTool(owner, 'update_deck', {
      slug: 'bears',
      ops: [{ op: 'add_upgrade', add: 'Bearded Bear', cut: 'Llanowar Elves', reason: 'x' }],
    });
    const { text, isError } = await callTool(owner, 'upgrade_report', { slug: 'bears' });
    expect(isError).toBe(true);
    expect(text).toMatch(/You have 25 shared pages already/);
  });
});

describe('shared page refusals', () => {
  const gone = async (response) => {
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('This shared page doesn’t exist, has expired, or was taken down');
  };

  it('looks the same for a malformed, unknown, revoked or expired key', async () => {
    mockSites();
    await gone(await call('/share?key=short'));
    await gone(await call(`/share?key=${'A'.repeat(43)}`));
    await gone(await call('/share'));

    const revoked = await share();
    expect((await callTool(owner, 'revoke_share', { id: idIn(revoked) })).text).toBe(
      `Revoked ${idIn(revoked)}: its link no longer opens.`,
    );
    await gone(await view(linkIn(revoked)));
    expect(await env.UPLOADS.get(`shares/${idIn(revoked)}`)).toBeNull();

    const expired = await share();
    await env.DB.prepare('UPDATE report_shares SET expires_at = 1 WHERE id = ?').bind(idIn(expired)).run();
    await gone(await view(linkIn(expired)));
    // Expiry removes the row and the stored page.
    expect(await env.DB.prepare('SELECT id FROM report_shares WHERE id = ?').bind(idIn(expired)).first()).toBeNull();
    expect(await env.UPLOADS.get(`shares/${idIn(expired)}`)).toBeNull();

    expect((await events('share_refused')).map((detail) => detail.reason)).toEqual([
      'malformed key',
      'unknown key',
      'malformed key',
      'unknown key',
      'expired',
    ]);
  });

  it('stops serving a disabled person’s pages', async () => {
    mockSites();
    const link = linkIn(await share());
    await env.DB.prepare('UPDATE users SET disabled = 1 WHERE email = ?').bind(OWNER).run();
    await gone(await view(link));
  });

  it('lets no one else list or revoke a person’s shares', async () => {
    mockSites();
    const text = await share();
    expect((await callTool(other, 'list_shares')).text).toBe('No shared pages.');
    const { text: refused, isError } = await callTool(other, 'revoke_share', { id: idIn(text) });
    expect(isError).toBe(true);
    expect(refused).toBe(`No shared page with id ${idIn(text)}; list_shares lists yours`);
    expect((await view(linkIn(text))).status).toBe(200);
  });
});
