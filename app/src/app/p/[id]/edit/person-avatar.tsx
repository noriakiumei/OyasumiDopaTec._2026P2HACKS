"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

type Props = {
  imageUrl: string | null;
  editKey?: string;
  size?: number;
  label?: string;
};

export function PersonAvatar({ imageUrl, editKey, size = 64, label = "人物の画像" }: Props) {
  const needsAuthorization = Boolean(editKey && imageUrl?.startsWith("/api/pages/"));
  const requestKey = `${imageUrl ?? ""}:${editKey ?? ""}`;
  const [loaded, setLoaded] = useState<{ key: string; src: string } | null>(null);
  const src = needsAuthorization ? (loaded?.key === requestKey ? loaded.src : null) : imageUrl;

  useEffect(() => {
    if (!imageUrl || !editKey || !imageUrl.startsWith("/api/pages/")) return;

    const controller = new AbortController();
    let objectUrl: string | undefined;
    void fetch(imageUrl, { headers: { "X-Edit-Key": editKey }, signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("画像を読み込めませんでした");
        return response.blob();
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (!controller.signal.aborted) setLoaded({ key: requestKey, src: objectUrl });
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [editKey, imageUrl, requestKey]);

  return src ? (
    <Image unoptimized src={src} alt={label} width={size} height={size}
      className="shrink-0 rounded-xl bg-line object-cover" style={{ width: size, height: size }} />
  ) : (
    <div aria-label={label} role="img" className="flex shrink-0 items-center justify-center rounded-xl bg-[#e8e1d7] text-3xl"
      style={{ width: size, height: size }}>
      <span aria-hidden="true">◯</span>
    </div>
  );
}
