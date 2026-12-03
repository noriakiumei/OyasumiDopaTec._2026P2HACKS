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
  const first = "夜明けのホーム";
  const second = "帰り道のラジオ";
  const searchResults = [first, second, "夏のしおり"].map((title, index) => ({
    trackId: index + 1, title, artist: "テスト用アーティスト", artworkUrl: null, previewUrl: null,
  }));
  await page.route("**/api/search/music?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    return route.fulfill({ json: { tracks: searchResults.filter((track) => track.title === query) } });
  });
  await expect(page.getByRole("textbox", { name: "ページの見出し" })).toHaveValue("はやての人生を変えた一曲", { timeout: 15_000 });
  const input = page.getByRole("searchbox", { name: "曲名・アーティスト名" });
  for (const track of searchResults) {
    await input.fill(track.title);
    await page.getByRole("button", { name: `${track.title}を選ぶ` }).click();
  }
  const tracks = page.getByRole("region", { name: "選んだ曲" });
  const rows = tracks.getByRole("listitem");
  await expect(rows).toHaveCount(3);

  // CDP sends a real touch gesture to the mobile Chromium viewport.
  await rows.first().evaluate((row) => row.scrollIntoView({ block: "start" }));
  const from = await tracks.getByRole("button", { name: `${second}の並べ替え用の持ち手` }).boundingBox();
  const to = await tracks.getByRole("button", { name: `${first}の並べ替え用の持ち手` }).boundingBox();
  if (!from || !to) throw new Error("Reorder handles are missing");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x + 12, y: from.y + 12 }] });
  const heldCard = rows.nth(1);
  await expect(heldCard).toHaveAttribute("data-dragging", "true");
  await expect(heldCard).toHaveClass(/shadow-2xl/);
  const heldPosition = await heldCard.boundingBox();
  if (!heldPosition) throw new Error("The lifted card is missing");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: to.x + 12, y: to.y + 12 }] });
  await expect.poll(async () => (await heldCard.boundingBox())?.y).toBeLessThan(heldPosition.y - 30);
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
