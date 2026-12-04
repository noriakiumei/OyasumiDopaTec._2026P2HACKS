import { and, asc, eq, inArray } from "drizzle-orm";
import { isDemoPage } from "@/lib/demo-pages";
import { hashEditKey, newEditKey, newItemId, newPageId, verifyEditKey } from "@/lib/edit-key";
import type { CreatePageInput, UpdatePageInput } from "@/lib/page-input";
import { defaultTitle } from "@/lib/title";
import type { Item, Page } from "@/lib/types";
import type { Db } from "./client";
import { seedDemoPages } from "./demo-pages";
import { items, pages, topics } from "./schema";

type PageRow = typeof pages.$inferSelect;
type ItemRow = typeof items.$inferSelect;

function itemIdentity(item: Pick<ItemRow, "kind" | "source" | "externalId" | "title" | "subtitle">) {
  return item.source && item.externalId
    ? JSON.stringify([item.kind, item.source, item.externalId])
    : JSON.stringify([item.kind, item.title, item.subtitle]);
}

function toPage(row: PageRow, itemRows: ItemRow[]): Page {
  return {
    id: row.id,
    topicId: row.topicId,
    title: row.title,
    displayName: row.displayName,
    theme: row.theme,
    visibility: row.visibility,
    updatedAt: row.updatedAt,
    items: itemRows.map(
      (i): Item => ({
        id: i.id,
        kind: i.kind,
        title: i.title,
        subtitle: i.subtitle,
        imageUrl: i.imageUrl,
        previewUrl: i.previewUrl,
        comment: i.comment,
        source: i.source,
        externalId: i.externalId,
        personDisplay: i.personDisplay,
      }),
    ),
  };
}

async function loadPage(db: Db, id: string) {
  const row = await db.query.pages.findFirst({
    where: eq(pages.id, id),
    with: { items: { orderBy: [asc(items.position)] } },
  });
  return row ?? null;
}

export class UnknownTopicError extends Error {}

/** ページを作り、編集用の秘密を返す。秘密はこのときだけ返り、あとから取り出せない。 */
export async function createPage(db: Db, input: CreatePageInput): Promise<{ page: Page; editKey: string }> {
  const topic = await db.query.topics.findFirst({ where: eq(topics.id, input.topicId) });
  if (!topic) throw new UnknownTopicError(input.topicId);

  const editKey = newEditKey();
  const [row] = await db
    .insert(pages)
    .values({
      id: newPageId(),
      topicId: topic.id,
      title: defaultTitle(input.displayName),
      displayName: input.displayName,
      editKeyHash: await hashEditKey(editKey),
      referrerPageId: input.referrerPageId,
    })
    .returning();
  return { page: toPage(row, []), editKey };
}

/**
 * ページを読む。private のページは、編集用の秘密が合うときだけ返す。
 * canEdit は、渡された秘密でこのページを直せるか。
 */
export async function getPage(
  db: Db,
  id: string,
  editKey?: string | null,
): Promise<{ page: Page; canEdit: boolean } | null> {
  let row = await loadPage(db, id);
  if (!row && isDemoPage(id)) {
    await seedDemoPages(db);
    row = await loadPage(db, id);
  }
  if (!row) return null;
  const canEdit = await verifyEditKey(editKey, row.editKeyHash);
  if (row.visibility === "private" && !canEdit) return null;
  return { page: toPage(row, row.items), canEdit };
}

export type UpdateResult = { ok: true; page: Page } | { ok: false; reason: "not_found" | "forbidden" };

/** ページを直す。items を渡したときは、並べるものを全部置きかえる。 */
export async function updatePage(
  db: Db,
  id: string,
  editKey: string | null | undefined,
  patch: UpdatePageInput,
): Promise<UpdateResult> {
  const current = await loadPage(db, id);
  if (!current) return { ok: false, reason: "not_found" };
  if (!(await verifyEditKey(editKey, current.editKeyHash))) return { ok: false, reason: "forbidden" };

  const now = new Date();
  const { items: newItems, ...fields } = patch;
  const publishing = fields.visibility && fields.visibility !== "private" && !current.publishedAt;

  const updatePageRow = db
    .update(pages)
    .set({ ...fields, updatedAt: now, ...(publishing ? { publishedAt: now } : {}) })
    .where(and(eq(pages.id, id), eq(pages.editKeyHash, current.editKeyHash)));

  if (newItems) {
    // 並べ替えや一言の編集で、カードに届いたいいねを失わないようにする。
    const idsByIdentity = new Map<string, string[]>();
    for (const item of current.items) {
      const key = itemIdentity(item);
      const ids = idsByIdentity.get(key) ?? [];
      ids.push(item.id);
      idsByIdentity.set(key, ids);
    }
    const updates = newItems.map((item, position) => {
      const itemId = idsByIdentity.get(itemIdentity(item))?.shift() ?? newItemId();
      return db.insert(items).values({ ...item, id: itemId, pageId: id, position }).onConflictDoUpdate({
        target: items.id,
        set: { ...item, position, updatedAt: now },
      });
    });
    const removedIds = Array.from(idsByIdentity.values()).flat();
    const statements = [updatePageRow, ...updates] as const;
    if (removedIds.length > 0) {
      await db.batch([...statements, db.delete(items).where(and(eq(items.pageId, id), inArray(items.id, removedIds)))]);
    } else {
      await db.batch(statements);
    }
  } else {
    await updatePageRow;
  }

  const row = await loadPage(db, id);
  return { ok: true, page: toPage(row!, row!.items) };
}
