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
  } catch {
    return Response.json({ error: "music_search_unavailable" }, { status: 502 });
  }
}
