import { z } from "zod";
import type { MusicTrack } from "@/lib/music";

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

export async function fetchItunesTracks(query: string, signal: AbortSignal): Promise<MusicTrack[]> {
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
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("iTunes search failed", { cause: response.status });

  const { results } = itunesResults.parse(await response.json());
  const tracks = new Map<number, MusicTrack>();
  for (const item of results) {
    const song = itunesSong.safeParse(item);
    if (!song.success || tracks.has(song.data.trackId)) continue;
    const { trackId, trackName, artistName, artworkUrl100, previewUrl } = song.data;
    tracks.set(trackId, { trackId, title: trackName, artist: artistName, artworkUrl: artworkUrl100, previewUrl });
  }
  return [...tracks.values()];
}
