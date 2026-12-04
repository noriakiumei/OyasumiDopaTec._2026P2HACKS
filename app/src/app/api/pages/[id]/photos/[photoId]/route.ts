import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { getPage } from "@/db/pages";
import { personPhotoKey, personPhotoUrl } from "@/lib/person-photo";

const editKeyHeader = "x-edit-key";
const validPhotoId = /^[a-f0-9]{32}$/;

export async function GET(request: Request, ctx: RouteContext<"/api/pages/[id]/photos/[photoId]">) {
  const { id, photoId } = await ctx.params;
  if (!validPhotoId.test(photoId)) return new Response(null, { status: 404 });

  const result = await getPage(await getDb(), id, request.headers.get(editKeyHeader));
  if (!result || result.page.topicId !== "life-changing-person") return new Response(null, { status: 404 });
  const imageUrl = personPhotoUrl(id, photoId);
  if (!result.canEdit && !result.page.items.some((item) => item.imageUrl === imageUrl)) {
    return new Response(null, { status: 404 });
  }

  const { env } = await getCloudflareContext({ async: true });
  const object = await env.MEDIA.get(personPhotoKey(id, photoId));
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
