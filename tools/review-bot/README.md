# レビュー依頼ボット（MCP サーバー）

「領域:◯◯」ラベルごとに Discord のスレッドを1本立て、その領域の Issue・PR の動き（1行ずつ）とレビュー依頼をそこに集める。AI が人の確認を必要としたときは、そのスレッドで本人をメンションする。スレッドの返信は AI が読みに来る。
Claude でも Codex でも、MCP が使えるエージェントなら同じように使える。

ボットはネット上（Cloudflare Workers）に1つだけ置く。トークンはそこにだけあるので、メンバーは **URL を1回登録するだけ** で使える。

## 道具

| 道具 | すること |
|---|---|
| `request_review` | 呼ぶ人（GitHub のログイン名か `all`）・PR や Issue の URL・試し方と見てほしいことを渡すと、その領域のスレッドで、1行目にメンションとリンクを書く。PR なら、Issue を立てた人と PR を出した人もメンションする（同じ人は1回。Issue は `issue`・PR 本文の `Closes #番号` から GitHub で探す）。GitHub 以外の URL は、その URL のスレッドを立てて書く。`summarize: true` なら差分を AI が3行に要約して添える |
| `inbox` | まだ読んでいない人の返信だけを読む。着手している Issue・PR の URL を渡す。読んだらいちばん新しい返信に 👀 を付けて既読にする（下の「返信の読み方」） |
| `read_replies` | スレッドの人の返信を、はじめから全部古い順に読む（経緯を全部知りたいとき）。`after` に前回の `last_id` を渡すと続きだけ。読んだら 👀 を付ける |
| `post_to_thread` | スレッドに書く（直したことの報告など）。`mention` で通知もできる。PR・Issue の URL で書くと、先頭にその件のリンクを付ける（本文に URL があれば付けない） |
| `close_review` | 一言書いてスレッドを閉じる。PR・Issue の URL を渡したときは、領域のスレッドは閉じずに一言だけ書く |
| `list_reviews` | 開いているスレッドの一覧（返信は読まない） |
| `split_issue` | 大きい Issue を 1 PR の大きさのサブタスクに分ける案を AI が作る（見積もり・順番・担当候補）。ふだんは「分解」ラベルで Actions が呼ぶ |
| `sync_issue` | Issue の動き（作られた・担当が付いた・閉じた・開き直された・領域が変わった）を、領域のスレッドに1行書く。ふだんは GitHub Actions が呼ぶ |
| `link_pr` | PR ができた・マージされたことを、領域のスレッドに1行書く。マージされたら、その PR のほかのメッセージを消す（下の「マージした PR のお片づけ」）。ふだんは GitHub Actions が呼ぶ |
| `tidy_pr` | マージ済みの PR のメッセージを、マージの1行を残して消す。ふだんは `link_pr` がするので、前の分を片づけるときに使う（`area` だけ渡すと、その領域のスレッドの PR を全部確かめて片づける） |
| `post_digest` | チーム全体へのお知らせ（ダイジェスト・見回りの結果）を書く。文は呼ぶ側（Dot など）が作る。文の中の `#12` は GitHub へのリンクになる。`DISCORD_DIGEST_CHANNEL_ID` があればそのチャンネル、無ければフォーラムの「ダイジェスト」スレッド |

スレッドは、スレッド ID・スレッドの URL・PR や Issue の URL のどれでも指定できる。

## 領域ごとのスレッド

見る側のリポジトリ（2026-12-05 から本番の [p2hacks2026/pre-06](https://github.com/p2hacks2026/pre-06)）の `.github/workflows/nemu.yml` が、Issue と PR の動きに合わせて NEMU を呼ぶ。このリポジトリのワークフローは外した。

12/8 まで Issue ごとにスレッドを立てていたが、Issue がすぐ閉じて話がたまらないので、「領域:◯◯」ラベルごとのスレッド（名前は「声」「UI」など。ラベルが無ければ「その他」）に変えた。前の `#12 タイトル` のスレッドは残っている。領域のスレッドにはフォーラムのタグ「領域」を付ける（無ければ NEMU がフォーラムに足す）ので、Discord で「領域」タグで絞り込めば前のスレッドを見ずに済む。

### マージした PR のお片づけ

PR がマージされたら、その PR についてネムが書いたメッセージ（🔀 PR ができた、レビュー依頼、🧪 お試し版のリンク、`post_to_thread` の報告）を消して、✅ マージの1行だけ残す（12/9 から）。どの PR の話かは、本文にある PR の URL か、お試し版の URL（Releases の `pr-<番号>`）で見分けるので、どこにも記録しない。

- 消すのはネム自身の投稿だけ。人の投稿と、人が返信したネムの投稿は残す。Issue の行（🆕🔨✅）も残す
- ほかの PR の URL も入った投稿は、その PR も全部マージ済みのときだけ消す（開いている PR のレビュー依頼などを消さない）
- 探すのは領域のスレッドの新しいほうから 300 件。1回の問い合わせは 35 回まで（Workers の外部リクエストの上限 50 に収める）。古い PR から1件ずつ「確かめる→書き換える→消す」まで済ませるので、残りは `tidy_pr` をもう一度呼べば続きから進む
- ボットに「メッセージの管理」の権限があれば1回でまとめて消す。無ければ1件ずつ消す（自分の投稿は権限なしで消せる）
- マージせずに閉じた PR は消さない
- 前の分は `tidy_pr` に `area`（例：`声`）だけ渡すと、そのスレッドに出てくる PR を GitHub で確かめ、マージ済みのものを片づける。✅ マージの1行が無い PR（前は Issue につながった PR には書かなかった）は、🔀 の1行を ✅ に書き換えて残す。1回で終わらなければ（`remaining`・`unchecked` が残る）同じ引数でもう一度呼ぶ
- PR の URL が入っていない昔の報告と、12/8 までの Issue ごとのスレッドは見分けられないので触らない

書くのは次の1行だけ（メンションなし、リンクのプレビューは出さない）：

- 🆕 Issue ができた / 🔨 担当が付いた / ✅ 完了で閉じた / 🗑️ やらないで閉じた / 🔁 開き直された / 📦 領域ラベルが付け替わった（新しい領域に書く）
- 🔀 PR ができた（→ つながる Issue）/ ✅ Issue につながっていない PR がマージされた
- Issue に「分解」ラベルが付く → `split_issue` の案を Issue にコメントして、ラベルを外す（下の「AI の機能」）

PR の領域は PR の領域ラベル、無ければ本文の `Closes #番号` の Issue のラベルで決める。

## 返信の読み方

AI は作業を始めるとき、**着手している Issue（か PR）の URL を `inbox` に渡して、その領域のスレッドのまだ読んでいない返信だけを読む**。ほかの領域のスレッドは読まない。同じ領域のほかの Issue への返信も混ざるので、自分の件に関係ないものは読み流す。

- 既読の印は Discord に残る：NEMU が、読んだところまでのいちばん新しい人の返信に 👀 を付ける。👀 より前は読んだことになるので、AI が `last_id` を覚えておかなくていい。人にも「AI が読んだ」と見える
- `mark_read: false` なら、印を付けずに覗くだけ
- `thread` を省くと、返信のある開いたスレッドを新しい順に 20 本まで見る（Workers の外部リクエストの上限 50 に収めるため。残りは `skipped` に出る）
- スレッドに書かれた感想は、人が「Issue にする」で Issue にするか、AI に貼って渡す

👀 を付けるには、ボットに「リアクションの追加」の権限が要る（ふつうは @everyone に付いている）。付けられないときも返信は返り、`marked_read: false` になる。

## ネムの口調

NEMU はチームのマスコット「ネム」として書く（眠そうだけどドーパミン全開、決め台詞「これデプロイしたら寝るから……！」）。決まった文と、AI に渡すキャラ設定は `voice.mjs` にまとめてある。口調を変えるときはそこだけ直す。GitHub の Issue 本文など作業用の文は、ふつうの書き方のまま。

## AI（LLM）の機能

Worker に `ANTHROPIC_API_KEY` を入れると使える。無ければ AI の機能だけが止まり、ほかは今までどおり動く。モデルとお金の目安は `docs/decisions/010-llm-in-review-bot.md`。

- **レビュー依頼の要約**：`request_review` に PR の URL と `summarize: true` を渡すと、差分を読んで「変わったこと・見てほしいところ・試し方」を3行にして依頼文に添える（Discord の文を短くするため、既定では付けない）。要約に失敗しても依頼は届く（結果の `summary_error` に理由）

- **感想 → Issue**：Discord のメッセージを右クリック →「アプリ」→「**Issue にする**」か、`/issue 内容:…` で、AI がタイトル・本文（何が起きたか・再現手順など）・ラベルに整えて Issue にする。前後の会話（30 件）と、スレッドがつながっている Issue・PR も読むので、「これ」「さっきの」のような書き方でも意味を補う。結果（下書きや似た Issue）は押した人だけに見え、起票したときだけ、みんなに「〇〇 の感想から Issue 立てたよ！」と一言出す。元のメッセージへのリンクと書いた人を本文に残し、似た Issue が開いていれば知らせる。`GITHUB_TOKEN` があれば直接起票し、無ければ作成ページのボタンと本文を返す（下の「Discord のコマンド」の設定が要る）

- **Issue の分解**：Issue に「**分解**」ラベルを付けると、Actions が Issue とチームの状況（開いている Issue と担当、最近マージされた PR）を NEMU に渡し、AI（Opus）がサブタスク・完了条件・目安の大きさ・順番・担当候補とその理由を作る。案は Issue のコメントに書かれ、領域のスレッドに1行書く。ラベルは外れるので、付け直せばやり直せる。提案だけで、サブ Issue は作らない

朝夕のダイジェストと見回りは、ChatGPT の Dot・Codex が NEMU の道具で書く。つなぎ方と頼み方は [dot.md](dot.md)。

使ったトークン数は、呼ぶたびに Cloudflare のログ（Workers → oyasumi-review-bot → Logs）に出る。

使うには、リポジトリのシークレット `NEMU_URL` に NEMU の URL（鍵入り）を入れる（Settings → Secrets and variables → Actions。リポジトリの管理者だけができる）。無いあいだは何もしない。PR は `pull_request` で受ける（GitHub が公開リポジトリの `pull_request_target` を既定で止めるようになったため。#82）。フォークから出した PR にはシークレットが渡らないのでつながらない。そのときは `request_review` に `issue` か `area` を渡す。PR の動きは、その PR に入っている版のワークフローで決まる（Issue の動きは `main` にある版）。

Discord ではスレッドを別のチャンネルに移せないので、1つのフォーラムで扱う。

## 各自のエージェントで使う

チームの非公開の場所（オンボーディング資料）にある **review-bot の URL**（`https://…/mcp/<鍵>`）を登録する。URL に鍵が入っているので、リポジトリ・Issue・PR には書かない。

- **Claude（claude.ai・デスクトップアプリ・Claude Code）**：claude.ai の「設定 → コネクタ → カスタムコネクタを追加」に URL を貼る。クラウドで動く Claude からも使える。
- **Claude Code だけで使う**：`claude mcp add --transport http review-bot <URL>`
- **Codex**：`~/.codex/config.toml` に足す。

  ```toml
  [mcp_servers.review-bot]
  url = "<URL>"
  ```

## ボットを作り直すとき（1回だけ、だれか1人）

### Discord

1. [Discord Developer Portal](https://discord.com/developers/applications) でアプリを作る。
2. 「Bot」で **Message Content Intent** をオンにする（返信を読むのに要る）。「トークンをリセット」でトークンを出す。
3. 招待 URL（`https://discord.com/oauth2/authorize?client_id=<アプリ ID>&scope=bot&permissions=326417583104`）を開いて、チームのサーバーに追加する。権限は チャンネルを見る・メッセージを送る・スレッドでメッセージを送る・公開スレッドの作成・メッセージ履歴を読む・スレッドの管理（無くても自分のスレッドは閉じられた）。
4. フォーラムチャンネル（例：`#レビュー依頼`）を作る。テキストチャンネルでも動く。
5. 「開発者モード」をオンにして、チャンネルとメンバーの ID を集める（右クリック →「ID をコピー」）。
6. 一度だけ、手元で `node tools/review-bot/server.mjs check` を動かす（Discord は、一度もゲートウェイに接続したことのないボットにはメッセージを送らせない）。設定は下の4つを環境変数か `tools/review-bot/.env` に入れる。

### ネット上に置く

`tools/review-bot` で `npx wrangler deploy` する。ダッシュボードで直すときは、`node tools/review-bot/bundle.mjs` が出す1ファイル版を Worker のエディタに貼ってデプロイする。コードを変えたら、どちらかでデプロイし直す。

設定画面の「Variables and Secrets」に4つ入れる（トークンと鍵は Secret にする）。

| 名前 | 中身 |
|---|---|
| `DISCORD_BOT_TOKEN` | ボットのトークン |
| `DISCORD_REVIEW_CHANNEL_ID` | レビュー依頼のチャンネル ID |
| `DISCORD_MEMBERS` | `{"GitHub のログイン名": "Discord のユーザー ID", …}` |
| `ACCESS_KEY` | URL に入れる鍵（長いランダムな文字列）。漏れたら変えて、URL を配り直す |

AI の機能を使うときは、さらに次を入れる。

| 名前 | 中身 |
|---|---|
| `ANTHROPIC_API_KEY` | Claude の API キー（Secret）。[Claude Console](https://platform.claude.com/) の API Keys で作る |
| `LLM_MODEL_FAST`・`LLM_MODEL_SMART` | （任意）モデルを変えるとき。既定は `claude-haiku-5-5`・`claude-opus-5-5` |
| `GITHUB_TOKEN` | （任意）感想を直接 Issue にするときと、GitHub を読むときに使う。読むだけなら無くても public なリポジトリは読める |
| `DISCORD_PUBLIC_KEY` | Discord のコマンドを受けるとき（下の「Discord のコマンド」） |
| `DISCORD_DIGEST_CHANNEL_ID` | （任意）ダイジェストを書くチャンネル。無ければフォーラムに「ダイジェスト」スレッドを作る |
| `GITHUB_REPO` | （任意）Issue を作るリポジトリ。既定は `noriakiumei/OyasumiDopaTec._2026P2HACKS` |

URL は `https://<Worker の名前>.<アカウント>.workers.dev/mcp/<ACCESS_KEY>`。今の Worker の名前は `oyasumi-review-bot`（`wrangler.toml` と同じ）。鍵入りの URL はオンボーディング資料に書く。

### Discord のコマンド（感想 → Issue）

1. Developer Portal の「General Information」にある **Public Key** を、Worker の変数 `DISCORD_PUBLIC_KEY` に入れる（秘密ではないので Secret でなくてよい）。
2. 同じ画面の **Interactions Endpoint URL** に `https://<Worker の URL>/discord/interactions` を入れて保存する（Discord が試しに送って、通れば保存できる）。
3. ブラウザで `https://<Worker の URL>/discord/setup/<ACCESS_KEY>` を1回開く。`"ok": true` が出ればコマンドが登録された。コマンドを変えたときも開き直す。
4. 直接起票させるなら、GitHub の fine-grained トークン（このリポジトリだけ、Issues の Read and write）を Worker の Secret `GITHUB_TOKEN` に入れる。起票した人はトークンの持ち主になる（書いた人は本文に残る）。

コマンドが出てこないときは、招待 URL の scope を `bot%20applications.commands` にしてサーバーに入れ直す。

## 手元で動かす（開発・確認用）

`server.mjs` は同じ道具を stdio で出す（Node 22 以上、依存なし）。`.env.example` をコピーして `tools/review-bot/.env` を作り（コミットしない）、`node tools/review-bot/server.mjs` を MCP サーバーとして登録する。

## テスト

偽の Discord・偽の Claude API・偽の GitHub を相手に、手元版（stdio）とネット上の版（HTTP）、1ファイル版を確かめる。本物の API は呼ばないので、お金はかからない。

```bash
node --test tools/review-bot/*.test.mjs
```
