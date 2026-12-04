# ライフベスト（`app/`）

試運用アプリ。技術の決定は `docs/decisions/011-lifebest-tech-stack.md`、仕様はドライブの「02_要件 / 仕様書：ライフベスト（試運用）」。

## よく使うコマンド

`app/` で実行する。

| やること | コマンド |
|---|---|
| 入れる | `npm install` |
| 手元で動かす | `npm run dev`（http://localhost:3000） |
| Cloudflare と同じ環境で動かす | `npm run preview`（http://localhost:8787） |
| 型を確かめる | `npm run typecheck` |
| lint | `npm run lint` |
| テスト（関数） | `npm test` |
| テスト（画面） | `npm run e2e`（初回は `npx playwright install chromium`） |
| プレビュー URL に対して画面のテスト | `E2E_BASE_URL=https://… npm run e2e` |
| テーブルを変えたあと、マイグレーションを作る | `npm run db:generate` |
| 手元の D1 にマイグレーションを当てる | `npm run db:migrate:local`（`npm run dev` の前に1回） |

## 置き場所

- 画面：`src/app/`（`/`・`/new`・`/p/[id]/edit`・`/p/[id]`・`/p/[id]/opengraph-image`）
- 型：`src/lib/types.ts`。画面はこの型だけを見て作る
- テーブル：`src/db/schema.ts`、マイグレーション：`drizzle/`
- ページを作る・読む・直す：`src/db/pages.ts`（API は `src/app/api/pages/`）
- Issue キャンバス：`public/issue-canvas.html`（`/issue-canvas.html` で開く）。開くたびに GitHub の Issue を読み、「体験:◯◯」ラベルの列に並べる。列や対象の番号はファイル下の `CONFIG`
- 仮のデータ：`src/lib/placeholder.ts`（画面を API につなぐ #49・#50 で置きかえる）

## ページの API

| 呼び方 | やること |
|---|---|
| `POST /api/pages` `{ displayName, topicId?, referrerPageId? }` | ページを作る。`{ page, editKey }` を返す。`editKey` はこのときだけ返る |
| `GET /api/pages/{id}` | ページを読む。`private` のページは `X-Edit-Key` が合うときだけ読める。`canEdit` で直せるかがわかる |
| `PATCH /api/pages/{id}` | 見出し・名前・テーマ・公開範囲・色・並べるもの（全部置きかえ）を直す。`X-Edit-Key` が要る |

- 編集用の秘密は URL の `#key=` に置き、API には `X-Edit-Key` ヘッダーで送る（サーバーのログに残さないため）
- 新しいページは `private`。シェアのシート（#52）で `unlisted` か `public` にする
- 入力の上限（名前20字、見出し60字、一言80字、5つまで）は `src/lib/page-input.ts`
- マイグレーションは足すだけにする（列やテーブルを消す・名前を変えるときは、チームに聞いてから）

## PR のプレビュー

本家リポジトリ内のブランチから `main` に PR を出すと、GitHub Actions が `lifebest-pr` にデプロイし、PR に確認用 URL を載せる。追加の push で同じ URL が更新される。

PR プレビューは専用 D1 の `lifebest-preview-db` を共有する。マイグレーションを追加した PR を試すときは、プレビュー用 D1 に先に適用する。フォークからの PR では通常の CI が動く。

## Cloudflare につなぐ（1回だけ、人の作業）

1. Cloudflare のダッシュボードで「Workers & Pages」→「作成」→「Git リポジトリをインポート」を選び、このリポジトリを選ぶ（初めてのときは Cloudflare の GitHub アプリの許可を求められる。リポジトリの持ち主が許可する）
2. 設定を次のようにする
   - プロジェクト名：`lifebest`（`wrangler.jsonc` の `name` と同じにする）
   - ルートディレクトリ：`app`
   - ビルドコマンド：`npx opennextjs-cloudflare build`
   - デプロイコマンド：`npm run --if-present db:migrate:remote && npx opennextjs-cloudflare deploy`
   - 本番ブランチ：`main`
3. D1（`lifebest-db`）と R2（`lifebest-media`）はこうのすけのアカウントに作ってあり、`wrangler.jsonc` に書いてある（#46 のコメント）
4. 本番の固定 URL は `https://lifebest.<アカウントのサブドメイン>.workers.dev`
