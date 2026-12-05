export const MAX_PERSON_PHOTO_BYTES = 1_500_000;

const photoPath = /^\/api\/pages\/([a-z2-9]{10})\/photos\/([a-f0-9]{32})$/;

export function personPhotoUrl(pageId: string, photoId: string) {
  return `/api/pages/${pageId}/photos/${photoId}`;
}

export function personPhotoKey(pageId: string, photoId: string) {
  return `pages/${pageId}/photos/${photoId}`;
}

export function personPhotoKeyFromUrl(imageUrl: string | null | undefined, pageId: string) {
  if (!imageUrl) return null;
  const match = photoPath.exec(imageUrl);
  return match?.[1] === pageId ? personPhotoKey(pageId, match[2]) : null;
}

export function personPhotoIdFromUrl(imageUrl: string | null | undefined, pageId: string) {
  if (!imageUrl) return null;
  const match = photoPath.exec(imageUrl);
  return match?.[1] === pageId ? match[2] : null;
}
