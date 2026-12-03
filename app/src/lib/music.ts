export const MUSIC_QUERY_LIMIT = 100;
export const MUSIC_CACHE_SECONDS = 24 * 60 * 60;
export const MUSIC_SEARCH_BUSY = "music_search_busy";

export type MusicTrack = {
  trackId: number;
  title: string;
  artist: string;
  artworkUrl: string | null;
  previewUrl: string | null;
};
