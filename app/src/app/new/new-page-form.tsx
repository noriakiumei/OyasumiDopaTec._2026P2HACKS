"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { editPath, rememberEditKey } from "@/lib/edit-link";
import { LIMITS } from "@/lib/page-input";
import { defaultTitle } from "@/lib/title";
import type { Page } from "@/lib/types";

export function NewPageForm() {
  const router = useRouter();
  const [name, setName] = useState("");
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
        body: JSON.stringify({ displayName: name.trim() }),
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
      <div className="space-y-2">
        <label className="flex flex-col gap-2">
          <span className="text-sm text-muted">ページに出す名前（本名でなくてよい）</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="rounded-xl border border-line bg-card px-4 py-3 text-lg"
            placeholder="そうた"
            maxLength={LIMITS.displayName}
            disabled={creating}
            aria-describedby="display-name-count"
          />
        </label>
        <p id="display-name-count" className="text-right text-sm text-muted">
          {name.length} / {LIMITS.displayName}文字
        </p>
      </div>
      <p className="font-serif text-xl">{defaultTitle(name)}</p>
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
