import { z } from "zod";
import type { MusicTrack } from "@/lib/music";

const CACHE_SECONDS = 24 * 60 * 60;
const MAX_CACHED_QUERIES = 200;

const httpsUrl = z.url({ protocol: /^https$/ });
const itunesSong = z.object({
  kind: z.literal("song"),
  trackId: z.number().int().positive(),
  trackName: z.string().min(1),
  artistName: z.string().min(1),
  artworkUrl100: httpsUrl.nullable().catch(null),
  previewUrl: httpsUrl.nullable().catch(null),
});
const itunesResults = z.object({ results: z.array(z.unknown()) });

type SearchResult = { tracks: MusicTrack[] };
type CachedSearch = { expiresAt: number; result: SearchResult };

const localCache = new Map<string, CachedSearch>();
const pendingSearches = new Map<string, Promise<SearchResult>>();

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

  const url = new URL("https://itunes.apple.com/search");
  url.search = new URLSearchParams({
    term: query,
    country: "JP",
    lang: "ja_jp",
    media: "music",
    entity: "song",
    limit: "15",
  }).toString();

  // Cloudflare forwards no-store as no-cache headers, which can bypass Apple's cached search results.
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("iTunes search failed", { cause: response.status });

  const { results } = itunesResults.parse(await response.json());
  const tracks = new Map<number, MusicTrack>();
  for (const item of results) {
    const song = itunesSong.safeParse(item);
    if (!song.success || tracks.has(song.data.trackId)) continue;
    const { trackId, trackName, artistName, artworkUrl100, previewUrl } = song.data;
    tracks.set(trackId, { trackId, title: trackName, artist: artistName, artworkUrl: artworkUrl100, previewUrl });
  }

  const result = { tracks: [...tracks.values()] };
  localCache.delete(key);
  localCache.set(key, { expiresAt: Date.now() + CACHE_SECONDS * 1000, result });
  if (localCache.size > MAX_CACHED_QUERIES) {
    const oldestKey = localCache.keys().next().value;
    if (oldestKey !== undefined) localCache.delete(oldestKey);
  }

  await edgeCache?.put(key, Response.json(result, {
    headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}` },
  })).catch(() => undefined);
  return result;
}
