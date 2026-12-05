import { relations, sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

// 時刻は UNIX 秒（D1 の integer）で持つ。
const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
};

/** お題。段階1は「人生を変えた一曲」だけをマイグレーションで入れておく。 */
export const topics = sqliteTable("topics", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  prompt: text("prompt").notNull(),
  itemKind: text("item_kind", { enum: ["song", "book", "person", "place", "words"] }).notNull(),
  hashtag: text("hashtag").notNull(),
  isOfficial: integer("is_official", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

export const pages = sqliteTable(
  "pages",
  {
    id: text("id").primaryKey(),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    title: text("title").notNull(),
    displayName: text("display_name").notNull(),
    theme: text("theme", { enum: ["magazine", "record"] }).notNull().default("magazine"),
    palette: text("palette", { mode: "json" }).$type<string[] | null>(),
    visibility: text("visibility", { enum: ["public", "unlisted", "private"] })
      .notNull()
      .default("private"),
    /** 編集用の秘密の SHA-256（16進）。秘密そのものは保存しない。 */
    editKeyHash: text("edit_key_hash").notNull(),
    /** アカウント（#63）とつなぐまでは空。 */
    userId: text("user_id"),
    /** どのページの「あなたは？」から作り始めたか（#52）。 */
    referrerPageId: text("referrer_page_id"),
    publishedAt: integer("published_at", { mode: "timestamp" }),
    ...timestamps,
  },
  (t) => [index("pages_topic_idx").on(t.topicId)],
);

export const items = sqliteTable(
  "items",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind", { enum: ["song", "book", "person", "place", "words"] }).notNull(),
    title: text("title").notNull(),
    subtitle: text("subtitle").notNull().default(""),
    imageUrl: text("image_url"),
    previewUrl: text("preview_url"),
    /** どのサービスの何か（itunes と trackId など）。同じものを選んだ人をつなぐ（#70）ときに使う。 */
    source: text("source"),
    externalId: text("external_id"),
    comment: text("comment").notNull().default(""),
    /** 人物のときの名前の出し方（#55）。 */
    personDisplay: text("person_display", { enum: ["name", "initials", "hidden"] }),
    ...timestamps,
  },
  (t) => [
    index("items_page_idx").on(t.pageId, t.position),
    index("items_external_idx").on(t.source, t.externalId),
  ],
);

export const reactions = sqliteTable("reactions", {
  itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  visitorId: text("visitor_id").notNull(),
  kind: text("kind", { enum: ["like"] }).notNull().default("like"),
  createdAt: timestamps.createdAt,
}, (table) => [primaryKey({ columns: [table.itemId, table.visitorId, table.kind] })]);

export const pagesRelations = relations(pages, ({ many, one }) => ({
  items: many(items),
  topic: one(topics, { fields: [pages.topicId], references: [topics.id] }),
}));

export const itemsRelations = relations(items, ({ one }) => ({
  page: one(pages, { fields: [items.pageId], references: [pages.id] }),
}));
