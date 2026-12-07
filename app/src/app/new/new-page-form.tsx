"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { editPath, rememberEditKey } from "@/lib/edit-link";
import { LIMITS } from "@/lib/page-input";
import { defaultTitle } from "@/lib/title";
import { topics, type TopicId } from "@/lib/topics";
import type { Page } from "@/lib/types";

export function NewPageForm({ initialTopicId = topics[0].id }: { initialTopicId?: TopicId }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [topicId, setTopicId] = useState<TopicId>(initialTopicId);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setFailed(false);
    try {
      const response = await fetch("/api/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: name.trim(), topicId }),
      });
      if (!response.ok) throw new Error("Page creation failed");
      const { page, editKey }: { page: Page; editKey: string } = await response.json();
      rememberEditKey(page.id, editKey);
      router.push(editPath(page.id, editKey));
    } catch {
      setFailed(true);
      setCreating(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={create}
    >
      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">お題</span>
        <select value={topicId} onChange={(event) => setTopicId(event.target.value as TopicId)}
          className="min-h-11 rounded-xl border border-line bg-card px-4 py-3 text-base" disabled={creating}>
          {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">ページに出す名前（本名でなくてよい）</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="rounded-xl border border-line bg-card px-4 py-3 text-lg"
          placeholder="そうた"
          maxLength={LIMITS.displayName}
          disabled={creating}
        />
      </label>
      <p className="font-serif text-xl">{defaultTitle(name, topics.find((topic) => topic.id === topicId)?.title)}</p>
      {failed && <p role="alert" className="text-sm text-accent">ページを作れませんでした。もう一度お試しください。</p>}
      <button
        type="submit"
        disabled={creating}
        className="rounded-full bg-ink px-6 py-4 font-bold text-paper disabled:opacity-60"
      >
        {creating ? "作成中…" : "はじめる"}
      </button>
    </form>
  );
}
