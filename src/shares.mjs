// Shared report pages: a snapshot of a report page, stored in R2 when the owner shares it, and shown to
// anyone holding its link at /share?key=... until it expires or the owner revokes it. The key is 256
// random bits and only its SHA-256 is stored. Viewers never reach the owner's data: the page is frozen
// HTML with its images inside it, served sandboxed (an opaque origin with no cookies or storage of this
// site) under a CSP that allows only its own two scripts, its styles and Google Fonts.
import { PAGE_SCRIPTS } from './report/upgrade-html.mjs';
import { escapeHtml, htmlPage } from './http.mjs';
import { logAuthEvent } from './auth/users.mjs';

export const SHARE_DAYS = { default: 30, max: 90 };
// Live shares per person, which bounds what anyone can keep in R2.
export const MAX_SHARES = 25;
// A page with every image embedded is a few MB at most.
export const MAX_SHARE_BYTES = 8 * 1024 * 1024;
const DAY_MS = 86_400_000;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const R2_PREFIX = 'shares/';

const encoder = new TextEncoder();

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const randomToken = (size) => base64url(crypto.getRandomValues(new Uint8Array(size)));

async function sha256(text, encode = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
}

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

let scriptHashes;
// 'sha256-...' sources for the page's inline scripts, worked out once per isolate.
async function scriptSources() {
  scriptHashes ??= Promise.all(PAGE_SCRIPTS.map(async (script) => `'sha256-${await sha256(script, toBase64)}'`));
  return (await scriptHashes).join(' ');
}

// Deletes the person's expired shares and their R2 objects.
export async function pruneShares(env, userId, now) {
  const { results } = await env.DB.prepare('SELECT id, r2_key FROM report_shares WHERE user_id = ? AND expires_at <= ?')
    .bind(userId, now)
    .all();
  if (!results.length) return;
  await env.UPLOADS.delete(results.map((row) => row.r2_key));
  await env.DB.batch(
    results.map((row) => env.DB.prepare('DELETE FROM report_shares WHERE id = ? AND user_id = ?').bind(row.id, userId)),
  );
}

// The person's live shares, newest first.
export async function listShares(env, userId, now) {
  await pruneShares(env, userId, now);
  const { results } = await env.DB.prepare(
    `SELECT id, kind, deck_slug, title, pricing, size, created_at, expires_at, views, last_viewed_at
       FROM report_shares WHERE user_id = ? ORDER BY created_at DESC, id`,
  )
    .bind(userId)
    .all();
  return results;
}

// Stores a page and returns { id, key, expiresAt }, or { problem } when the person has too many shares
// or the page is too big.
export async function createShare(env, userId, { kind, deckSlug, title, pricing, html, days, now }) {
  const live = await listShares(env, userId, now);
  if (live.length >= MAX_SHARES) return { problem: 'too many' };
  const body = encoder.encode(html);
  if (body.byteLength > MAX_SHARE_BYTES) return { problem: 'too big' };
  const id = randomToken(9);
  const key = randomToken(32);
  const r2Key = `${R2_PREFIX}${id}`;
  const expiresAt = now + days * DAY_MS;
  await env.UPLOADS.put(r2Key, body, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
  await env.DB.prepare(
    `INSERT INTO report_shares (id, key_hash, user_id, kind, deck_slug, title, pricing, size, r2_key, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, await sha256(key), userId, kind, deckSlug, title, pricing, body.byteLength, r2Key, now, expiresAt)
    .run();
  return { id, key, expiresAt };
}

// Revokes one of the person's shares: its row and object go at once. Returns whether it was theirs.
export async function revokeShare(env, userId, id) {
  const row = await env.DB.prepare('SELECT r2_key FROM report_shares WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first();
  if (!row) return false;
  await env.UPLOADS.delete(row.r2_key);
  await env.DB.prepare('DELETE FROM report_shares WHERE id = ? AND user_id = ?').bind(id, userId).run();
  return true;
}

export const shareUrl = (origin, key) => {
  const url = new URL('/share', origin);
  url.searchParams.set('key', key);
  return url.toString();
};

// Every refusal looks the same, so a probe can't tell a wrong key from an expired or revoked one.
const gone = () =>
  htmlPage(
    'MTG Assistant',
    `<h1>Not available</h1><p>${escapeHtml('This shared page doesn’t exist, has expired, or was taken down by the person who shared it.')}</p>`,
    { status: 404 },
  );

async function findShare(env, key, now) {
  if (!KEY.test(key ?? '')) return { problem: 'malformed key' };
  const share = await env.DB.prepare(
    `SELECT s.id, s.user_id, s.deck_slug, s.r2_key, s.expires_at, u.disabled
       FROM report_shares s JOIN users u ON u.id = s.user_id WHERE s.key_hash = ?`,
  )
    .bind(await sha256(key))
    .first();
  if (!share) return { problem: 'unknown key' };
  if (share.expires_at <= now) return { problem: 'expired', share };
  if (share.disabled) return { problem: 'owner disabled', share };
  return { share };
}

// GET /share?key=...: the page, to anyone with the key. No sign-in, by design.
export async function handleShare(request, env) {
  const now = Date.now();
  const { share, problem } = await findShare(env, new URL(request.url).searchParams.get('key'), now);
  const refuse = async (reason) => {
    await logAuthEvent(env.DB, request, 'share_refused', { detail: { reason, share: share?.id } });
    return gone();
  };
  if (problem) {
    if (problem === 'expired') await pruneShares(env, share.user_id, now);
    return refuse(problem);
  }
  const object = await env.UPLOADS.get(share.r2_key);
  if (!object) return refuse('missing object');
  await env.DB.prepare('UPDATE report_shares SET views = views + 1, last_viewed_at = ? WHERE id = ?')
    .bind(now, share.id)
    .run();
  await logAuthEvent(env.DB, request, 'share_viewed', { detail: { share: share.id, deck: share.deck_slug } });
  return new Response(object.body, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': [
        'sandbox allow-scripts',
        "default-src 'none'",
        `script-src ${await scriptSources()}`,
        "style-src 'unsafe-inline' https://fonts.googleapis.com",
        'font-src https://fonts.gstatic.com',
        'img-src data:',
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'private, no-store',
    },
  });
}
