import { notFound } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { getPage } from "@/db/pages";
import { isDemoPage } from "@/lib/demo-pages";
import { getPlaceholderPage } from "@/lib/placeholder";

export const getPublicPage = cache(async (id: string) => {
  // ユーザーの公開ページは #50 で API につなぐ。
  if (!isDemoPage(id)) return getPlaceholderPage(id);
  const result = await getPage(await getDb(), id);
  if (!result) notFound();
  return result.page;
});
