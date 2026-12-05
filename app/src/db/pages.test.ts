import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { createPage, getPage, UnknownTopicError, updatePage } from "./pages";
import { createTestDb } from "./test-db";

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createTestDb());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const song = (title: string) => ({
  kind: "song" as const,
  title,
  subtitle: "アーティスト",
  imageUrl: "https://example.com/a.jpg",
  previewUrl: null,
  source: "itunes",
  externalId: title,
  comment: "",
  personDisplay: null,
});

describe("ページの保存", () => {
  it("新しいデータベースからも、2つの閲覧専用デモを重複なく読める", async () => {
    const [first, second] = await Promise.all([getPage(db, "demo"), getPage(db, "demo-night")]);
    expect(first?.page).toMatchObject({ title: "ひなの人生を変えた一曲", visibility: "public" });
    expect(second?.page).toMatchObject({ title: "みなとの人生を変えた一曲", visibility: "public" });
    expect(first?.page.items.map((item) => item.title)).toEqual(["恋人ごっこ", "ブルーアンバー", "しわあわせ"]);
    expect(second?.page.items.map((item) => item.title)).toEqual(["Pretender", "白日", "Lemon"]);
    expect(await getPage(db, "demo", "任意の鍵")).toMatchObject({ canEdit: false });
    expect(await updatePage(db, "demo", "任意の鍵", { title: "変更" })).toEqual({ ok: false, reason: "forbidden" });
    expect((await getPage(db, "demo"))?.page).toEqual(first?.page);
  });

  it("作る→読む→直す が通る", async () => {
    const { page, editKey } = await createPage(db, {
      displayName: "はやて",
      topicId: "life-changing-song",
      referrerPageId: null,
    });
    expect(page.id).toMatch(/^[a-z2-9]{10}$/);
    expect(page.title).toBe("はやての人生を変えた一曲");
    expect(page.visibility).toBe("private");

    const read = await getPage(db, page.id, editKey);
    expect(read?.canEdit).toBe(true);

    const updated = await updatePage(db, page.id, editKey, {
      theme: "record",
      items: [song("一曲目"), song("二曲目")],
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.page.theme).toBe("record");
    expect(updated.page.items.map((i) => i.title)).toEqual(["一曲目", "二曲目"]);

    // 並べかえ（全部置きかえ）
    const reordered = await updatePage(db, page.id, editKey, { items: [song("二曲目"), song("一曲目")] });
    expect(reordered.ok && reordered.page.items.map((i) => i.title)).toEqual(["二曲目", "一曲目"]);
  });

  it("秘密が違うと直せない", async () => {
    const { page } = await createPage(db, { displayName: "", topicId: "life-changing-song", referrerPageId: null });
    expect(await updatePage(db, page.id, "wrong", { title: "のっとり" })).toEqual({ ok: false, reason: "forbidden" });
    expect(await updatePage(db, page.id, null, { title: "のっとり" })).toEqual({ ok: false, reason: "forbidden" });
    expect(await updatePage(db, "nothing", "wrong", { title: "x" })).toEqual({ ok: false, reason: "not_found" });
  });

  it("private のページは秘密がないと読めず、公開すると読める", async () => {
    const { page, editKey } = await createPage(db, { displayName: "a", topicId: "life-changing-song", referrerPageId: null });
    expect(await getPage(db, page.id)).toBeNull();
    expect(await getPage(db, page.id, "wrong")).toBeNull();

    await updatePage(db, page.id, editKey, { visibility: "unlisted" });
    const read = await getPage(db, page.id);
    expect(read?.page.visibility).toBe("unlisted");
    expect(read?.canEdit).toBe(false);
  });

  it("ないお題では作れない", async () => {
    await expect(
      createPage(db, { displayName: "a", topicId: "no-such-topic", referrerPageId: null }),
    ).rejects.toBeInstanceOf(UnknownTopicError);
  });
});
