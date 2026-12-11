/** Text helpers shared by the cache key and the local pre-filter. */

/**
 * Collapse whitespace and drop trailing URL noise so the same post seen twice
 * hits the cache. Case and punctuation stay, because the model reads them.
 */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+$/g, '')
    .trim();
}

/**
 * Cache key. Lowercased and URL-stripped so the same sentence with a different
 * tracking link is one entry.
 */
export function cacheKeyFor(text: string, model: string): string {
  const base = normalizeText(text)
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ');
  return `${model}::${base}`;
}

/** SHA-256 hex digest, used to keep long keys out of `chrome.storage`. */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
