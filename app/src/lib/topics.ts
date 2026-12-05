import type { ItemKind } from "./types";

export const topics = [
  {
    id: "life-changing-song",
    title: "人生を変えた一曲",
    prompt: "あなたの人生を変えた一曲は？",
    itemKind: "song",
  },
  {
    id: "life-changing-person",
    title: "人生を変えた人",
    prompt: "あなたの人生を変えた人は？",
    itemKind: "person",
  },
] as const satisfies ReadonlyArray<{ id: string; title: string; prompt: string; itemKind: ItemKind }>;

export type TopicId = (typeof topics)[number]["id"];

export function getTopic(topicId: string) {
  return topics.find((topic) => topic.id === topicId) ?? topics[0];
}

export function personDisplayName(name: string, display: "name" | "initials" | "hidden" | null | undefined) {
  if (display === "hidden") return "大切な人";
  if (display !== "initials") return name;
  const trimmed = name.trim();
  if (!trimmed) return "大切な人";
  const parts = trimmed.split(/[\s　]+/).filter(Boolean);
  return parts.map((part) => Array.from(part)[0]).join("・");
}
