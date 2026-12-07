"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { editPath, getEditKey, rememberEditKey } from "@/lib/edit-link";
import type { MusicTrack } from "@/lib/music";
import { LIMITS, type UpdatePageInput } from "@/lib/page-input";
import type { Item, Page } from "@/lib/types";
import { MusicSearch } from "./music-search";
import { TrackList } from "./track-list";
import { PersonForm } from "./person-form";

const saveDelay = 600;
const trialTracks: MusicTrack[] = [
  { trackId: 1459216694, title: "Pretender", artist: "Official髭男dism", artworkUrl: null, previewUrl: null },
  { trackId: 1536027148, title: "白日", artist: "King Gnu", artworkUrl: null, previewUrl: null },
  { trackId: 1537460612, title: "Lemon", artist: "米津玄師", artworkUrl: null, previewUrl: null },
];

type Loaded = { page: Page; key: string };
type Draft = Pick<Page, "title" | "items" | "visibility">;

export function PageEditor({ id }: { id: string }) {
  const [result, setResult] = useState<Loaded | "missing" | "error">();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const key = getEditKey(id);
      if (!key) {
        setResult("missing");
        return;
      }
      try {
        const response = await fetch(`/api/pages/${encodeURIComponent(id)}`, {
          headers: { "X-Edit-Key": key },
          signal: controller.signal,
        });
        if (response.status === 404) {
          setResult("missing");
          return;
        }
        if (!response.ok) throw new Error("Could not load the page");
        const data: { page: Page; canEdit: boolean } = await response.json();
        if (controller.signal.aborted) return;
        if (data.canEdit) {
          rememberEditKey(id, key);
          setResult({ page: data.page, key });
        } else {
          setResult("missing");
        }
      } catch {
        if (!controller.signal.aborted) setResult("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [id, retry]);

  if (!result) return <p role="status" className="text-muted">読みこみ中…</p>;
  if (result === "missing") {
    return <><p role="alert">編集用リンクを確認して開いてください。</p><Link className="underline" href="/new">新しいページをつくる</Link></>;
  }
  if (result === "error") {
    return <><p role="alert">ページを読みこめませんでした。</p><button className="min-h-11 self-start underline" onClick={() => {
      setResult(undefined);
      setRetry((attempt) => attempt + 1);
    }}>もう一度読みこむ</button></>;
  }
  return <Editor page={result.page} editKey={result.key} />;
}

function Editor({ page, editKey }: { page: Page; editKey: string }) {
  const [saved, setSaved] = useState<Draft>(page);
  const [draft, setDraft] = useState<Draft>(page);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copy, setCopy] = useState<"copied" | "manual">();
  const { title, items } = draft;
  const isPerson = page.topicId === "life-changing-person";
  const dirty = title !== saved.title || items !== saved.items || draft.visibility !== saved.visibility;
  const blankTitle = !title.trim();
  const remaining = LIMITS.items - items.length;
  const selectedTrackIds = items.filter((item) => item.source === "itunes").map((item) => Number(item.externalId));

  useEffect(() => {
    if (saving || failed || !dirty) return;
    const patch: UpdatePageInput = {};
    if (title !== saved.title && !blankTitle) patch.title = title;
    if (draft.visibility !== saved.visibility) patch.visibility = draft.visibility;
    if (items !== saved.items) patch.items = items.map((item) => ({
      kind: item.kind, title: item.title, subtitle: item.subtitle, comment: item.comment,
      imageUrl: item.imageUrl, previewUrl: item.previewUrl, source: item.source ?? null,
      externalId: item.externalId ?? null, personDisplay: item.personDisplay ?? null,
    }));
    if (Object.keys(patch).length === 0) return;

    const timer = window.setTimeout(async () => {
      setSaving(true);
      try {
        const response = await fetch(`/api/pages/${encodeURIComponent(page.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "X-Edit-Key": editKey },
          body: JSON.stringify(patch),
        });
        if (!response.ok) throw new Error("Could not save the page");
        setSaved({
          title: patch.title ?? saved.title,
          items: patch.items ? items : saved.items,
          visibility: patch.visibility ?? saved.visibility,
        });
      } catch {
        setFailed(true);
      } finally {
        setSaving(false);
      }
    }, saveDelay);
    return () => window.clearTimeout(timer);
  }, [blankTitle, dirty, draft.visibility, editKey, failed, items, page.id, saved, saving, title]);

  useEffect(() => {
    if (!dirty && !saving) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [dirty, saving]);

  function addMusicTrack(track: MusicTrack) {
    const externalId = String(track.trackId);
    const item: Item = {
      id: `itunes:${externalId}`,
      kind: "song",
      title: track.title.slice(0, LIMITS.itemTitle),
      subtitle: track.artist.slice(0, LIMITS.itemTitle),
      imageUrl: track.artworkUrl,
      previewUrl: track.previewUrl,
      source: "itunes",
      externalId,
      comment: "",
    };
    setDraft((current) => {
      if (current.items.length >= LIMITS.items || current.items.some((existing) =>
        existing.source === "itunes" && existing.externalId === externalId)) return current;
      return { ...current, items: [...current.items, item] };
    });
  }

  const path = editPath(page.id, editKey);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setCopy("copied");
    } catch {
      setCopy("manual");
    }
  }

  return (
    <>
      <header className="space-y-4">
        <h1 className="font-serif text-3xl">ページを編集</h1>
        <label className="flex flex-col gap-2">
          <span className="text-sm text-muted">ページの見出し</span>
          <input value={title} maxLength={LIMITS.title} aria-invalid={blankTitle}
            onChange={(event) => {
              const value = event.target.value;
              setDraft((current) => ({ ...current, title: value }));
            }}
            className="w-full rounded-xl border border-line bg-card px-4 py-3 font-serif text-xl" />
        </label>
        <p role="status" className="min-h-5 text-sm text-muted">
          {failed ? "保存できませんでした。" : saving ? "保存中…" : blankTitle ? "見出しを入力してください。" : dirty ? "保存待ち…" : "保存済み"}
        </p>
        {failed && <button type="button" className="min-h-11 underline" onClick={() => setFailed(false)}>保存を再試行する</button>}
      </header>

      <section className="space-y-2 rounded-xl border border-line bg-card p-4">
        <label className="flex flex-col gap-2">
          <span className="font-bold">公開範囲</span>
          <select value={draft.visibility} onChange={(event) => {
            const visibility = event.target.value as Page["visibility"];
            setDraft((current) => ({ ...current, visibility }));
          }} className="min-h-11 rounded-lg border border-line bg-paper px-3">
            <option value="private">自分だけ</option>
            <option value="unlisted">リンクを知っている人だけ</option>
            <option value="public">全体に公開</option>
          </select>
        </label>
        <p className="text-sm text-muted">写真を含むページ内の内容は、この設定と同じ範囲で見られます。</p>
        {draft.visibility !== "private" && <Link href={`/p/${page.id}`} className="inline-block min-h-11 pt-2 underline">公開ページを見る</Link>}
      </section>

      {!isPerson && <section aria-labelledby="trial-tracks-heading" className="space-y-2">
        <h2 id="trial-tracks-heading" className="font-serif text-lg">お試し曲</h2>
        <ul className="flex flex-wrap gap-2">
          {trialTracks.map((track) => {
            const added = selectedTrackIds.includes(track.trackId);
            return (
              <li key={track.trackId}>
                <button type="button" disabled={remaining <= 0 || added} onClick={() => addMusicTrack(track)}
                  aria-label={`${track.title}を${added ? "追加済み" : "追加"}`}
                  className="min-h-11 rounded-full border border-line bg-card px-3 text-sm disabled:opacity-60">
                  <span aria-hidden="true">{added ? "✓" : "＋"}</span> {track.title}
                </button>
              </li>
            );
          })}
        </ul>
      </section>}

      <TrackList items={items} isPerson={isPerson} editKey={editKey}
        onChange={(next) => setDraft((current) => ({ ...current, items: next }))} />

      {isPerson ? <PersonForm pageId={page.id} editKey={editKey} remainingSlots={remaining}
        onAdd={(item) => setDraft((current) => current.items.length >= LIMITS.items
          ? current
          : { ...current, items: [...current.items, item] })} />
        : <MusicSearch selectedTrackIds={selectedTrackIds} remainingSlots={remaining} onSelect={addMusicTrack} />}

      <section className="space-y-3 border-t border-line pt-5">
        <button type="button" onClick={copyLink} className="min-h-11 w-full rounded-full border border-line bg-card px-4 font-bold">
          編集用のリンクをコピー
        </button>
        <p className="text-sm text-muted">このリンクを知っている人はページを編集できます。</p>
        {copy === "copied" && <p role="status" className="text-sm text-muted">コピーしました。</p>}
        {copy === "manual" && <label className="flex flex-col gap-2 text-sm">
          この欄からリンクをコピーしてください。
          <input className="w-full rounded border border-line bg-card p-2" readOnly
            value={new URL(path, window.location.origin).href} onFocus={(event) => event.target.select()} />
        </label>}
      </section>
    </>
  );
}
