import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { getPage } from "@/db/pages";
import { MAX_PERSON_PHOTO_BYTES, personPhotoKey, personPhotoUrl } from "@/lib/person-photo";

const editKeyHeader = "x-edit-key";
const acceptedTypes = new Set(["image/webp", "image/jpeg", "image/png"]);

export async function POST(request: Request, ctx: RouteContext<"/api/pages/[id]/photos">) {
  const { id } = await ctx.params;
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_PERSON_PHOTO_BYTES + 100_000) {
    return Response.json({ error: "file_too_large" }, { status: 413 });
  }

  const editable = await getPage(await getDb(), id, request.headers.get(editKeyHeader));
  if (!editable?.canEdit) return Response.json({ error: "forbidden" }, { status: 403 });
  if (editable.page.topicId !== "life-changing-person") {
    return Response.json({ error: "wrong_topic" }, { status: 400 });
  }

  const form = await request.formData().catch(() => null);
  const photo = form?.get("photo");
  if (!(photo instanceof File) || !acceptedTypes.has(photo.type)) {
    return Response.json({ error: "invalid_file" }, { status: 400 });
  }
  if (photo.size > MAX_PERSON_PHOTO_BYTES) {
    return Response.json({ error: "file_too_large" }, { status: 413 });
  }

  const photoId = crypto.randomUUID().replaceAll("-", "");
  const { env } = await getCloudflareContext({ async: true });
  await env.MEDIA.put(personPhotoKey(id, photoId), await photo.arrayBuffer(), {
    httpMetadata: {
      contentType: photo.type,
      cacheControl: "private, no-store",
    },
  });

  return Response.json({ imageUrl: personPhotoUrl(id, photoId) }, { status: 201 });
}
