// ページとページに並べるものの型。保存の形（D1 のテーブル）は src/db/schema.ts。
// 画面はこの型だけを見て作れば、保存の仕組みが変わっても影響を受けない。

export type Theme = "magazine" | "record";

export type Visibility = "public" | "unlisted" | "private";

export type ItemKind = "song" | "book" | "person" | "place" | "words";

export type Item = {
  id: string;
  kind: ItemKind;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  previewUrl: string | null;
  comment: string;
  source?: string | null;
  externalId?: string | null;
  personDisplay?: "name" | "initials" | "hidden" | null;
};

export type Page = {
  id: string;
  topicId: string;
  title: string;
  displayName: string;
  theme: Theme;
  visibility: Visibility;
  items: Item[];
  /** OGP 画像の URL に付けて、直したら画像も変わるようにする（#51） */
  updatedAt: Date;
};
