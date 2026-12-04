import type { MusicTrack } from "./music";
import { defaultTitle } from "./title";

const songs = {
  koibitoGokko: {
    trackId: 1496731154, title: "恋人ごっこ", artist: "マカロニえんぴつ", previewUrl: null,
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/87/88/05/8788059e-117b-439e-f3f1-e0e2da15db31/bigup13058482.jpg/200x200bb.jpg",
  },
  blueAmber: {
    trackId: 1808852932, title: "ブルーアンバー", artist: "back number", previewUrl: null,
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/d5/b9/bc/d5b9bc67-dc87-e451-1ccb-67f3e8b77aa6/25UMGIM41036.rgb.jpg/200x200bb.jpg",
  },
  shiwaawase: {
    trackId: 1706829387, title: "しわあわせ", artist: "Vaundy", previewUrl: null,
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/26/7f/ca/267fca78-32f8-1504-95fe-d74245126abe/197189907456.jpg/200x200bb.jpg",
  },
  pretender: {
    trackId: 1459216694, title: "Pretender", artist: "Official髭男dism", previewUrl: null,
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/1f/b6/36/1fb6364f-77fc-7653-3750-811631832ee9/PCCA_04785.jpg/200x200bb.jpg",
  },
  hakujitsu: {
    trackId: 1536027148, title: "白日", artist: "King Gnu", previewUrl: null,
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/3e/b8/ef/3eb8ef78-c575-eb81-f982-aaec74b5fe53/jacket_BVXX01177B00Z_550.jpg/200x200bb.jpg",
  },
  lemon: {
    trackId: 1537460612, title: "Lemon", artist: "米津玄師", previewUrl: null,
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/86/b0/9d/86b09d63-367a-563a-1e24-d5d62c220ac8/jacket_SRCL09749B00Z_550.jpg/200x200bb.jpg",
  },
} satisfies Record<string, MusicTrack>;

export const trialTracks = [songs.pretender, songs.hakujitsu, songs.lemon].map((song) => ({
  ...song, artworkUrl: null,
}));

export const demoPages = ([
  {
    id: "demo",
    displayName: "ひな",
    theme: "magazine",
    tracks: [
      { ...songs.koibitoGokko, comment: "帰りの電車で、降りる駅まで何度も聴いた。" },
      { ...songs.blueAmber, comment: "雨の日の帰り道を思い出す一曲。" },
      { ...songs.shiwaawase, comment: "初めて聴いたとき、流していた手を止めた。" },
    ],
  },
  {
    id: "demo-night",
    displayName: "みなと",
    theme: "record",
    tracks: [
      { ...songs.pretender, comment: "友だちとカラオケで最後に歌った曲。" },
      { ...songs.hakujitsu, comment: "夜の散歩に出かけるなら、最初はこの曲。" },
      { ...songs.lemon, comment: "放課後、遠回りして帰るときによく聴いた。" },
    ],
  },
] as const).map((demo) => ({ ...demo, title: defaultTitle(demo.displayName) }));

export function isDemoPage(id: string) {
  return demoPages.some((demo) => demo.id === id);
}
