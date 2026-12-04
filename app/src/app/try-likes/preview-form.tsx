"use client";

import { useState } from "react";
import { editPath } from "@/lib/edit-link";

const tracks = [
  { kind: "song", title: "Pretender", subtitle: "Official髭男dism", source: "itunes", externalId: "1459216694", comment: "友だちとカラオケで最後に歌った曲。" },
  { kind: "song", title: "白日", subtitle: "King Gnu", source: "itunes", externalId: "1536027148", comment: "夜の散歩に出かけるなら、最初はこの曲。" },
  { kind: "song", title: "Lemon", subtitle: "米津玄師", source: "itunes", externalId: "1537460612", comment: "放課後、遠回りして帰るときによく聴いた。" },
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
        body: JSON.stringify({ displayName: "みなと" }),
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
      <div className="space-y-4">
        <section className="space-y-2">
          <a href={links.view} target="_blank" rel="noopener" className="block rounded-full bg-ink px-6 py-4 text-center font-bold text-paper">友だちとして公開ページを見る</a>
          <p className="text-sm text-muted">みなとから届いたリンクを開く場面です。曲に「いいね」を押せます。</p>
        </section>
        <section className="space-y-2">
          <a href={links.edit} target="_blank" rel="noopener" className="block rounded-full border border-line px-6 py-4 text-center">みなととして編集画面を開く</a>
          <p className="text-sm text-muted">ページを作ったみなとの画面です。曲を編集したり、届いた「いいね」の件数を見たりできます。</p>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p>みなとが「人生を変えた一曲」のページを作り、友だちに送った場面を試せます。</p>
      <button type="button" onClick={createSample} disabled={creating}
        className="w-full rounded-full bg-ink px-6 py-4 font-bold text-paper disabled:opacity-60">
        {creating ? "作成中…" : "みなとのデモで試す"}
      </button>
      {failed && <p role="alert" className="text-sm text-accent">作れませんでした。もう一度お試しください。</p>}
    </div>
  );
}
