import type { Metadata } from "next";
import { NewPageForm } from "./new-page-form";
import { topics } from "@/lib/topics";

export const metadata: Metadata = { title: "つくる" };

export default async function NewPage({ searchParams }: PageProps<"/new">) {
  const params = await searchParams;
  const requestedTopicId = typeof params.topicId === "string" ? params.topicId : "";
  const initialTopicId = topics.find((topic) => topic.id === requestedTopicId)?.id ?? topics[0].id;
  return (
    <main className="flex flex-1 flex-col gap-8 py-12">
      <div className="space-y-2">
        <p className="text-sm text-muted">お題を選んで</p>
        <h1 className="font-serif text-3xl">ページをつくる</h1>
      </div>
      <NewPageForm initialTopicId={initialTopicId} />
    </main>
  );
}
