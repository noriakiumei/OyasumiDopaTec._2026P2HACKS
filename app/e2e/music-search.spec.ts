import { expect, test } from "@playwright/test";

test("スマホの編集画面で曲を検索し、試聴して選べる", async ({ page }) => {
  const tracks = [
    { trackId: 1, title: "試しの一曲", artist: "試しの歌手", artworkUrl: null, previewUrl: "https://example.com/one.wav" },
    { trackId: 2, title: "もう一曲", artist: "試しの歌手", artworkUrl: null, previewUrl: "https://example.com/two.wav" },
  ];
  await page.route("**/api/search/music?*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("q")).toBe("試し");
    return route.fulfill({ json: { tracks } });
  });

  // 外部の音源に頼らず、再生から停止まで実際の audio 要素を通して確かめる。
  const samples = Buffer.alloc(8000 * 8 * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(16000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length, 40);
  await page.route("https://example.com/*.wav", (route) => route.fulfill({
    contentType: "audio/wav",
    body: Buffer.concat([header, samples]),
  }));

  await page.goto("/p/demo/edit");
  await page.getByRole("searchbox", { name: "曲名・アーティスト名" }).fill("試し");
  await page.getByRole("button", { name: "試しの一曲を試聴" }).click();
  const audio = page.locator("audio");
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "もう一曲を試聴" }).click();
  await expect(audio).toHaveAttribute("src", "https://example.com/two.wav");
  await expect(page.getByRole("button", { name: "試しの一曲を試聴" })).toBeVisible();
  await page.getByRole("button", { name: "もう一曲を停止" }).click();
  await expect(audio).not.toHaveAttribute("src");

  await page.getByRole("button", { name: "試しの一曲を試聴" }).click();
  await page.getByRole("button", { name: "試しの一曲を選ぶ" }).click();
  const selected = page.getByRole("region", { name: "選んだ曲" });
  await expect(selected.getByText("試しの一曲")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.getByRole("button", { name: "もう一曲を選ぶ" })).toHaveCount(0);
  await expect(audio).not.toHaveAttribute("src");
  await page.getByRole("button", { name: "試しの一曲を外す" }).click();
  await expect(selected).toHaveCount(0);
});

test("サーバーが回数制限を受けても、日本語の曲を検索できる", async ({ page }) => {
  await page.route("**/api/search/music?*", (route) => route.fulfill({
    status: 503,
    json: { error: "music_search_busy" },
  }));
  let directRequests = 0;
  await page.route("https://itunes.apple.com/search?*", (route) => {
    directRequests += 1;
    expect(new URL(route.request().url()).searchParams.get("term")).toBe("白日");
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { results: [{ kind: "song", trackId: 1, trackName: "白日", artistName: "King Gnu" }] },
    });
  });

  await page.goto("/p/demo/edit");
  const input = page.getByRole("searchbox");
  const result = page.getByRole("button", { name: "白日を選ぶ" });
  await input.fill("白日");
  await expect(result).toBeVisible();
  await input.clear();
  await expect(result).toHaveCount(0);
  await input.fill("白日");
  await expect(result).toBeVisible();
  expect(directRequests).toBe(1);
});

test("タイトルのすぐ下に選んだ曲だけが5曲まで並ぶ", async ({ page }) => {
  const tracks = Array.from({ length: 6 }, (_, index) => ({
    trackId: index + 1,
    title: `試しの曲 ${index + 1}`,
    artist: "試しの歌手",
    artworkUrl: null,
    previewUrl: null,
  }));
  await page.route("**/api/search/music?*", (route) => route.fulfill({ json: { tracks } }));

  await page.goto("/p/demo/edit");
  await expect(page.getByRole("listitem")).toHaveCount(0);
  const input = page.getByRole("searchbox");
  for (const track of tracks.slice(0, 5)) {
    await input.fill(track.title);
    await page.getByRole("button", { name: `${track.title}を選ぶ` }).click();
    await expect(input).toHaveValue("");
  }

  const selected = page.getByRole("region", { name: "選んだ曲" });
  await expect(page.locator("main > div + div > section").first()).toHaveAccessibleName("選んだ曲");
  await expect(selected.getByRole("listitem")).toHaveCount(5);
  await input.fill("試しの曲 6");
  const sixth = page.getByRole("button", { name: "試しの曲 6を選ぶ" });
  await expect(sixth).toBeDisabled();

  await selected.getByRole("button", { name: "試しの曲 1を外す" }).click();
  await sixth.click();
  await expect(selected.getByRole("listitem")).toHaveCount(5);
  await expect(selected.getByText("試しの曲 6", { exact: true })).toBeVisible();
});
