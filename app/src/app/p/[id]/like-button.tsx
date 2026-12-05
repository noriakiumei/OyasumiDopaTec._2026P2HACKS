"use client";

import { useState, useSyncExternalStore } from "react";

const visitorStorageKey = "lifebest:like-visitor";
let sessionVisitor: string | undefined;

function getVisitorId() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(visitorStorageKey);
  } catch {
    // 保存できないブラウザでも、このページを開いている間は同じ ID を使う。
  }
  if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved;
  sessionVisitor ??= Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
  try {
    localStorage.setItem(visitorStorageKey, sessionVisitor);
  } catch {
    // ページ内の ID はそのまま使える。
  }
  return sessionVisitor;
}

function subscribeToStorage(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

export function LikeButton({ pageId, itemId }: { pageId: string; itemId: string }) {
  const [state, setState] = useState<"idle" | "sending" | "liked" | "error">("idle");
  const [sessionLiked, setSessionLiked] = useState<boolean | null>(null);
  const likedKey = `lifebest:liked:${itemId}`;
  const alreadyLiked = useSyncExternalStore(subscribeToStorage, () => {
    try {
      return localStorage.getItem(likedKey) === "1";
    } catch {
      return false;
    }
  }, () => false);
  const liked = sessionLiked ?? alreadyLiked;

  async function toggleLike() {
    if (state === "sending") return;
    const nextLiked = !liked;
    setState("sending");
    try {
      const response = await fetch(`/api/pages/${encodeURIComponent(pageId)}/reactions`, {
        method: nextLiked ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, visitorId: getVisitorId() }),
      });
      if (!response.ok) throw new Error("Like was not accepted");
      try {
        if (nextLiked) localStorage.setItem(likedKey, "1");
        else localStorage.removeItem(likedKey);
        setSessionLiked(null);
      } catch {
        setSessionLiked(nextLiked);
      }
      setState(nextLiked ? "liked" : "idle");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="space-y-1">
      <button type="button" onClick={toggleLike} disabled={state === "sending"}
        aria-label="いいね" aria-pressed={liked} aria-busy={state === "sending"}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-3 text-sm disabled:opacity-65">
        <span
          aria-hidden="true"
          data-liked={liked}
          data-just-liked={liked && state === "liked"}
          className="inline-block text-lg leading-none data-[liked=true]:text-pink-600 dark:data-[liked=true]:text-pink-400 motion-safe:data-[just-liked=true]:animate-like-heart"
        >
          {liked ? "♥" : "♡"}
        </span>
        {liked ? "いいね済み" : "いいね"}
      </button>
      {state === "error" && <p role="alert" className="text-sm text-accent">いいねを更新できませんでした。もう一度お試しください。</p>}
    </div>
  );
}
