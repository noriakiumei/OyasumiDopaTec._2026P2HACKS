import { afterEach, describe, expect, test, vi } from "vitest";
import { GET } from "@/app/api/search/music/route";

const song = {
  kind: "song",
  trackId: 42,
  trackName: "試しの曲",
  artistName: "試しのアーティスト",
  artworkUrl100: "https://example.com/cover.jpg",
  previewUrl: "https://example.com/preview.m4a",
  collectionName: "検索の返答に含めない項目",
};

function request(query: string, host: string) {
  const url = new URL("/api/search/music", `https://${host}.example.com`);
  url.searchParams.set("q", query);
  return GET(new Request(url));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("GET /api/search/music", () => {
  test("日本のストアを検索し、同じ検索語の結果を1日再利用する", async () => {
    vi.useFakeTimers();
    const fetchSong = vi.fn<typeof fetch>(async () => Response.json({
      results: [song, song, { ...song, kind: "music-video" }],
    }));
    vi.stubGlobal("fetch", fetchSong);

    const first = await request("  試し　の曲  ", "cache");
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ tracks: [{
      trackId: 42,
      title: song.trackName,
      artist: song.artistName,
      artworkUrl: song.artworkUrl100,
      previewUrl: song.previewUrl,
    }] });
    const [input, options] = fetchSong.mock.calls[0];
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe("https://itunes.apple.com/search");
    expect(url.searchParams.get("country")).toBe("JP");
    expect(url.searchParams.get("entity")).toBe("song");
    expect(url.searchParams.get("term")).toBe("試し の曲");
    expect(options?.cache).toBeUndefined();

    const oneDay = 24 * 60 * 60 * 1000;
    vi.setSystemTime(Date.now() + oneDay - 1);
    expect((await request("試し の曲", "cache")).status).toBe(200);
    expect(fetchSong).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 1);
    expect((await request("試し の曲", "cache")).status).toBe(200);
    expect(fetchSong).toHaveBeenCalledTimes(2);
  });

  test("空の検索語で外部に問い合わせず、検索の失敗はキャッシュしない", async () => {
    const fetchSong = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ results: [] }));
    vi.stubGlobal("fetch", fetchSong);

    expect((await request("  ", "retry")).status).toBe(400);
    expect(fetchSong).not.toHaveBeenCalled();
    expect((await request("試しの曲", "retry")).status).toBe(502);
    const retried = await request("試しの曲", "retry");
    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ tracks: [] });
    expect(fetchSong).toHaveBeenCalledTimes(2);
  });

  test("iTunes が回数制限を返したら、外部への問い合わせを一時停止する", async () => {
    vi.useFakeTimers();
    const fetchSong = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ results: [song] }));
    vi.stubGlobal("fetch", fetchSong);

    const limited = await request("白日", "rate-limit");
    expect(limited.status).toBe(503);
    expect(await limited.json()).toEqual({ error: "music_search_busy" });
    expect((await request("Pretender", "rate-limit")).status).toBe(503);
    expect(fetchSong).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 30_000);
    expect((await request("白日", "rate-limit")).status).toBe(200);
    expect(fetchSong).toHaveBeenCalledTimes(2);
  });
});
