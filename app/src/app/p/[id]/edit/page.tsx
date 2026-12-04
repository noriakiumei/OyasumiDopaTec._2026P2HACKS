import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getPlaceholderPage } from "@/lib/placeholder";
import { DemoMusicPicker } from "./demo-music-picker";
import { PageEditor } from "./page-editor";

export const metadata: Metadata = {
  title: "編集",
  robots: { index: false },
};

export default function EditPage({ params }: PageProps<"/p/[id]/edit">) {
  return (
    <main className="flex flex-1 flex-col gap-8 py-12">
      <Suspense fallback={<p className="text-muted">読みこみ中…</p>}>
        {params.then(({ id }) => (
          id === "demo" ? <DemoEditor /> : <PageEditor key={id} id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function DemoEditor() {
  const page = await getPlaceholderPage("demo");
  return (
    <>
      <div className="space-y-2">
        <p className="text-sm text-muted">編集中</p>
        <h1 className="font-serif text-2xl">{page.title}</h1>
      </div>
      <DemoMusicPicker />
      <Link href={`/p/${page.id}`} className="text-center underline">
        公開ページを見る
      </Link>
    </>
  );
}
