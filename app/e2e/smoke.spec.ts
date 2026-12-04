import { expect, test } from "@playwright/test";

test("スマホで曲を並べて保存し、別のブラウザから編集を再開する", async ({ page, browser, context }) => {
  test.slow();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /変えた一曲は/ })).toBeVisible();

  await page.getByRole("link", { name: "つくる" }).click();
  await page.getByRole("textbox").fill("はやて");
  await expect(page.getByText("はやての人生を変えた一曲")).toBeVisible();
  const [created] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/api/pages"),
    page.getByRole("button", { name: "はじめる" }).click(),
  ]);
  expect(created.status()).toBe(201);

  await expect(page).toHaveURL(/\/p\/[a-z0-9]{10}\/edit#key=/, { timeout: 15_000 });
  const editUrl = new URL(page.url());
  const editPath = `${editUrl.pathname}${editUrl.hash}`;
  const first = "Pretender";
  const second = "白日";
  const searchResult = { trackId: 1536027148, title: second, artist: "King Gnu", artworkUrl: null, previewUrl: null };
  await page.route("**/api/search/music?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    return route.fulfill({ json: { tracks: query === second ? [searchResult] : [] } });
  });
  await expect(page.getByRole("textbox", { name: "ページの見出し" })).toHaveValue("はやての人生を変えた一曲", { timeout: 15_000 });
  const input = page.getByRole("searchbox", { name: "曲名・アーティスト名" });
  const trial = page.getByRole("region", { name: "お試し曲" });
  for (const title of [first, second, "Lemon"]) {
    await trial.getByRole("button", { name: `${title}を追加`, exact: true }).click();
    await expect(trial.getByRole("button", { name: `${title}を追加済み` })).toBeDisabled();
  }
  const tracks = page.getByRole("region", { name: "選んだ曲" });
  const rows = tracks.getByRole("listitem");
  await expect(rows).toHaveCount(3);

  // A swipe from the song title scrolls without moving the card.
  await rows.first().evaluate((row) => row.scrollIntoView({ block: "start" }));
  const cdp = await context.newCDPSession(page);
  const titleBox = await tracks.getByText(second, { exact: true }).boundingBox();
  if (!titleBox) throw new Error("The song title was not laid out");
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const titlePoint = { x: titleBox.x + 8, y: titleBox.y + 8 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [titlePoint] });
  for (const delta of [25, 60, 110]) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: titlePoint.x, y: titlePoint.y - delta }] });
    await expect(tracks.locator('[data-dragging="true"]')).toHaveCount(0);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBefore + 30);
  await expect(rows.first()).toContainText(first);

  // The handle still responds as soon as the pointer moves.
  await rows.first().evaluate((row) => row.scrollIntoView({ block: "start" }));
  const from = await tracks.getByRole("button", { name: `${second}の並べ替え用の持ち手` }).boundingBox();
  const to = await tracks.getByRole("button", { name: `${first}の並べ替え用の持ち手` }).boundingBox();
  const sourceCard = rows.nth(1);
  const startPosition = await sourceCard.boundingBox();
  if (!from || !to || !startPosition) throw new Error("The cards were not laid out");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x + 8, y: from.y + 8 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + 8, y: to.y + 8 }] });
  await expect(sourceCard).toHaveAttribute("data-dragging", "true");
  await expect(sourceCard).toHaveClass(/shadow-2xl/);
  await expect.poll(async () => (await sourceCard.boundingBox())?.y).toBeLessThan(startPosition.y - 30);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(rows.first()).toContainText(second);
  await expect(rows.first()).toContainText("いちばんの一曲");
  await expect(rows.first()).not.toHaveAttribute("data-dragging", "true");

  await page.getByRole("textbox", { name: `${second}への一言` }).fill("帰り道で聴いた曲");
  await page.getByRole("textbox", { name: "ページの見出し" }).fill("思い出の三曲");
  await expect(page.getByText("保存済み", { exact: true })).toBeVisible();
  await page.reload();
  await expect(rows.first()).toContainText(second);
  await expect(page.getByRole("textbox", { name: `${second}への一言` })).toHaveValue("帰り道で聴いた曲");
  await expect(page.getByRole("textbox", { name: "ページの見出し" })).toHaveValue("思い出の三曲");
  await input.fill(second);
  await expect(page.getByRole("button", { name: `${second}を選択済み` })).toBeDisabled();
  await page.goto(editUrl.pathname);
  await expect(rows.first()).toContainText(second);

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "編集用のリンクをコピー" }).click();
  await expect(page.getByText("コピーしました。", { exact: true })).toBeVisible();
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(`${copied.pathname}${copied.hash}` === editPath).toBe(true);

  const other = await browser.newContext();
  try {
    const reopened = await other.newPage();
    await reopened.goto(copied.href);
    await expect(reopened.getByRole("textbox", { name: "ページの見出し" })).toHaveValue("思い出の三曲");
    await reopened.getByRole("textbox", { name: `${second}への一言` }).fill("別のブラウザから編集");
    await expect(reopened.getByText("保存済み", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("textbox", { name: `${second}への一言` })).toHaveValue("別のブラウザから編集");
  } finally {
    await other.close();
  }
});

test("持ち手を画面端に寄せるとスクロールし、画面外まで曲を移動できる", async ({ page, context }) => {
  await page.setViewportSize({ width: 393, height: 560 });
  const created = await page.request.post("/api/pages", { data: { displayName: "スクロール確認" } });
  expect(created.status()).toBe(201);
  const { page: { id }, editKey } = await created.json();
  const titles = ["曲その1", "曲その2", "曲その3", "曲その4", "曲その5"];
  const seeded = await page.request.patch(`/api/pages/${id}`, {
    headers: { "X-Edit-Key": editKey },
    data: { items: titles.map((title) => ({ kind: "song", title })) },
  });
  expect(seeded.status()).toBe(200);
  await page.goto(`/p/${id}/edit#key=${editKey}`);
  const tracks = page.getByRole("region", { name: "選んだ曲" });
  const rows = tracks.getByRole("listitem");
  const lastTrack = titles.at(-1)!;
  const handle = tracks.getByRole("button", { name: `${lastTrack}の並べ替え用の持ち手` });
  const cdp = await context.newCDPSession(page);

  await expect(rows).toHaveCount(5);
  await handle.evaluate((button) => button.scrollIntoView({ block: "center" }));
  await expect.poll(async () => (await rows.first().boundingBox())?.y).toBeLessThan(0);
  const beforeUp = await page.evaluate(() => window.scrollY);
  const bottomHandle = await handle.boundingBox();
  if (!bottomHandle) throw new Error("The last handle was not laid out");
  const x = bottomHandle.x + bottomHandle.width / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: bottomHandle.y + 20 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: 20 }] });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(beforeUp - 70);
  await expect(rows.first()).toHaveClass(/ring-accent/);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(rows.first()).toContainText(lastTrack);

  await handle.evaluate((button) => button.scrollIntoView({ block: "start" }));
  await expect.poll(async () => (await rows.last().boundingBox())?.y).toBeGreaterThan(560);
  const beforeDown = await page.evaluate(() => window.scrollY);
  const topHandle = await handle.boundingBox();
  if (!topHandle) throw new Error("The first handle was not laid out");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: topHandle.y + 20 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: 540 }] });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeDown + 70);
  await expect(rows.last()).toHaveClass(/ring-accent/);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(rows.last()).toContainText(lastTrack);

  await handle.press("ArrowUp");
  await expect(rows.nth(3)).toContainText(lastTrack);
  await tracks.getByRole("button", { name: `${lastTrack}を外す` }).click();
  await expect(rows).toHaveCount(4);
  await expect(page.getByText("保存済み", { exact: true })).toBeVisible();
});

test("トップからひな・みなとのデモを開き、曲にいいねできる", async ({ page }) => {
  for (const [title, firstTrack] of [
    ["ひなの人生を変えた一曲", "恋人ごっこ"],
    ["みなとの人生を変えた一曲", "Pretender"],
  ]) {
    await page.goto("/");
    const demos = page.getByRole("region", { name: "デモのページ" });
    await expect(demos.getByText(firstTrack)).toHaveCount(0);
    await demos.getByRole("link", { name: title, exact: true }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const card = page.getByRole("listitem").first();
    await expect(card).toContainText(firstTrack);
    await expect(card.locator("img")).toHaveAttribute("src", /^https:\/\/is1-ssl\.mzstatic\.com\//);
    const like = card.getByRole("button", { name: "いいね", exact: true });
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
  }
});

test("別のブラウザからのいいねと取り消しが編集画面に反映される", async ({ page, browser }) => {
  test.slow();
  const created = await page.request.post("/api/pages", { data: { displayName: "いいね確認" } });
  expect(created.status()).toBe(201);
  const { page: { id }, editKey } = await created.json();
  const path = `/p/${id}`;
  const api = `/api/pages/${id}`;
  const update = await page.request.patch(api, {
    headers: { "X-Edit-Key": editKey },
    data: { visibility: "unlisted", items: [{ kind: "song", title: "Pretender" }] },
  });
  expect(update.status()).toBe(200);
  await page.goto(`${path}/edit#key=${editKey}`);
  await expect(page.getByText("いいね 0件", { exact: true })).toBeVisible();

  const viewer = await browser.newContext();
  try {
    const visit = await viewer.newPage();
    await visit.goto(path);
    expect((await visit.request.get(`${api}/reactions`)).status()).toBe(404);
    const like = visit.getByRole("button", { name: "いいね", exact: true });
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await visit.reload();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByText("いいね 1件", { exact: true })).toBeVisible();

    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await visit.reload();
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await page.reload();
    await expect(page.getByText("いいね 0件", { exact: true })).toBeVisible();

    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByText("いいね 1件", { exact: true })).toBeVisible();
  } finally {
    await viewer.close();
  }
});

test("公開ページに OGP 画像の meta があり、画像が返る", async ({ page, request }) => {
  await page.goto("/p/demo");
  const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
  // OGP 画像の URL は、いま開いているサーバーと同じホストを指す（localhost:3000 などに固定されない）
  expect(new URL(ogImage!).origin).toBe(new URL(page.url()).origin);
  const res = await request.get(ogImage!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("image/png");
});
