import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getPlaceholderPage } from "@/lib/placeholder";
import { DemoMusicPicker } from "./demo-music-picker";

export const metadata: Metadata = {
  title: "編集",
  robots: { index: false },
};

// 編集画面の骨組み。中身は #49（並べ替え・一言・保存）で作る。
export default function EditPage({ params }: PageProps<"/p/[id]/edit">) {
  return (
    <main className="flex flex-1 flex-col gap-8 py-12">
      <Suspense fallback={<p className="text-muted">読みこみ中…</p>}>
        {params.then(({ id }) => (
          <Editor id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function Editor({ id }: { id: string }) {
  const page = await getPlaceholderPage(id);
  return (
    <>
      <div className="space-y-2">
        <p className="text-sm text-muted">編集中</p>
        <h1 className="font-serif text-2xl">{page.title}</h1>
      </div>
      <ul className="flex flex-col gap-3">
        {page.items.map((item) => (
          <li key={item.id} className="rounded-xl border border-line bg-card p-4">
            <p className="font-bold">{item.title}</p>
            <p className="text-sm text-muted">{item.subtitle}</p>
          </li>
        ))}
      </ul>
      <DemoMusicPicker />
      <Link href={`/p/${page.id}`} className="text-center underline">
        公開ページを見る
      </Link>
    </>
  );
}
