import { demoPages } from "@/lib/demo-pages";
import type { Db } from "./client";
import { items, pages } from "./schema";

/** デモを初めて開いたときに、ローカルでもプレビューでも同じ見本を用意する。 */
export async function seedDemoPages(db: Db) {
  const publishedAt = new Date();
  await db.batch([
    db.insert(pages).values(demoPages.map(({ id, title, displayName, theme }) => ({
      id, title, displayName, theme, publishedAt,
      topicId: "life-changing-song",
      visibility: "public" as const,
      // 有効な鍵のハッシュを持たないので、デモは閲覧専用。
      editKeyHash: "",
    }))).onConflictDoNothing(),
    db.insert(items).values(demoPages.flatMap(({ id, tracks }) => tracks.map((track, position) => ({
      id: `${id}-${position}`,
      pageId: id,
      position,
      kind: "song" as const,
      title: track.title,
      subtitle: track.artist,
      imageUrl: track.artworkUrl,
      previewUrl: track.previewUrl,
      source: "itunes",
      externalId: String(track.trackId),
      comment: track.comment,
    })))).onConflictDoNothing(),
  ]);
}
