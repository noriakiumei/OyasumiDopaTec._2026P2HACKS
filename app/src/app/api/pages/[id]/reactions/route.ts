import { z } from "zod";
import { getDb } from "@/db/client";
import { getPage } from "@/db/pages";
import { addLike, getLikeCounts, removeLike } from "@/db/reactions";

const likeInput = z.object({
  itemId: z.string().min(1).max(100),
  visitorId: z.string().regex(/^[a-f0-9]{32}$/),
});

async function updateLike(request: Request, ctx: RouteContext<"/api/pages/[id]/reactions">, liked: boolean) {
  const { id } = await ctx.params;
  const result = likeInput.safeParse(await request.json().catch(() => null));
  if (!result.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const { itemId, visitorId } = result.data;
  const update = liked ? addLike : removeLike;
  if (!await update(await getDb(), id, itemId, visitorId)) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  return Response.json({ liked });
}

export async function POST(request: Request, ctx: RouteContext<"/api/pages/[id]/reactions">) {
  return updateLike(request, ctx, true);
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/pages/[id]/reactions">) {
  return updateLike(request, ctx, false);
}

export async function GET(request: Request, ctx: RouteContext<"/api/pages/[id]/reactions">) {
  const { id } = await ctx.params;
  const db = await getDb();
  const result = await getPage(db, id, request.headers.get("x-edit-key"));
  const headers = { "cache-control": "no-store" };
  if (!result?.canEdit) return Response.json({ error: "not_found" }, { status: 404, headers });
  return Response.json({ counts: await getLikeCounts(db, id) }, { headers });
}
