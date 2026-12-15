// Card images for reports. Scryfall serves each printing's image as a file at a path built from its ID,
// so a page links those files directly rather than Scryfall's API (/cards/named?format=image), whose
// rate limit stops a page of images partway down. Embedded images are fetched once at small size,
// through the outbound allowlist, kept in the Worker's cache, and inlined as data URIs.
import { boundedBytes, outboundFetch } from '../outbound.mjs';

export const IMAGE_SIZES = { small: 146, normal: 488 };
// A small JPEG is about 10–20 KB; anything far past that isn't one.
const MAX_IMAGE_BYTES = 512 * 1024;
// Images fetched at once, so a page of them doesn't open dozens of connections.
const CONCURRENCY = 6;
const CACHE_SECONDS = 30 * 86_400;
const PRINTING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The image file of a printing's front face, or null for an ID that isn't a Scryfall ID.
export function imageUrl(printingId, size = 'small') {
  if (!PRINTING_ID.test(printingId ?? '') || !IMAGE_SIZES[size]) return null;
  return `https://cards.scryfall.io/${size}/front/${printingId[0]}/${printingId[1]}/${printingId}.jpg`;
}

function toBase64(bytes) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

const workersCache = () => (typeof caches === 'undefined' ? null : caches.default);

// One image as a data URI, from the cache or Scryfall; null if it can't be had, so the page shows its
// fallback tile.
async function embedOne(url, cache) {
  const cached = await cache?.match(url);
  const response = cached ?? (await outboundFetch(url, { headers: { Accept: 'image/jpeg,image/*' } }));
  const type = response.headers.get('Content-Type') ?? '';
  if (!response.ok || !/^image\/(jpeg|png|webp)$/.test(type.split(';')[0].trim())) {
    await response.body?.cancel();
    return null;
  }
  const bytes = await boundedBytes(response, MAX_IMAGE_BYTES);
  if (!cached && cache) {
    await cache.put(
      url,
      new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': `public, max-age=${CACHE_SECONDS}` } }),
    );
  }
  return `data:${type.split(';')[0].trim()};base64,${toBase64(bytes)}`;
}

// Data URIs for the printings' small images, by printing ID; each image is fetched once. Returns
// { images, failed }, failed counting images left to the fallback tile.
export async function embedImages(printingIds, { cache = workersCache() } = {}) {
  const urls = [...new Set(printingIds)].map((id) => [id, imageUrl(id)]).filter(([, url]) => url);
  const images = new Map();
  let failed = 0;
  for (let start = 0; start < urls.length; start += CONCURRENCY) {
    await Promise.all(
      urls.slice(start, start + CONCURRENCY).map(async ([id, url]) => {
        try {
          const uri = await embedOne(url, cache);
          if (uri) images.set(id, uri);
          else failed += 1;
        } catch {
          // A refused, failed or oversized fetch leaves the card to its fallback tile, as a 404 does.
          failed += 1;
        }
      }),
    );
  }
  return { images, failed };
}
