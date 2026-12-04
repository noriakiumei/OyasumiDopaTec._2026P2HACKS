import Link from "next/link";
import { demoPages } from "@/lib/demo-pages";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col justify-center gap-10 py-16">
      <div className="space-y-4">
        <p className="text-sm tracking-[0.3em] text-muted">LIFE BEST</p>
        <h1 className="font-serif text-4xl leading-tight">
          あなたの人生を
          <br />
          変えた一曲は？
        </h1>
        <p className="leading-relaxed text-muted">
          人生のベストを1枚のページに編集して、そのまま X や Instagram にシェアしよう。
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <Link
          href="/new"
          className="rounded-full bg-ink px-6 py-4 text-center font-bold text-paper"
        >
          つくる
        </Link>
      </div>
      <section aria-labelledby="demo-pages-heading" className="space-y-3">
        <h2 id="demo-pages-heading" className="font-serif text-xl">デモのページ</h2>
        <ul className="space-y-2">
          {demoPages.map((demo) => (
            <li key={demo.id}>
              <Link href={`/p/${demo.id}`} className="block rounded-xl border border-line bg-card px-4 py-3 font-bold">
                {demo.title}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
