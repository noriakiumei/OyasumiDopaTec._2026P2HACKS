import { getDb } from "@/db/client";
import { getPage, updatePage } from "@/db/pages";
import { updatePageInput } from "@/lib/page-input";
import { personPhotoKeyFromUrl } from "@/lib/person-photo";
import { getCloudflareContext } from "@opennextjs/cloudflare";

// 編集用の秘密は X-Edit-Key ヘッダーで受け取る（URL に入れるとログに残るため）。
const EDIT_KEY_HEADER = "x-edit-key";

export async function GET(request: Request, ctx: RouteContext<"/api/pages/[id]">) {
  const { id } = await ctx.params;
  const result = await getPage(await getDb(), id, request.headers.get(EDIT_KEY_HEADER));
  if (!result) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/pages/[id]">) {
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);
  const patch = updatePageInput.safeParse(body ?? {});
  if (!patch.success) {
    return Response.json({ error: "invalid_input", issues: patch.error.issues }, { status: 400 });
  }
  const db = await getDb();
  const editKey = request.headers.get(EDIT_KEY_HEADER);
  const before = patch.data.items ? await getPage(db, id, editKey) : null;
  const result = await updatePage(db, id, editKey, patch.data);
  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : 403;
    return Response.json({ error: result.reason }, { status });
  }
  if (before && patch.data.items) {
    const retained = new Set(result.page.items.map((item) => item.imageUrl));
    const removedKeys = new Set(before.page.items
      .map((item) => item.imageUrl)
      .filter((url): url is string => Boolean(url) && !retained.has(url))
      .map((url) => personPhotoKeyFromUrl(url, id))
      .filter((key): key is string => key !== null));
    if (removedKeys.size > 0) {
      const { env } = await getCloudflareContext({ async: true });
      await Promise.allSettled(Array.from(removedKeys, (key) => env.MEDIA.delete(key)));
    }
  }
  return Response.json({ page: result.page });
}
