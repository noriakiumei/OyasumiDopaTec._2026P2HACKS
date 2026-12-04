import { and, count, eq, ne, sql } from "drizzle-orm";
import type { Db } from "./client";
import { items, pages, reactions } from "./schema";

export async function addLike(db: Db, pageId: string, itemId: string, visitorId: string) {
  const available = and(eq(items.id, itemId), eq(items.pageId, pageId), ne(pages.visibility, "private"));
  const added = await db.all<{ itemId: string }>(sql`
    insert into ${reactions} (item_id, visitor_id, kind)
    select ${items.id}, ${visitorId}, 'like' from ${items}
    inner join ${pages} on ${pages.id} = ${items.pageId}
    where ${available}
    on conflict (item_id, visitor_id, kind) do nothing
    returning item_id as itemId
  `);
  if (added.length) return true;

  // 同じブラウザからの再送は成功扱い。非公開や別ページの曲は対象外。
  const [item] = await db.select({ id: items.id }).from(items)
    .innerJoin(pages, eq(pages.id, items.pageId)).where(available).limit(1);
  return Boolean(item);
}

export async function getLikeCounts(db: Db, pageId: string) {
  const rows = await db.select({ itemId: reactions.itemId, likes: count() }).from(reactions)
    .innerJoin(items, eq(items.id, reactions.itemId))
    .where(and(eq(items.pageId, pageId), eq(reactions.kind, "like")))
    .groupBy(reactions.itemId);
  return Object.fromEntries(rows.map(({ itemId, likes }) => [itemId, likes]));
}
