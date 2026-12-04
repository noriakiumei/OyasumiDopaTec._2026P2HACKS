import { and, count, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "./client";
import { items, pages, reactions } from "./schema";

/** PR プレビュー専用の DB を準備する。本番では 0002_reactions.sql を適用する。 */
export async function preparePreviewReactions(db: D1Database) {
  await db.prepare(`
    create table if not exists reactions (
      item_id text not null references items(id) on delete cascade,
      visitor_id text not null,
      kind text not null default 'like',
      created_at integer not null default (unixepoch()),
      primary key (item_id, visitor_id, kind)
    )
  `).run();
}

function availableItem(pageId: string, itemId: string) {
  return and(eq(items.id, itemId), eq(items.pageId, pageId), ne(pages.visibility, "private"));
}

function findAvailableItem(db: Db, pageId: string, itemId: string) {
  return db.select({ id: items.id }).from(items)
    .innerJoin(pages, eq(pages.id, items.pageId)).where(availableItem(pageId, itemId));
}

export async function addLike(db: Db, pageId: string, itemId: string, visitorId: string) {
  const added = await db.all<{ itemId: string }>(sql`
    insert into ${reactions} (item_id, visitor_id, kind)
    select ${items.id}, ${visitorId}, 'like' from ${items}
    inner join ${pages} on ${pages.id} = ${items.pageId}
    where ${availableItem(pageId, itemId)}
    on conflict (item_id, visitor_id, kind) do nothing
    returning item_id as itemId
  `);
  if (added.length) return true;

  // 同じブラウザからの再送は成功扱い。非公開や別ページの曲は対象外。
  const [item] = await findAvailableItem(db, pageId, itemId);
  return Boolean(item);
}

export async function removeLike(db: Db, pageId: string, itemId: string, visitorId: string) {
  const [removed] = await db.delete(reactions).where(and(
    inArray(reactions.itemId, findAvailableItem(db, pageId, itemId)),
    eq(reactions.visitorId, visitorId),
    eq(reactions.kind, "like"),
  )).returning({ id: reactions.itemId });
  if (removed) return true;

  // すでに取り消されている場合も、対象の曲を閲覧できるなら成功扱い。
  const [item] = await findAvailableItem(db, pageId, itemId);
  return Boolean(item);
}

export async function getLikeCounts(db: Db, pageId: string) {
  const rows = await db.select({ itemId: reactions.itemId, likes: count() }).from(reactions)
    .innerJoin(items, eq(items.id, reactions.itemId))
    .where(and(eq(items.pageId, pageId), eq(reactions.kind, "like")))
    .groupBy(reactions.itemId);
  return Object.fromEntries(rows.map(({ itemId, likes }) => [itemId, likes]));
}
