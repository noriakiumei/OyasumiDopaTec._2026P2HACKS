/* eslint-disable @next/next/no-img-element -- ImageResponse renders remote images through Satori. */
import { ImageResponse } from "next/og";
import { getReadablePage } from "@/lib/readable-page";
import { getTopic, personDisplayName } from "@/lib/topics";
import { siteUrl } from "@/lib/site-url";

// Cloudflare で OGP 画像が作れるかを確かめるための仮の画像。
// 本番の見た目と日本語フォントは #51 で作る。
export const alt = "LIFE BEST";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await getReadablePage(id);
  const topic = getTopic(page.topicId);
  const baseUrl = await siteUrl();
  const isPersonPage = page.topicId === "life-changing-person";
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: isPersonPage ? 54 : 72,
          background: "#f6f1e7",
          color: "#1d1a16",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 26, letterSpacing: 10, color: "#6f675c" }}>LIFE BEST</div>
          <div style={{ fontSize: 34, fontWeight: 700 }}>{page.title}</div>
        </div>
        {isPersonPage ? <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "stretch" }}>
          {page.items.slice(0, 5).map((item) => (
            <div key={item.id} style={{ width: 190, height: 300, borderRadius: 22, background: "#fffdf8", padding: 16,
              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between" }}>
              {item.imageUrl ? <img alt="" src={new URL(item.imageUrl, baseUrl).toString()} width={140} height={140}
                style={{ borderRadius: 18, objectFit: "cover" }} /> : <div style={{ width: 140, height: 140, borderRadius: 18,
                background: "#e8e1d7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 58 }}>✦</div>}
              <div style={{ fontSize: 25, fontWeight: 700, textAlign: "center" }}>
                {personDisplayName(item.title, item.personDisplay)}
              </div>
              {item.comment && <div style={{ fontSize: 16, color: "#6f675c", textAlign: "center", maxHeight: 55, overflow: "hidden" }}>{item.comment}</div>}
            </div>
          ))}
        </div> : <div style={{ display: "flex", gap: 24 }}>
          {page.items.map((item, index) => (
            <div
              key={item.id}
              style={{
                width: index === 0 ? 300 : 180,
                height: index === 0 ? 300 : 180,
                borderRadius: 24,
                background: index === 0 ? "#c2410c" : "#e4dccd",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 72,
                color: index === 0 ? "#fffdf8" : "#6f675c",
              }}
            >
              {index + 1}
            </div>
          ))}
        </div>}
        <div style={{ fontSize: 24, color: "#6f675c" }}>{`${topic.title} · LIFE BEST`}</div>
      </div>
    ),
    size,
  );
}
