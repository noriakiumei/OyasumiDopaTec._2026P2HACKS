import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { searchMusicFromBrowser } from "@/lib/browser-music-search";
import { MUSIC_QUERY_LIMIT, type MusicTrack } from "@/lib/music";

const PREVIEW_SECONDS = 30;

type SearchState = { query: string; tracks: MusicTrack[] } | { query: string; failed: true };

type Props = {
  selectedTrackIds: number[];
  remainingSlots: number;
  onSelect: (track: MusicTrack) => void;
};

export function MusicSearch({ selectedTrackIds, remainingSlots, onSelect }: Props) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState<SearchState>();
  const [retry, setRetry] = useState(0);
  const [playingId, setPlayingId] = useState<number>();
  const [previewError, setPreviewError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const query = input.trim().replace(/\s+/g, " ");
  const currentSearch = search?.query === query ? search : undefined;

  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  useEffect(() => {
    if (!query) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const tracks = await searchMusicFromBrowser(query, controller.signal);
        if (!controller.signal.aborted) setSearch({ query, tracks });
      } catch {
        if (!controller.signal.aborted) setSearch({ query, failed: true });
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, retry]);

  function stopPreview() {
    const audio = audioRef.current;
    if (audio?.hasAttribute("src")) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setPlayingId(undefined);
  }

  function updateInput(nextInput: string) {
    if (nextInput.trim().replace(/\s+/g, " ") !== query) {
      stopPreview();
      setSearch(undefined);
      setPreviewError(false);
    }
    setInput(nextInput);
  }

  function togglePreview(track: MusicTrack) {
    const audio = audioRef.current;
    if (!audio || !track.previewUrl) return;

    setPreviewError(false);
    if (playingId === track.trackId) {
      stopPreview();
      return;
    }

    audio.src = track.previewUrl;
    setPlayingId(track.trackId);
    void audio.play().catch((error: unknown) => {
      if (audio.src !== track.previewUrl || (error instanceof DOMException && error.name === "AbortError")) return;
      stopPreview();
      setPreviewError(true);
    });
  }

  const tracks = currentSearch && "tracks" in currentSearch ? currentSearch.tracks : [];
  const storeTrack = tracks.find((track) => track.trackId === playingId) ?? tracks[0];

  return (
    <section className="space-y-4" aria-labelledby="music-search-heading">
      <h2 id="music-search-heading" className="font-serif text-xl">曲を探す</h2>
      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">曲名・アーティスト名</span>
        <input
          ref={inputRef}
          type="search"
          value={input}
          maxLength={MUSIC_QUERY_LIMIT}
          onChange={(event) => updateInput(event.target.value)}
          className="rounded-xl border border-line bg-card px-4 py-3 text-base"
        />
      </label>

      <div role="status" className="text-sm text-muted">
        {query && !currentSearch && "検索中…"}
        {currentSearch && "tracks" in currentSearch && tracks.length === 0 && "曲が見つかりませんでした。"}
        {currentSearch && "failed" in currentSearch && "曲を検索できませんでした。"}
        {previewError && "試聴を再生できませんでした。"}
      </div>
      {currentSearch && "failed" in currentSearch && (
        <button type="button" className="min-h-11 underline" onClick={() => {
          setSearch(undefined);
          setRetry((attempt) => attempt + 1);
        }}>
          もう一度検索する
        </button>
      )}

      {/* Playback is controlled by the track buttons, and the clip comes directly from iTunes. */}
      <audio
        ref={audioRef}
        preload="none"
        onEnded={stopPreview}
        onTimeUpdate={(event) => {
          if (event.currentTarget.currentTime >= PREVIEW_SECONDS) stopPreview();
        }}
        onError={(event) => {
          if (!event.currentTarget.hasAttribute("src")) return;
          stopPreview();
          setPreviewError(true);
        }}
      />
      {storeTrack && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <p>試聴提供 iTunes</p>
          <a
            href={`https://itunes.apple.com/jp/song/id${storeTrack.trackId}?app=itunes`}
            aria-label={`${storeTrack.title}を iTunes Store で開く`}
            target="_blank"
            rel="noreferrer"
          >
            <Image
              unoptimized
              src="https://marketing.services.apple/api/storage/images/64e3de01fe821600071349d4/en-us-large%401x.png"
              alt="iTunes Store"
              width={120}
              height={40}
              className="h-8 w-auto object-contain"
            />
          </a>
        </div>
      )}

      {tracks.length > 0 && (
        <ul className="space-y-3">
          {tracks.map((track) => {
            const selected = selectedTrackIds.includes(track.trackId);
            const playing = playingId === track.trackId;
            return (
              <li key={track.trackId} className="space-y-3 rounded-xl border border-line bg-card p-3">
                <div className="flex items-center gap-3">
                  {track.artworkUrl && (
                    <Image unoptimized src={track.artworkUrl} alt="" width={56} height={56} className="shrink-0 rounded-md" />
                  )}
                  <div className="min-w-0 break-words">
                    <p className="font-bold">{track.title}</p>
                    <p className="text-sm text-muted">{track.artist}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
                  {track.previewUrl ? (
                    <button
                      type="button"
                      className="min-h-11 rounded-full border border-line px-4"
                      aria-label={`${track.title}を${playing ? "停止" : "試聴"}`}
                      onClick={() => togglePreview(track)}
                    >
                      {playing ? "停止" : "試聴"}
                    </button>
                  ) : <span className="text-muted">試聴なし</span>}
                  <button
                    type="button"
                    className="min-h-11 rounded-full bg-ink px-4 font-bold text-paper disabled:opacity-50"
                    aria-label={`${track.title}を${selected ? "選択済み" : "選ぶ"}`}
                    disabled={selected || remainingSlots <= 0}
                    onClick={() => {
                      onSelect(track);
                      updateInput("");
                      if (remainingSlots > 1) inputRef.current?.focus();
                    }}
                  >
                    {selected ? "選択済み" : "選ぶ"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
