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

test("公開ページに OGP 画像の meta があり、画像が返る", async ({ page, request }) => {
  await page.goto("/p/demo");
  const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
  // OGP 画像の URL は、いま開いているサーバーと同じホストを指す（localhost:3000 などに固定されない）
  expect(new URL(ogImage!).origin).toBe(new URL(page.url()).origin);
  const res = await request.get(ogImage!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("image/png");
});
