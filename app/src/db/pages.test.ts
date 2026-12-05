import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { createPage, getPage, UnknownTopicError, updatePage } from "./pages";
import { addLike, getLikeCounts } from "./reactions";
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
  it("いいねはブラウザごとに一度だけ数え、曲順と一言を変えても残る", async () => {
    const { page, editKey } = await createPage(db, { displayName: "テスト", topicId: "life-changing-song", referrerPageId: null });
    const saved = await updatePage(db, page.id, editKey, { items: [song("Pretender"), song("白日")] });
    if (!saved.ok) throw new Error("Test page setup failed");
    const [first] = saved.page.items;
    expect(await addLike(db, page.id, first.id, "a".repeat(32))).toBe(false);
    expect(await updatePage(db, page.id, editKey, { visibility: "unlisted" })).toMatchObject({ ok: true });
    expect(await addLike(db, "other-page", first.id, "a".repeat(32))).toBe(false);
    expect(await Promise.all([
      addLike(db, page.id, first.id, "a".repeat(32)),
      addLike(db, page.id, first.id, "a".repeat(32)),
      addLike(db, page.id, first.id, "b".repeat(32)),
    ])).toEqual([true, true, true]);
    expect(await getLikeCounts(db, page.id)).toEqual({ [first.id]: 2 });

    const reordered = await updatePage(db, page.id, editKey, {
      items: [song("白日"), { ...song("Pretender"), comment: "よく聴いた曲" }],
    });
    expect(reordered.ok && reordered.page.items[1].id).toBe(first.id);
    expect(await getLikeCounts(db, page.id)).toEqual({ [first.id]: 2 });

    await updatePage(db, page.id, editKey, { items: [song("白日")] });
    expect(await addLike(db, page.id, first.id, "a".repeat(32))).toBe(false);
    expect(await getLikeCounts(db, page.id)).toEqual({});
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
