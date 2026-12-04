import { z } from "zod";

// API が受け取る形。画面からの入力はここで確かめてから保存する。

export const LIMITS = {
  displayName: 20,
  title: 60,
  comment: 80,
  itemTitle: 200,
  items: 5,
} as const;

const url = z.url({ protocol: /^https$/ }).max(2000);
const appImagePath = z.string().regex(/^\/(?:person-icons\/[a-z0-9-]+\.svg|api\/pages\/[a-z2-9]{10}\/photos\/[a-f0-9]{32})$/);
const imageUrl = z.union([url, appImagePath]);

export const itemInput = z.object({
  kind: z.enum(["song", "book", "person", "place", "words"]),
  title: z.string().trim().min(1).max(LIMITS.itemTitle),
  subtitle: z.string().trim().max(LIMITS.itemTitle).default(""),
  imageUrl: imageUrl.nullable().default(null),
  previewUrl: url.nullable().default(null),
  source: z.string().max(40).nullable().default(null),
  externalId: z.string().max(200).nullable().default(null),
  comment: z.string().trim().max(LIMITS.comment).default(""),
  personDisplay: z.enum(["name", "initials", "hidden"]).nullable().default(null),
});

export const createPageInput = z.object({
  displayName: z.string().trim().max(LIMITS.displayName).default(""),
  topicId: z.string().default("life-changing-song"),
  referrerPageId: z.string().max(20).nullable().default(null),
});

export const updatePageInput = z
  .object({
    title: z.string().trim().min(1).max(LIMITS.title),
    displayName: z.string().trim().max(LIMITS.displayName),
    theme: z.enum(["magazine", "record"]),
    visibility: z.enum(["public", "unlisted", "private"]),
    palette: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(8).nullable(),
    /** 渡したときは、並べるものをこの順番で全部置きかえる。 */
    items: z.array(itemInput).max(LIMITS.items),
  })
  .partial();

export type ItemInput = z.infer<typeof itemInput>;
export type CreatePageInput = z.infer<typeof createPageInput>;
export type UpdatePageInput = z.infer<typeof updatePageInput>;
