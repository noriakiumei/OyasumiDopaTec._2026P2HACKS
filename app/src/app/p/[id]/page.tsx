import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getReadablePage } from "@/lib/readable-page";
import { getTopic, personDisplayName } from "@/lib/topics";
import { PersonAvatar } from "./edit/person-avatar";
import { siteUrl } from "@/lib/site-url";
import type { Item } from "@/lib/types";

export async function generateMetadata({
  params,
}: PageProps<"/p/[id]">): Promise<Metadata> {
  const { id } = await params;
  const page = await getReadablePage(id);
  const topic = getTopic(page.topicId);
  return {
    metadataBase: await siteUrl(),
    title: page.title,
    description: `${page.displayName}が選んだ、${topic.title}。`,
    robots: page.visibility === "unlisted" ? { index: false, follow: false } : undefined,
    openGraph: {
      title: page.title,
      description: `${page.displayName}が選んだ、${topic.title}。`,
      images: [{
        url: `/p/${encodeURIComponent(id)}/opengraph-image?v=${page.updatedAt.getTime()}`,
        width: 1200,
        height: 630,
        alt: page.title,
      }],
    },
  };
}

export default function PublicPage({ params }: PageProps<"/p/[id]">) {
  return (
    <main className="flex flex-1 flex-col gap-10 py-12">
      <Suspense fallback={<p className="text-muted">読みこみ中…</p>}>
        {params.then(({ id }) => (
          <PageContent id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function PageContent({ id }: { id: string }) {
  const page = await getReadablePage(id);
  const topic = getTopic(page.topicId);
  return (
    <>
      <header className="space-y-2">
        <p className="text-sm tracking-[0.3em] text-muted">LIFE BEST</p>
        <h1 className="font-serif text-3xl leading-snug">{page.title}</h1>
      </header>
      <ol className="flex flex-col gap-6">
        {page.items.map((item, index) => (
          item.kind === "person"
            ? <PersonCard key={item.id} item={item} />
            : <ItemCard key={item.id} item={item} rank={index + 1} />
        ))}
      </ol>
      <footer className="space-y-4 border-t border-line pt-8 text-center">
        <p className="font-serif text-xl">{topic.prompt}</p>
        <Link
          href={`/new?topicId=${encodeURIComponent(page.topicId)}`}
          className="block rounded-full bg-ink px-6 py-4 font-bold text-paper"
        >
          自分のページをつくる
        </Link>
      </footer>
    </>
  );
}

function PersonCard({ item }: { item: Item }) {
  return (
    <li className="flex gap-4 rounded-2xl bg-card p-4 shadow-sm">
      <PersonAvatar imageUrl={item.imageUrl} size={80} label={`${personDisplayName(item.title, item.personDisplay)}の画像`} />
      <div className="min-w-0 space-y-1 self-center">
        <p className="font-bold">{personDisplayName(item.title, item.personDisplay)}</p>
        {item.comment && <p className="pt-1 text-sm leading-relaxed">{item.comment}</p>}
      </div>
    </li>
  );
}

function ItemCard({ item, rank }: { item: Item; rank: number }) {
  return (
    <li className="flex gap-4 rounded-2xl bg-card p-4 shadow-sm">
      <div
        className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-line font-serif text-2xl text-muted"
        aria-hidden
      >
        {rank}
      </div>
      <div className="min-w-0 space-y-1">
        <p className="font-bold">{item.title}</p>
        <p className="text-sm text-muted">{item.subtitle}</p>
        {item.comment && <p className="pt-1 text-sm leading-relaxed">{item.comment}</p>}
      </div>
    </li>
  );
}
