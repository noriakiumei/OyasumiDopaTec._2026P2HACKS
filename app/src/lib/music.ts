export const MUSIC_QUERY_LIMIT = 100;

export type MusicTrack = {
  trackId: number;
  title: string;
  artist: string;
  artworkUrl: string | null;
  previewUrl: string | null;
};
