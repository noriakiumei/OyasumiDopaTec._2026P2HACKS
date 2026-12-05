import { ImageResponse } from "next/og";
import { getPublicPage } from "./public-page-data";

// Cloudflare で OGP 画像が作れるかを確かめるための仮の画像。
// 本番の見た目と日本語フォントは #51 で作る。
export const alt = "LIFE BEST";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await getPublicPage(id);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "#f6f1e7",
          color: "#1d1a16",
        }}
      >
        <div style={{ fontSize: 32, letterSpacing: 12, color: "#6f675c" }}>LIFE BEST</div>
        <div style={{ display: "flex", gap: 24 }}>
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
        </div>
        <div style={{ fontSize: 28, color: "#6f675c" }}>{`lifebest / ${page.id}`}</div>
      </div>
    ),
    size,
  );
}
