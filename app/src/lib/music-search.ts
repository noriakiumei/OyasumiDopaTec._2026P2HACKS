import { fetchItunesTracks } from "@/lib/itunes-search";
import { MUSIC_CACHE_SECONDS, type MusicTrack } from "@/lib/music";

const MAX_CACHED_QUERIES = 200;
const RATE_LIMIT_PAUSE_MS = 30_000;

type SearchResult = { tracks: MusicTrack[] };
type CachedSearch = { expiresAt: number; result: SearchResult };

const localCache = new Map<string, CachedSearch>();
const pendingSearches = new Map<string, Promise<SearchResult>>();
let retryItunesAt = 0;

export async function searchMusic(query: string, origin: string): Promise<SearchResult> {
  const cacheKey = new URL("/api/search/music", origin);
  cacheKey.searchParams.set("q", query);
  const key = cacheKey.href;

  const cached = localCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  const pending = pendingSearches.get(key);
  if (pending) return pending;

  const search = loadSearch(query, key);
  pendingSearches.set(key, search);
  try {
    return await search;
  } finally {
    pendingSearches.delete(key);
  }
}

async function loadSearch(query: string, key: string): Promise<SearchResult> {
  // Workers use the edge cache across requests; local Next.js has no Workers cache.
  const workerCaches = globalThis.caches as (CacheStorage & { default?: Cache }) | undefined;
  const edgeCache = workerCaches?.default;
  const cached = await edgeCache?.match(key).catch(() => undefined);
  if (cached) return cached.json();

  if (Date.now() < retryItunesAt) throw new Error("iTunes search is rate limited", { cause: 429 });
  let tracks: MusicTrack[];
  try {
    tracks = await fetchItunesTracks(query, AbortSignal.timeout(8000));
  } catch (error) {
    if (error instanceof Error && error.cause === 429) retryItunesAt = Date.now() + RATE_LIMIT_PAUSE_MS;
    throw error;
  }

  const result = { tracks };
  localCache.delete(key);
  localCache.set(key, { expiresAt: Date.now() + MUSIC_CACHE_SECONDS * 1000, result });
  if (localCache.size > MAX_CACHED_QUERIES) {
    const oldestKey = localCache.keys().next().value;
    if (oldestKey !== undefined) localCache.delete(oldestKey);
  }

  await edgeCache?.put(key, Response.json(result, {
    headers: { "Cache-Control": `public, max-age=${MUSIC_CACHE_SECONDS}` },
  })).catch(() => undefined);
  return result;
}
