import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LikePreviewForm } from "./preview-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "いいねの確認", robots: { index: false, follow: false } };

export default async function TryLikesPage() {
  const { env } = await getCloudflareContext({ async: true });
  if (!("LIFEBEST_LIKES_PREVIEW" in env) || env.LIFEBEST_LIKES_PREVIEW !== "1") notFound();

  // PR プレビュー専用の DB を初回だけ準備する。本番では 0002_reactions.sql を適用する。
  await env.DB.prepare(`
    create table if not exists reactions (
      item_id text not null references items(id) on delete cascade,
      visitor_id text not null,
      kind text not null default 'like',
      created_at integer not null default (unixepoch()),
      primary key (item_id, visitor_id, kind)
    )
  `).run();

  return (
    <main className="flex flex-1 flex-col justify-center gap-6 py-12">
      <h1 className="font-serif text-3xl">みなとのページで「いいね」を試す</h1>
      <LikePreviewForm />
    </main>
  );
}
