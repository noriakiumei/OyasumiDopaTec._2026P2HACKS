import { MUSIC_QUERY_LIMIT } from "@/lib/music";
import { searchMusic } from "@/lib/music-search";

export async function GET(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim().replace(/\s+/g, " ");
  if (!query || query.length > MUSIC_QUERY_LIMIT) {
    return Response.json({ error: "invalid_query" }, { status: 400 });
  }

  try {
    return Response.json(await searchMusic(query, origin));
  } catch (error) {
    const status = error instanceof Error && typeof error.cause === "number" ? error.cause : undefined;
    const reason = status === undefined ? (error instanceof Error ? error.name : "unknown") : `http-${status}`;
    return Response.json({ error: "music_search_unavailable" }, {
      status: 502,
      headers: { "Server-Timing": `itunes;desc="${reason}"` },
    });
  }
}
