import { fetchItunesTracks } from "@/lib/itunes-search";
import { MUSIC_CACHE_SECONDS, MUSIC_SEARCH_BUSY, type MusicTrack } from "@/lib/music";

const MAX_CACHED_QUERIES = 100;
const directResults = new Map<string, { tracks: MusicTrack[]; expiresAt: number }>();

export async function searchMusicFromBrowser(query: string, signal: AbortSignal): Promise<MusicTrack[]> {
  const cached = directResults.get(query);
  if (cached && cached.expiresAt > Date.now()) return cached.tracks;

  const params = new URLSearchParams({ q: query });
  const response = await fetch(`/api/search/music?${params}`, { signal });
  if (response.ok) {
    const { tracks }: { tracks: MusicTrack[] } = await response.json();
    return tracks;
  }

  // The Worker shares an upstream quota. The browser can use the same public iTunes endpoint.
  const failure: unknown = response.status === 503 ? await response.json() : null;
  if (!failure || typeof failure !== "object" || !("error" in failure) || failure.error !== MUSIC_SEARCH_BUSY) {
    throw new Error("Music search failed");
  }
  const tracks = await fetchItunesTracks(query, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
  directResults.delete(query);
  directResults.set(query, { tracks, expiresAt: Date.now() + MUSIC_CACHE_SECONDS * 1000 });
  if (directResults.size > MAX_CACHED_QUERIES) {
    const oldestKey = directResults.keys().next().value;
    if (oldestKey !== undefined) directResults.delete(oldestKey);
  }
  return tracks;
}
