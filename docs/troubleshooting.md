# ハマりどころ

新しいものを上に書く。直してもう起きなくなったもの、コードを見れば分かるようになったものは消す。

### 公開プレビューで、一部の曲を検索するとエラーになる

- 起きたこと：同じ曲名を iTunes に直接送ると候補が返るが、公開プレビューでは iTunes から HTTP 429（リクエストが多すぎる）が返った。検索結果がキャッシュ済みの曲は表示できた。
- 対応：Cloudflare の `fetch` から `cache: "no-store"` を外し、iTunes 側のキャッシュを使えるようにした。サーバーが HTTP 429 を受けた場合は問い合わせを一時停止し、必要な検索をブラウザーから iTunes の公開 API に直接送る。成功した結果はサーバーかブラウザー内で再利用する。
- 関連 Issue / PR：#48 / #80

### Cloudflare（OpenNext）で全部のページが 500 になる

- 起きたこと：`next build` と `next start` では動くのに、`opennextjs-cloudflare build` して `wrangler dev` で開くと、OGP 画像以外のページが 500 になる。ログは「Worker's code had hung」「This promise was created by a request that has since ended」
- 原因：`create-next-app` が最初から入れる `cacheComponents: true`（と `partialPrefetching`）が、OpenNext の Cloudflare 版でリクエストをまたぐ Promise を作ってしまう（2026-12-02、Next.js 16.4.6・@opennextjs/cloudflare 1.20.19 で確認）
- 解決方法：`next.config.ts` から `cacheComponents` と `partialPrefetching` を外した。OpenNext が対応したら戻してよい（戻すときは `npm run preview` でページが開くか確かめる）
- 関連 Issue / PR：#46

## 書き方

### （症状を一言で）

- 起きたこと：
- 原因：
- 解決方法：
- 関連 Issue / PR：
