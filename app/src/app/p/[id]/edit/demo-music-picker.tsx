"use client";

import { useState } from "react";
import type { MusicTrack } from "@/lib/music";
import { LIMITS } from "@/lib/page-input";
import { MusicSearch } from "./music-search";

export function DemoMusicPicker() {
  const [selected, setSelected] = useState<MusicTrack[]>([]);

  return (
    <div className="space-y-6">
      {selected.length > 0 && (
        <section aria-labelledby="selected-music-heading" className="space-y-3">
          <h2 id="selected-music-heading" className="font-serif text-xl">選んだ曲</h2>
          <p role="status" className="text-sm text-muted">
            {selected.length} / {LIMITS.items} 曲。画面を開き直すと選択はリセットされます。
          </p>
          <ul className="space-y-2">
            {selected.map((track) => (
              <li key={track.trackId} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card p-3">
                <div className="min-w-0 break-words">
                  <p className="font-bold">{track.title}</p>
                  <p className="text-sm text-muted">{track.artist}</p>
                </div>
                <button
                  type="button"
                  className="min-h-11 shrink-0 px-2 text-sm underline"
                  aria-label={`${track.title}を外す`}
                  onClick={() => setSelected((tracks) => tracks.filter((item) => item.trackId !== track.trackId))}
                >
                  外す
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <MusicSearch
        selectedTrackIds={selected.map((track) => track.trackId)}
        selectionFull={selected.length >= LIMITS.items}
        onSelect={(track) => setSelected((tracks) => [...tracks, track])}
      />
    </div>
  );
}
