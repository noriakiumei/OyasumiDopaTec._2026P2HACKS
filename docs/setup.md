# 開発環境のセットアップ

## 全員共通

1. Git をインストールする
2. VS Code をインストールする
3. このリポジトリを clone する

   ```bash
   git clone <このリポジトリのURL>
   ```

4. GitHub CLI を入れて `gh auth login` でログインする（AI が Issue・PR を扱うのに使う）
5. 使う AI に、大学の Google アカウントをつなぐ（Drive・ドキュメント・スプレッドシート・スライド。要件や企画書を読むため）。Claude なら設定のコネクタから
6. 使う AI エージェントに、レビュー依頼ボットの URL（オンボーディング資料にある）を1回登録する。登録の仕方は `tools/review-bot/README.md`
7. AI に「AGENTS.md を読んで、次のタスクをやって」と頼む（AI は取れるタスクがなくなるまで続ける）

## 技術スタック別

### ライフベスト（`app/`）

1. Node.js 22 以上をインストールする
2. `cd app && npm install`
3. `npm run dev` で http://localhost:3000 が開けば OK
4. 画面のテストを手元で動かすときは、1回だけ `npx playwright install chromium`

ほかのコマンドと Cloudflare へのつなぎ方は `app/README.md`。
