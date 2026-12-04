"use client";

import { useState, type FormEvent } from "react";
import { LIMITS } from "@/lib/page-input";
import { MAX_PERSON_PHOTO_BYTES, personPhotoUrl } from "@/lib/person-photo";
import type { Item } from "@/lib/types";
import { PersonAvatar } from "./person-avatar";

const icons = [
  { path: "/person-icons/blue.svg", label: "青い服" },
  { path: "/person-icons/rose.svg", label: "赤い服" },
  { path: "/person-icons/mint.svg", label: "緑の服" },
  { path: "/person-icons/amber.svg", label: "黄色い服" },
] as const;
const originalPhotoLimit = 12 * 1024 * 1024;

type Props = {
  pageId: string;
  editKey: string;
  remainingSlots: number;
  onAdd: (item: Item) => void;
};

export function PersonForm({ pageId, editKey, remainingSlots, onAdd }: Props) {
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [display, setDisplay] = useState<NonNullable<Item["personDisplay"]>>("initials");
  const [icon, setIcon] = useState<string>(icons[0].path);
  const [photo, setPhoto] = useState<File>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  async function addPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adding || remainingSlots <= 0) return;
    const title = name.trim();
    if (!title) return;
    setAdding(true);
    setError("");
    try {
      const imageUrl = photo ? await uploadPhoto(pageId, editKey, photo) : icon;
      onAdd({
        id: `person:${crypto.randomUUID()}`,
        kind: "person",
        title: title.slice(0, LIMITS.itemTitle),
        subtitle: "",
        imageUrl,
        previewUrl: null,
        comment: comment.trim().slice(0, LIMITS.comment),
        source: null,
        externalId: null,
        personDisplay: display,
      });
      setName("");
      setComment("");
      setDisplay("initials");
      setIcon(icons[0].path);
      setPhoto(undefined);
      const file = document.getElementById("person-photo-file");
      if (file instanceof HTMLInputElement) file.value = "";
    } catch {
      setError("写真を追加できませんでした。形式とサイズを確認して、もう一度お試しください。");
    } finally {
      setAdding(false);
    }
  }

  function choosePhoto(file: File | undefined) {
    setError("");
    if (!file) {
      setPhoto(undefined);
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("画像ファイルを選んでください。");
      return;
    }
    if (file.size > originalPhotoLimit) {
      setError("元の写真は12MB以下を選んでください。");
      return;
    }
    setPhoto(file);
  }

  return (
    <form onSubmit={addPerson} className="space-y-4 rounded-2xl border border-line bg-card p-4">
      <h2 className="font-serif text-xl">大切な人を追加</h2>
      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">名前</span>
        <input required value={name} maxLength={LIMITS.itemTitle} onChange={(event) => setName(event.target.value)}
          className="rounded-xl border border-line bg-paper px-4 py-3 text-base" />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">名前の表示</span>
        <select value={display} onChange={(event) => setDisplay(event.target.value as NonNullable<Item["personDisplay"]>)}
          className="min-h-11 rounded-xl border border-line bg-paper px-3">
          <option value="name">名前を表示</option>
          <option value="initials">イニシャルで表示</option>
          <option value="hidden">名前を出さない</option>
        </select>
      </label>

      <fieldset className="space-y-2">
        <legend className="text-sm text-muted">イラストアイコン</legend>
        <div className="flex flex-wrap gap-2">
          {icons.map((choice) => (
            <button key={choice.path} type="button" aria-label={choice.label} aria-pressed={!photo && icon === choice.path}
              onClick={() => {
                setPhoto(undefined);
                setIcon(choice.path);
                const file = document.getElementById("person-photo-file");
                if (file instanceof HTMLInputElement) file.value = "";
              }}
              className="rounded-xl border border-line p-1 aria-pressed:border-ink aria-pressed:ring-2 aria-pressed:ring-ink">
              <PersonAvatar imageUrl={choice.path} size={52} label={choice.label} />
            </button>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">写真（任意、選ぶとアイコンの代わりに使います）</span>
        <input id="person-photo-file" type="file" accept="image/*" disabled={adding}
          onChange={(event) => choosePhoto(event.target.files?.[0])}
          className="min-h-11 w-full rounded-xl border border-line bg-paper p-2 text-sm" />
        {photo && <span className="text-xs text-muted">選択中: {photo.name}（追加時に縮小します）</span>}
      </label>
      <p className="text-xs leading-relaxed text-muted">
        写真は本人から掲載許可を得たものだけ使ってください。ライブ写真は会場・主催者のルールも確認してください。写真はページの公開範囲に従って表示されます。
      </p>

      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">思い出の一言（任意）</span>
        <textarea value={comment} maxLength={LIMITS.comment} rows={2} onChange={(event) => setComment(event.target.value)}
          className="w-full resize-y rounded-xl border border-line bg-paper px-3 py-2 text-base" />
      </label>
      {error && <p role="alert" className="text-sm text-accent">{error}</p>}
      <button type="submit" disabled={adding || remainingSlots <= 0 || !name.trim()}
        className="min-h-11 rounded-full bg-ink px-5 font-bold text-paper disabled:opacity-50">
        {adding ? "追加中…" : remainingSlots <= 0 ? "追加できる人数に達しました" : "この人を追加"}
      </button>
    </form>
  );
}

async function uploadPhoto(pageId: string, editKey: string, file: File) {
  const resized = await resizePhoto(file);
  if (resized.size > MAX_PERSON_PHOTO_BYTES) throw new Error("resized image is too large");
  const form = new FormData();
  form.append("photo", resized, "person-photo.webp");
  const response = await fetch(`/api/pages/${encodeURIComponent(pageId)}/photos`, {
    method: "POST",
    headers: { "X-Edit-Key": editKey },
    body: form,
  });
  if (!response.ok) throw new Error("photo upload failed");
  const data: { imageUrl: string } = await response.json();
  if (!data.imageUrl.startsWith(personPhotoUrl(pageId, ""))) throw new Error("invalid image URL");
  return data.imageUrl;
}

async function resizePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("image canvas unavailable");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("image encoding failed")), "image/webp", 0.82);
    });
    return blob;
  } finally {
    bitmap.close();
  }
}
