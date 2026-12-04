"use client";

import { useState } from "react";
import { editPath } from "@/lib/edit-link";

const tracks = [
  { kind: "song", title: "Pretender", subtitle: "Official髭男dism", comment: "帰り道に何度も聴いた曲。" },
  { kind: "song", title: "白日", subtitle: "King Gnu", comment: "夜の散歩を思い出す。" },
];

export function LikePreviewForm() {
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);
  const [links, setLinks] = useState<{ view: string; edit: string }>();

  async function createSample() {
    setCreating(true);
    setFailed(false);
    try {
      const created = await fetch("/api/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "いいねの見本" }),
      });
      if (!created.ok) throw new Error("Could not create a preview page");
      const { page, editKey }: { page: { id: string }; editKey: string } = await created.json();
      const id = encodeURIComponent(page.id);
      const saved = await fetch(`/api/pages/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Edit-Key": editKey },
        body: JSON.stringify({ visibility: "unlisted", items: tracks }),
      });
      if (!saved.ok) throw new Error("Could not save the preview songs");
      setLinks({ view: `/p/${id}`, edit: editPath(page.id, editKey) });
    } catch {
      setFailed(true);
    } finally {
      setCreating(false);
    }
  }

  if (links) {
    return (
      <div className="space-y-3">
        <a href={links.view} target="_blank" rel="noopener" className="block rounded-full bg-ink px-6 py-4 text-center font-bold text-paper">見る人の画面を開く</a>
        <a href={links.edit} target="_blank" rel="noopener" className="block rounded-full border border-line px-6 py-4 text-center">作った人の編集画面を開く</a>
        <p className="text-sm text-muted">見る人の画面で「いいね」を押し、編集画面で件数を確認します。</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p>確認用の曲が入ったページを作ります。</p>
      <button type="button" onClick={createSample} disabled={creating}
        className="w-full rounded-full bg-ink px-6 py-4 font-bold text-paper disabled:opacity-60">
        {creating ? "作成中…" : "確認用ページを作る"}
      </button>
      {failed && <p role="alert" className="text-sm text-accent">作れませんでした。もう一度お試しください。</p>}
    </div>
  );
}
