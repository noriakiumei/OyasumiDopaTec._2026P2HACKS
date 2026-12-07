import { notFound } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { getPage } from "@/db/pages";
import { getPlaceholderPage } from "@/lib/placeholder";
import type { Page } from "@/lib/types";

export const getReadablePage = cache(async (id: string): Promise<Page> => {
  const result = await getPage(await getDb(), id);
  if (!result) {
    if (id === "demo") return getPlaceholderPage(id);
    notFound();
  }
  return result.page;
});
