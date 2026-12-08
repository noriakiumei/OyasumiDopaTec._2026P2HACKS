// レビュー依頼ボットの中身（Discord と MCP の道具）。手元の stdio 版（server.mjs）とネット上の版（worker.mjs）で共通。
// Node 専用の機能は使わない（fetch だけ）。

import { llmConfig } from './llm.mjs';
import { githubConfig, parseGithubUrl, github, DEFAULT_REPO } from './github.mjs';
import { summarizePr } from './pr-summary.mjs';
import { postDigest } from './digest.mjs';
import { splitIssue } from './split.mjs';
import { NEMU } from './voice.mjs';

const FORUM = 15;

// ---------- 設定 ----------

export function loadConfig(env) {
  const missing = ['DISCORD_BOT_TOKEN', 'DISCORD_REVIEW_CHANNEL_ID'].filter((k) => !env[k]);
  if (missing.length) {
    throw new Error(`${missing.join(' と ')} が無い。tools/review-bot/README.md の「セットアップ」を見て設定してね`);
  }
  let members;
  try {
    members = JSON.parse(env.DISCORD_MEMBERS || '{}');
  } catch {
    throw new Error('DISCORD_MEMBERS が JSON として読めない。{"GitHub のログイン名": "Discord のユーザー ID"} の形にする');
  }
  // GitHub のログイン名は大文字小文字を区別しないので、小文字でそろえる
  members = Object.fromEntries(Object.entries(members).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    token: env.DISCORD_BOT_TOKEN,
    channelId: env.DISCORD_REVIEW_CHANNEL_ID,
    members,
    api: env.DISCORD_API_URL || 'https://discord.com/api/v10',
    llm: llmConfig(env), // ANTHROPIC_API_KEY が無ければ null（LLM の機能は使わない）
    github: githubConfig(env),
    repo: env.GITHUB_REPO || DEFAULT_REPO, // スレッド名の #12 から Issue・PR の URL を作るのに使う
    digestChannelId: env.DISCORD_DIGEST_CHANNEL_ID || null, // 無ければフォーラムの「ダイジェスト」スレッドに書く
  };
}

// ---------- Discord API ----------

export async function discord(cfg, method, path, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(cfg.api + path, {
      method,
      headers: {
        Authorization: `Bot ${cfg.token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (review-bot, 0.1)',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      await sleep(Number(data.retry_after ?? 1) * 1000 + 100);
      continue;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) throw new Error(`Discord ${method} ${path} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
  throw new Error(`Discord ${method} ${path} → 429（混んでいる）が続いた`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const byId = (a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

const channelCache = new Map();
export async function channel(cfg) {
  if (!channelCache.has(cfg.channelId)) channelCache.set(cfg.channelId, await discord(cfg, 'GET', `/channels/${cfg.channelId}`));
  return channelCache.get(cfg.channelId);
}

const threadUrl = (guildId, threadId) => `https://discord.com/channels/${guildId}/${threadId}`;

// スレッドの最初のメッセージ（フォーラムならスレッド内、テキストチャンネルなら親チャンネルにある）
async function starter(cfg, thread) {
  const ch = await channel(cfg);
  const where = ch.type === FORUM ? thread.id : cfg.channelId;
  return discord(cfg, 'GET', `/channels/${where}/messages/${thread.id}`).catch(() => null);
}

// レビュー依頼のチャンネルにあるスレッド（開いているものと、最近閉じたもの）
async function threads(cfg) {
  const ch = await channel(cfg);
  const active = await discord(cfg, 'GET', `/guilds/${ch.guild_id}/threads/active`);
  // 閉じたスレッドは新しい順に50件ずつ。閉じた Issue に「完了」を付け直すときに古いスレッドも探せるよう、4ページ（200件）まで読む
  const archived = [];
  let before = '';
  for (let page = 0; page < 4; page++) {
    const r = await discord(cfg, 'GET', `/channels/${cfg.channelId}/threads/archived/public?limit=50${before}`).catch(() => ({ threads: [] }));
    archived.push(...r.threads);
    const last = r.threads.at(-1)?.thread_metadata?.archive_timestamp;
    if (!r.has_more || !last) break;
    before = `&before=${encodeURIComponent(last)}`;
  }
  return [...active.threads.filter((t) => t.parent_id === cfg.channelId), ...archived];
}

// GitHub の URL から Issue・PR の番号を読む
const githubRef = parseGithubUrl;

// 12/7 までの Issue・PR ごとのスレッドの名前：「#12 タイトル」「#12 タイトル（PR #13, #14）」「PR #13 タイトル」
function legacyNameMatches(name, ref) {
  if (ref.kind === 'issue') return new RegExp(`^#${ref.number}(\\s|（|$)`).test(name);
  const prs = (name.match(/（PR (#\d+(?:, #\d+)*)）$/)?.[1].match(/\d+/g) || []).map(Number);
  return new RegExp(`^PR #${ref.number}(\\s|$)`).test(name) || prs.includes(ref.number);
}

const STARTER_SCAN_LIMIT = 30; // Workers の1回あたりの外部リクエスト数（無料枠は50）に収める

// URL からスレッドを探す。GitHub の Issue・PR なら、その領域のスレッド（無ければ立てる）。
// ほかの URL（ドキュメントなど）は、最初のメッセージにその URL を書いたスレッドを探す
async function findThreadByUrl(cfg, url) {
  const ref = githubRef(url);
  if (ref) return areaThread(cfg, await areaOf(cfg, ref));
  const list = await threads(cfg);
  for (const t of list.slice(0, STARTER_SCAN_LIMIT)) {
    const first = await starter(cfg, t);
    if (first && new RegExp(`${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/])`).test(first.content)) return t;
  }
  return null;
}

async function createThread(cfg, name, message, appliedTags) {
  const ch = await channel(cfg);
  if (ch.type === FORUM) {
    const tags = appliedTags ? { applied_tags: appliedTags } : {};
    return discord(cfg, 'POST', `/channels/${cfg.channelId}/threads`, { name: clip(name, 100), auto_archive_duration: 10080, message, ...tags });
  }
  const msg = await discord(cfg, 'POST', `/channels/${cfg.channelId}/messages`, message);
  return discord(cfg, 'POST', `/channels/${cfg.channelId}/messages/${msg.id}/threads`, { name: clip(name, 100), auto_archive_duration: 10080 });
}

const say = (cfg, thread, content, allowed_mentions = { parse: [] }) =>
  discord(cfg, 'POST', `/channels/${thread.id}/messages`, { content: clip(content, 2000), allowed_mentions });

// 閉じたスレッドでも開いてから書く
async function post(cfg, thread, content, allowed_mentions) {
  await unarchive(cfg, thread);
  return say(cfg, thread, content, allowed_mentions);
}

// ---------- 領域のスレッド ----------
// Issue・PR の動きとレビュー依頼は、Issue ごとではなく「領域:◯◯」ラベルごとのスレッドに流す（12/8 こうのすけ。
// Issue がすぐ閉じるので、Issue ごとのスレッドでは話がたまらない）。スレッド名はラベルの「領域:」を外したもの。
// 領域ラベルが無ければ「その他」。スレッドが無ければ立てる
export const AREA_PREFIX = '領域:';
export const DEFAULT_AREA = 'その他';
const areaName = (area) => String(area || '').replace(AREA_PREFIX, '').trim() || DEFAULT_AREA;
const areaFromLabels = (labels) => {
  const l = (labels || []).map((x) => (typeof x === 'string' ? x : x?.name)).find((n) => n?.startsWith(AREA_PREFIX));
  return l ? areaName(l) : null;
};

async function areaThread(cfg, area) {
  const name = areaName(area);
  const tag = await areaTag(cfg);
  const found = (await threads(cfg)).find((t) => t.name === name);
  if (!found) return createThread(cfg, name, { content: NEMU.areaIntro(name), allowed_mentions: { parse: [] } }, tag ? [tag] : undefined);
  if (tag && !(found.applied_tags || []).includes(tag)) {
    // 閉じたスレッドはタグを変えられないので開く。ほかのタグは残す（1つのスレッドに5つまで）
    await unarchive(cfg, found);
    found.applied_tags = [tag, ...(found.applied_tags || [])].slice(0, 5);
    await discord(cfg, 'PATCH', `/channels/${found.id}`, { applied_tags: found.applied_tags });
  }
  return found;
}

// 領域のスレッドに付けるフォーラムのタグ「領域」（どの領域も同じ1つ）。Discord で「領域」タグを選んで絞り込むと、
// 前の Issue ごとのスレッドを見ずに済む。タグがフォーラムに無ければ足す（人が付けたタグは消さない）。フォーラムでなければ null
const AREA_TAG = '領域';
async function areaTag(cfg) {
  const name = AREA_TAG;
  let ch = await channel(cfg);
  if (ch.type !== FORUM) return null;
  const find = (c) => (c.available_tags || []).find((t) => t.name === name)?.id;
  if (find(ch)) return find(ch);
  // 覚えているチャンネルは古いことがある（人がタグを足した・名前を変えた）。足す前に読み直す
  ch = await discord(cfg, 'GET', `/channels/${cfg.channelId}`);
  channelCache.set(cfg.channelId, ch);
  if (find(ch)) return find(ch);
  const keep = (ch.available_tags || []).map(({ id, name, moderated, emoji_id, emoji_name }) => ({ id, name, moderated, emoji_id, emoji_name }));
  if (keep.length >= 20) return null; // フォーラムのタグは20個まで
  const updated = await discord(cfg, 'PATCH', `/channels/${cfg.channelId}`, { available_tags: [...keep, { name, moderated: false }] });
  channelCache.set(cfg.channelId, updated);
  return find(updated) ?? null;
}

// Issue・PR の領域を GitHub のラベルから読む。PR にラベルが無ければ、本文の Closes #番号 の Issue から。読めなければ「その他」
async function areaOf(cfg, ref) {
  const repo = `/repos/${ref.owner}/${ref.repo}`;
  const item = await github(cfg.github, 'GET', `${repo}/issues/${ref.number}`).catch(() => null); // PR も issues で読める
  const own = areaFromLabels(item?.labels);
  if (own || !item?.pull_request) return own || DEFAULT_AREA;
  for (const [, n] of String(item.body || '').matchAll(CLOSES)) {
    const issue = await github(cfg.github, 'GET', `${repo}/issues/${n}`).catch(() => null);
    const area = areaFromLabels(issue?.labels);
    if (area) return area;
  }
  return DEFAULT_AREA;
}

// thread 引数は、スレッド ID・Discord のスレッド URL・PR や Issue の URL のどれでもよい
async function resolveThread(cfg, ref) {
  if (!ref) throw new Error('thread を指定してね（スレッド ID、スレッドの URL、または PR・Issue の URL）');
  const s = String(ref).trim();
  const id = /^\d+$/.test(s) ? s : s.match(/discord(?:app)?\.com\/channels\/\d+\/(\d+)/)?.[1];
  if (id) return discord(cfg, 'GET', `/channels/${id}`);
  const t = await findThreadByUrl(cfg, s);
  if (!t) throw new Error(`${s} のスレッドが見つからない。先に request_review で依頼してね`);
  return t;
}

function mentionsFor(cfg, logins) {
  const all = logins.some((l) => l.toLowerCase() === 'all');
  const list = all ? Object.keys(cfg.members) : [...new Set(logins.map((l) => l.replace(/^@/, '').toLowerCase()))];
  const found = list.filter((l) => cfg.members[l]);
  const notFound = list.filter((l) => !cfg.members[l]);
  return { ids: [...new Set(found.map((l) => cfg.members[l]))], found, notFound };
}

const githubLogin = (cfg, discordId) => Object.entries(cfg.members).find(([, id]) => id === discordId)?.[0];

function toReply(cfg, m) {
  return {
    id: m.id,
    author: m.member?.nick || m.author.global_name || m.author.username,
    github: githubLogin(cfg, m.author.id) ?? null,
    time: m.timestamp,
    content: m.content,
    attachments: (m.attachments || []).map((a) => a.url),
  };
}

// スレッド名から、その件の Issue・PR の URL を作る（Discord を読まずに済む）
function urlFromName(cfg, name) {
  const pr = String(name).match(/^PR #(\d+)(\s|$)/);
  if (pr) return `https://github.com/${cfg.repo}/pull/${pr[1]}`;
  const issue = String(name).match(/^#(\d+)(\s|（|$)/);
  return issue ? `https://github.com/${cfg.repo}/issues/${issue[1]}` : null;
}

// ---------- 既読の印 ----------
// NEMU が読んだ人の投稿に 👀 を付ける。付いた投稿より前は読んだことにする。
// 既読が Discord に残るので、AI が last_id を覚えておかなくていいし、人にも「読んだ」と見える。

const SEEN = '👀';
const isHuman = (m) => !m.author.bot && (m.type === 0 || m.type === 19);
const seenByMe = (m) => (m.reactions || []).some((r) => r.me && r.emoji?.name === SEEN);
const UNREAD_PAGES = 5; // 未読を探すのは新しいほうから 500 件まで

// まだ読んでいない人の投稿（古い順）。新しいほうから読み、👀 の付いた人の投稿に当たったら止める
async function unreadIn(cfg, thread) {
  const unread = [];
  let before = '';
  for (let page = 0; page < UNREAD_PAGES; page++) {
    const batch = (await discord(cfg, 'GET', `/channels/${thread.id}/messages?limit=100${before}`)).slice().sort(byId).reverse();
    for (const m of batch) {
      if (!isHuman(m)) continue;
      if (seenByMe(m)) return unread.reverse();
      unread.push(m);
    }
    if (batch.length < 100) break;
    before = `&before=${batch.at(-1).id}`;
  }
  return unread.reverse();
}

// いちばん新しい人の投稿に 👀 を付ける（1回で済む）。付けられなくても読んだ結果は返す
async function markRead(cfg, thread, m) {
  try {
    await discord(cfg, 'PUT', `/channels/${thread.id}/messages/${m.id}/reactions/${encodeURIComponent(SEEN)}/@me`);
    return true;
  } catch (e) {
    console.log(`既読の印を付けられなかった：${e.message}`);
    return false;
  }
}

const INBOX_SCAN_LIMIT = 20; // スレッドを指定しないときに読むスレッドの数（Workers の外部リクエストの上限 50 に収める）

async function unarchive(cfg, thread) {
  if (thread.thread_metadata?.archived) await discord(cfg, 'PATCH', `/channels/${thread.id}`, { archived: false });
}

// ---------- マージした PR のお片づけ ----------
// PR がマージされたら、その PR についてネムが書いたほかのメッセージ（PR ができた・レビュー依頼・お試し版のリンクなど）を消し、
// マージの1行（✅）だけ残す（12/9 こうのすけ）。消すのはネム自身の投稿だけ。人の投稿と、人が返信したネムの投稿は残す。
// どの PR の話かは、本文の PR の URL か、お試し版（Releases の pr-<番号>）の URL で見分ける（どこにも記録しない）。
// 前の分を片づけるときは、スレッドにある PR を GitHub で確かめ、マージ済みのものだけ片づける。
// マージの1行が無い PR（Issue につながっていた前の PR）は、「PR ができた」の1行をマージの1行に書き換えて残す

const TIDY_PAGES = 3; // 新しいほうから 300 件まで探す
const TIDY_BUDGET = 35; // 片づけで使う問い合わせの数（Workers の1回あたりの外部リクエストは無料枠で50）。残りはもう一度呼べば続きをする
const BULK_DELETE_AGE = 13 * 24 * 60 * 60 * 1000; // まとめて消せるのは14日以内のメッセージだけ
const DISCORD_EPOCH = 1420070400000n;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// その PR を指す URL（PR そのもの、お試し版のダウンロード）
const prUrlPattern = (ref) =>
  new RegExp(`github\\.com/${escapeRe(ref.owner)}/${escapeRe(ref.repo)}/(?:pull/${ref.number}(?!\\d)|releases/download/pr-${ref.number}/)`, 'i');
const PR_URLS = /github\.com\/([^/\s]+)\/([^/\s]+)\/(?:pull\/(\d+)|releases\/download\/pr-(\d+)\/)/gi;
const isMergedLine = (content) => /^✅ \[PR #\d+\]/.test(content || '');

let me = null;
async function self(cfg) {
  me ??= await discord(cfg, 'GET', '/users/@me');
  return me;
}

const messageTime = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);

// スレッドの新しいほうのメッセージ（新しい順）
async function recentMessages(cfg, thread) {
  const all = [];
  let before = '';
  for (let page = 0; page < TIDY_PAGES; page++) {
    const batch = (await discord(cfg, 'GET', `/channels/${thread.id}/messages?limit=100${before}`)).slice().sort(byId).reverse();
    all.push(...batch);
    if (batch.length < 100) break;
    before = `&before=${batch.at(-1).id}`;
  }
  return all;
}

// ネムの投稿に出てくる PR（新しい順、重ならない）
function prRefsIn(messages) {
  const seen = new Map();
  for (const m of messages) {
    for (const [, owner, repo, a, b] of String(m.content || '').matchAll(PR_URLS)) {
      const ref = { owner, repo, kind: 'pr', number: Number(a || b) };
      const key = `${owner}/${repo}#${ref.number}`.toLowerCase();
      if (!seen.has(key)) seen.set(key, ref);
    }
  }
  return [...seen.values()];
}

// thread の中で、ref の PR（ref が無ければ、スレッドに出てくる PR 全部）を片づける。merged: true なら ref はマージ済みとして GitHub を読まない。
// 1件ずつ「確かめる → 書き換える → 消す」まで済ませてから次へ進むので、問い合わせの上限で止まっても、次に呼べば続きから進む。
// 古い PR から順に見る（古いほどマージ済みが多く、まだ開いている PR の確認に上限を使い切りにくい）
async function tidy(cfg, thread, { ref, merged = false } = {}) {
  const bot = await self(cfg);
  const all = await recentMessages(cfg, thread);
  let used = 2;
  let bulk = true; // まとめて消すのを断られたら、その回はもう試さない
  let opened = false;
  const open = async () => {
    if (!opened) {
      opened = true;
      used++;
      await unarchive(cfg, thread);
    }
  };
  const replied = new Set(all.filter((m) => m.author?.id !== bot.id).map((m) => m.message_reference?.message_id).filter(Boolean));
  const mine = all.filter((m) => m.author?.id === bot.id && m.id !== thread.id);
  const key = (r) => `${r.owner}/${r.repo}#${r.number}`.toLowerCase();
  const name = (r) => `${r.repo}#${r.number}`;
  // マージ済みなら PR（merged で渡されたものは true）、マージしていなければ false、上限で確かめられなければ null
  const state = new Map(ref && merged ? [[key(ref), true]] : []);
  const mergedPr = async (r) => {
    if (!state.has(key(r))) {
      if (used >= TIDY_BUDGET) return null;
      used++;
      const pr = await github(cfg.github, 'GET', `/repos/${r.owner}/${r.repo}/pulls/${r.number}`).catch(() => null);
      state.set(key(r), pr?.merged_at ? pr : false);
    }
    return state.get(key(r));
  };
  const refs = ref ? [ref] : prRefsIn(mine.filter((m) => !isMergedLine(m.content))).reverse();
  const out = { prs: [], not_merged: [], unchecked: [], converted: [], deleted: 0, kept_replied: 0, kept_open_pr: 0, remaining: 0 };
  const handled = new Set();
  for (const r of refs) {
    const pr = await mergedPr(r);
    if (pr === null) {
      out.unchecked.push(name(r));
      continue;
    }
    if (!pr) {
      out.not_merged.push(name(r));
      continue;
    }
    const pattern = prUrlPattern(r);
    const list = mine.filter((m) => pattern.test(m.content || ''));
    const hasMergedLine = list.some((m) => isMergedLine(m.content));
    const doomed = [];
    for (const m of list) {
      if (isMergedLine(m.content) || handled.has(m.id)) continue;
      handled.add(m.id);
      if (replied.has(m.id)) {
        out.kept_replied++;
        continue;
      }
      // ほかの PR の URL も入っていれば、その PR も全部マージ済みのときだけ消す（開いている PR のレビュー依頼などを消さない）
      let othersMerged = true;
      for (const o of prRefsIn([m]).filter((x) => key(x) !== key(r))) {
        const s = await mergedPr(o);
        if (s === null) handled.delete(m.id); // 確かめられなかったので、次に呼んだときにまた見る
        if (!s) {
          othersMerged = false;
          break;
        }
      }
      if (!othersMerged) {
        if (handled.has(m.id)) out.kept_open_pr++;
        else out.remaining++;
        continue;
      }
      doomed.push(m);
    }
    // マージの1行が無ければ、「PR ができた」の1行を書き換えて残す
    const first = !hasMergedLine && typeof pr === 'object' && doomed.find((m) => m.content.startsWith(`🔀 [PR #${r.number}]`));
    if (first && used < TIDY_BUDGET) {
      await open();
      used++;
      const issues = [...new Set([...String(pr.body || '').matchAll(CLOSES)].map((x) => Number(x[1])))];
      await discord(cfg, 'PATCH', `/channels/${thread.id}/messages/${first.id}`, { content: NEMU.prMerged(r.number, pr.html_url, pr.title, issues) });
      doomed.splice(doomed.indexOf(first), 1);
      out.converted.push(name(r));
    }
    if (doomed.length) out.prs.push(name(r));
    // ボットに「メッセージの管理」の権限があれば1回でまとめて消せる。無ければ1件ずつ（自分の投稿は権限なしで消せる）
    let left = doomed;
    const young = left.filter((m) => Date.now() - messageTime(m.id) < BULK_DELETE_AGE);
    if (bulk && young.length >= 2 && used < TIDY_BUDGET) {
      await open();
      used++;
      bulk = await discord(cfg, 'POST', `/channels/${thread.id}/messages/bulk-delete`, { messages: young.map((m) => m.id) }).then(
        () => true,
        () => false,
      );
      if (bulk) {
        out.deleted += young.length;
        left = left.filter((m) => !young.includes(m));
      }
    }
    for (const m of left) {
      if (used >= TIDY_BUDGET) {
        out.remaining++;
        continue;
      }
      await open();
      used++;
      await discord(cfg, 'DELETE', `/channels/${thread.id}/messages/${m.id}`);
      out.deleted++;
    }
  }
  return out;
}

// ---------- 道具 ----------

export function requestText({ ids, kind, title, url, message, from, summary }) {
  const head = kind === 'consult' ? NEMU.consult : NEMU.review;
  const ref = githubRef(url);
  const label = ref ? `${ref.kind === 'pr' ? 'PR ' : ''}#${ref.number}` : 'リンク';
  const name = ref ? String(title).replace(new RegExp(`^(PR )?#${ref.number}\\s*`), '') : title;
  const by = from ? `（${from}）` : '';
  return clip(
    [`${ids.map((id) => `<@${id}>`).join(' ')} ${head} [${label}](<${url}>) ${name}${by}`, ...(summary ? [summary.trim()] : []), message.trim()].join('\n'),
    2000,
  );
}

// PR のレビュー依頼では、PR を出した人と、つながっている Issue を立てた人も呼ぶ（#89）。
// Issue は、スレッド名の #番号・issue 引数・PR 本文の Closes #番号 から探す。返すのは Issue を立てた人、PR を出した人の順
const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi;
const MAX_ISSUES = 3; // Workers の外部リクエストの上限に収める

async function prPeople(cfg, ref, issueNumbers) {
  const repo = `/repos/${ref.owner}/${ref.repo}`;
  const pr = await github(cfg.github, 'GET', `${repo}/pulls/${ref.number}`);
  const numbers = new Set(issueNumbers);
  for (const m of String(pr.body || '').matchAll(CLOSES)) numbers.add(Number(m[1]));
  const issues = await Promise.all(
    [...numbers].slice(0, MAX_ISSUES).map((n) => github(cfg.github, 'GET', `${repo}/issues/${n}`).catch(() => null)),
  );
  const issueAuthors = issues.filter((i) => i && !i.pull_request).map((i) => i.user?.login);
  return [...issueAuthors, pr.user?.login].filter(Boolean);
}

const issueNumberOf = (x) => Number(String(x ?? '').match(/(\d+)\D*$/)?.[1]) || null;

// LLM の機能のファイル（digest.mjs など）に渡す、Discord を触る関数
const kit = { discord, channel, threads, createThread, say, post, unarchive, githubLogin, threadUrl, areaThreadOf: async (cfg, ref) => areaThread(cfg, await areaOf(cfg, ref)) };

const tools = {
  request_review: {
    description: (cfg) =>
      [
        '人の確認が要るとき（マージ前のレビュー、要相談の判断）に、Discord で本人をメンションしてレビュー依頼を送る。',
        'GitHub の PR・Issue なら、その領域（「領域:◯◯」ラベル。PR にラベルが無ければ Closes #番号 の Issue のラベル）のスレッドに書く。ほかの URL は、その URL のスレッドに書く（無ければ立てる）。',
        'PR のときは、to の人に加えて、つながっている Issue を立てた人と PR を出した人もメンションする（同じ人は1回だけ）。',
        '通知が多いと無視されるので、確認が本当に要るときだけ使う。小さな質問は PR・Issue のコメントで聞く。依頼文は短く（試し方と見てほしいことだけ）。',
        `呼べる人（GitHub のログイン名）: ${cfg ? Object.keys(cfg.members).join(', ') || '（未設定）' : '（未設定）'}。全員なら "all"。`,
      ].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'array', items: { type: 'string' }, description: '呼ぶ人の GitHub ログイン名。全員なら ["all"]' },
        title: { type: 'string', description: '何の確認か（例：ログイン画面）。GitHub 以外の URL で新しくスレッドを作るときは、その名前になる' },
        url: { type: 'string', description: 'PR か Issue の URL（ドキュメントなどの URL でもよい）' },
        issue: { type: 'string', description: 'PR が対応する Issue の番号か URL（任意）。その Issue を立てた人もメンションする' },
        area: { type: 'string', description: '書く領域（例：声）。省くと GitHub のラベルから決める' },
        message: { type: 'string', description: '試し方と見てほしいことを、短く。返事がほしい期限があれば書く' },
        kind: { type: 'string', enum: ['review', 'consult'], description: 'review = レビュー依頼（既定）、consult = 相談' },
        from: { type: 'string', description: '頼んでいる人（AI を動かしている人の名前など）' },
        summarize: { type: 'boolean', description: 'PR の差分を AI で3行に要約して添えるか（既定 false。PR の URL のときだけ）' },
      },
      required: ['to', 'title', 'url', 'message'],
    },
    async run(cfg, a) {
      const asked = mentionsFor(cfg, a.to || []);
      if (!asked.ids.length) throw new Error(`呼べる人がいない（${asked.notFound.join(', ') || '空'}）。呼べる人: ${Object.keys(cfg.members).join(', ')}`);
      const ref = githubRef(a.url);
      // 要約に失敗しても、依頼そのものは送る
      let summary = null;
      let summaryError;
      if (ref?.kind === 'pr' && cfg.llm && a.summarize === true) {
        summary = await summarizePr(cfg, ref).catch((e) => ((summaryError = e.message), null));
      }
      const ch = await channel(cfg);
      let thread = a.area ? await areaThread(cfg, a.area) : await findThreadByUrl(cfg, a.url);
      // PR なら Issue を立てた人と PR を出した人も呼ぶ。GitHub が読めなくても、to の人への依頼は送る
      let people = [];
      let peopleError;
      if (ref?.kind === 'pr') {
        people = await prPeople(cfg, ref, [issueNumberOf(a.issue)].filter(Boolean)).catch((e) => ((peopleError = e.message), []));
      }
      const { ids, found, notFound } = mentionsFor(cfg, [...(a.to || []), ...people]);
      const content = requestText({ ids, kind: a.kind, title: a.title, url: a.url, message: a.message, from: a.from, summary });
      const allowed_mentions = { users: ids };
      let created = false;
      if (thread) {
        await post(cfg, thread, content, allowed_mentions);
      } else {
        thread = await createThread(cfg, a.title, { content, allowed_mentions });
        created = true;
      }
      return {
        thread_id: thread.id,
        thread_url: threadUrl(ch.guild_id, thread.id),
        created,
        mentioned: found,
        not_found: notFound,
        summary,
        ...(summaryError ? { summary_error: summaryError } : {}),
        ...(peopleError ? { mention_error: `Issue を立てた人・PR を出した人を GitHub から読めなかった：${peopleError}` } : {}),
        next: '返事は inbox（PR・Issue の URL を渡す）で読む。',
      };
    },
  },

  read_replies: {
    description: () =>
      'スレッドの人の返信を、はじめから全部古い順に読む（ボット自身の投稿は除く）。経緯を全部知りたいときに使う。ふだんの確認は inbox（まだ読んでいない返信だけ）を使う。' +
      'after に前回の last_id を渡すと、その後の返信だけ返す。読んだら、いちばん新しい返信に 👀 を付けて既読にする（mark_read: false で付けない）。',
    inputSchema: {
      type: 'object',
      properties: {
        thread: { type: 'string', description: 'スレッド ID、スレッドの URL、または PR・Issue の URL' },
        after: { type: 'string', description: 'この ID より後の返信だけ読む（前回の last_id）' },
        mark_read: { type: 'boolean', description: '読んだ返信に 👀 を付けて既読にするか（既定 true）' },
      },
      required: ['thread'],
    },
    async run(cfg, a) {
      const thread = await resolveThread(cfg, a.thread);
      const all = [];
      let after = a.after || '0';
      for (;;) {
        const batch = await discord(cfg, 'GET', `/channels/${thread.id}/messages?after=${after}&limit=100`);
        all.push(...batch);
        if (batch.length < 100) break;
        after = batch.slice().sort(byId).at(-1).id;
      }
      all.sort(byId);
      const human = all.filter(isHuman);
      const newest = human.at(-1);
      if (newest && a.mark_read !== false && !seenByMe(newest)) await markRead(cfg, thread, newest);
      return {
        thread_id: thread.id,
        name: thread.name,
        closed: Boolean(thread.thread_metadata?.archived),
        replies: human.map((m) => toReply(cfg, m)),
        last_id: all.at(-1)?.id ?? a.after ?? null,
      };
    },
  },

  inbox: {
    description: () =>
      'まだ読んでいない人の返信だけを読む。作業を始めるときは、着手している Issue か PR の URL を thread に渡す（その領域のスレッドを読む。ほかの領域は読まない）。' +
      '読んだら、いちばん新しい返信に 👀 を付けて既読にするので、次に呼ぶとその後の返信だけが返る。人にも AI が読んだことが見える。' +
      `thread を省くと、返信のある開いたスレッドを新しい順に ${INBOX_SCAN_LIMIT} 本まで見る（残りは skipped に出る）。`,
    inputSchema: {
      type: 'object',
      properties: {
        thread: { type: 'string', description: '着手している Issue・PR の URL（スレッド ID・スレッドの URL でもよい）。省くと開いたスレッドを広く見る' },
        mark_read: { type: 'boolean', description: '読んだ返信に 👀 を付けて既読にするか（既定 true）。false なら覗くだけ' },
      },
    },
    async run(cfg, a) {
      const ch = await channel(cfg);
      let targets;
      let skipped = [];
      if (a.thread) {
        targets = [await resolveThread(cfg, a.thread)];
        // 12/7 までの Issue・PR ごとのスレッド（「#12 タイトル」「PR #13 タイトル」）が残っていれば、そこも読む
        const ref = githubRef(a.thread);
        const old = ref && (await threads(cfg)).find((t) => legacyNameMatches(t.name, ref));
        if (old && old.id !== targets[0].id) targets.push(old);
      } else {
        // 最初の投稿のあとに何も無いスレッド（message_count が 0）は読まない
        const open = (await threads(cfg))
          .filter((t) => !t.thread_metadata?.archived && t.message_count !== 0 && t.last_message_id !== t.id)
          .sort((x, y) => (BigInt(y.last_message_id || y.id) > BigInt(x.last_message_id || x.id) ? 1 : -1));
        targets = open.slice(0, INBOX_SCAN_LIMIT);
        skipped = open.slice(INBOX_SCAN_LIMIT).map((t) => t.name);
      }
      const out = [];
      for (const t of targets) {
        const unread = await unreadIn(cfg, t);
        if (!unread.length) continue;
        const marked = a.mark_read === false ? false : await markRead(cfg, t, unread.at(-1));
        out.push({
          thread_id: t.id,
          name: t.name,
          thread_url: threadUrl(ch.guild_id, t.id),
          url: urlFromName(cfg, t.name),
          unread: unread.map((m) => toReply(cfg, m)),
          marked_read: marked,
        });
      }
      return {
        threads: out,
        ...(skipped.length ? { skipped, next: 'skipped のスレッドは、thread に URL を渡して1本ずつ読む' } : {}),
      };
    },
  },

  post_to_thread: {
    description: () =>
      'スレッドに書く（質問への答え、直したことの報告など）。mention を付けるとその人に通知が行く。thread に PR・Issue の URL を渡すと、その領域のスレッドに、先頭にその PR・Issue のリンクを付けて書く（本文に URL があれば付けない）。',
    inputSchema: {
      type: 'object',
      properties: {
        thread: { type: 'string', description: 'スレッド ID、スレッドの URL、または PR・Issue の URL' },
        message: { type: 'string', description: '書く内容' },
        mention: { type: 'array', items: { type: 'string' }, description: '通知したい人の GitHub ログイン名（任意）' },
      },
      required: ['thread', 'message'],
    },
    async run(cfg, a) {
      const thread = await resolveThread(cfg, a.thread);
      const { ids, notFound } = mentionsFor(cfg, a.mention || []);
      await unarchive(cfg, thread);
      // 領域のスレッドはほかの件と共有なので、PR・Issue の URL で書くときは、どの件か分かるよう先頭にリンクを付ける（本文にもうあれば付けない）。
      // マージしたときに、この PR のメッセージとして見分けて消せるようにもなる
      const ref = githubRef(a.thread);
      const own = ref?.kind === 'pr' ? prUrlPattern(ref) : ref && new RegExp(`github\\.com/${escapeRe(ref.owner)}/${escapeRe(ref.repo)}/issues/${ref.number}(?!\\d)`, 'i');
      const link = ref && !own.test(a.message) ? `[${ref.kind === 'pr' ? 'PR ' : ''}#${ref.number}](<${a.thread.trim()}>)` : '';
      const content = clip([ids.map((id) => `<@${id}>`).join(' '), link, a.message.trim()].filter(Boolean).join(' '), 2000);
      const msg = await discord(cfg, 'POST', `/channels/${thread.id}/messages`, { content, allowed_mentions: { users: ids } });
      return { thread_id: thread.id, message_id: msg.id, not_found: notFound };
    },
  },

  close_review: {
    description: () =>
      'レビュー依頼スレッドを閉じる（相談が決まったなど）。閉じる前に一言書ける。PR・Issue の URL を渡したときは、領域のスレッドはほかの件と共有なので閉じずに一言だけ書く。',
    inputSchema: {
      type: 'object',
      properties: {
        thread: { type: 'string', description: 'スレッド ID、スレッドの URL、または PR・Issue の URL' },
        message: { type: 'string', description: '閉じる前に書く一言（例：決まったので閉じるね）' },
      },
      required: ['thread'],
    },
    async run(cfg, a) {
      const thread = await resolveThread(cfg, a.thread);
      if (a.message) await post(cfg, thread, a.message);
      if (githubRef(a.thread)) return { thread_id: thread.id, closed: false, note: '領域のスレッドは閉じない' };
      await unarchive(cfg, thread);
      await discord(cfg, 'PATCH', `/channels/${thread.id}`, { archived: true });
      return { thread_id: thread.id, closed: true };
    },
  },

  sync_issue: {
    description: () =>
      'Issue の動きを、その領域のスレッドに1行で書く（作られた・担当が付いた・閉じた・開き直された・領域が変わった）。それ以外の action では何も書かない。ふだんは GitHub Actions が呼ぶ。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Issue の URL' },
        title: { type: 'string', description: 'Issue のタイトル' },
        state: { type: 'string', enum: ['open', 'closed'], description: 'Issue の状態' },
        author: { type: 'string', description: 'Issue を作った人の GitHub ログイン名' },
        action: { type: 'string', description: 'GitHub のイベントの action（opened・assigned・closed・reopened・moved。moved は領域ラベルが付け替わったとき）' },
        area: { type: 'string', description: '領域（「領域:◯◯」ラベルの◯◯）。省くと「その他」' },
        assignee: { type: 'string', description: 'action が assigned のとき、付いた担当の GitHub ログイン名' },
        reason: { type: 'string', description: '閉じた理由（GitHub の state_reason：completed・not_planned・duplicate）' },
      },
      required: ['url', 'title', 'state'],
    },
    async run(cfg, a) {
      const ref = githubRef(a.url);
      if (ref?.kind !== 'issue') throw new Error(`Issue の URL ではない: ${a.url}`);
      const n = ref.number;
      const dropped = a.reason === 'not_planned' || a.reason === 'duplicate';
      const line = {
        opened: () => NEMU.issueOpened(n, a.url, a.title, a.author),
        assigned: () => a.state === 'open' && a.assignee && NEMU.issueAssigned(n, a.url, a.title, a.assignee),
        closed: () => (dropped ? NEMU.issueDropped : NEMU.issueDone)(n, a.url, a.title),
        reopened: () => NEMU.issueReopened(n, a.url, a.title),
        moved: () => a.state === 'open' && NEMU.issueMoved(n, a.url, a.title),
      }[a.action]?.();
      if (!line) return { thread_id: null, action: 'none' };
      const ch = await channel(cfg);
      const thread = await areaThread(cfg, a.area);
      await post(cfg, thread, line);
      return { thread_id: thread.id, thread_url: threadUrl(ch.guild_id, thread.id), area: areaName(a.area), action: a.action };
    },
  },

  link_pr: {
    description: () =>
      'PR の動きを、その領域のスレッドに1行で書く（PR ができた、マージされた）。マージされたら、その PR についてネムが書いたほかのメッセージを消して、マージの1行だけ残す。ふだんは GitHub Actions が呼ぶ。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'PR の URL' },
        title: { type: 'string', description: 'PR のタイトル' },
        author: { type: 'string', description: 'PR を作った人の GitHub ログイン名' },
        issues: { type: 'array', items: { type: 'string' }, description: 'つながる Issue の番号か URL（本文の Closes #番号 など）' },
        area: { type: 'string', description: '領域（PR か、つながる Issue の「領域:◯◯」ラベル）。省くと GitHub のラベルから決める' },
        action: { type: 'string', description: 'opened（既定）か closed' },
        merged: { type: 'boolean', description: 'action が closed のとき、マージされたか' },
      },
      required: ['url'],
    },
    async run(cfg, a) {
      const ref = githubRef(a.url);
      if (ref?.kind !== 'pr') throw new Error(`PR の URL ではない: ${a.url}`);
      const issues = [...new Set((a.issues || []).map(issueNumberOf).filter(Boolean))];
      const action = a.action || 'opened';
      const merged = action === 'closed' && a.merged === true;
      const line =
        action === 'opened' ? NEMU.prOpened(ref.number, a.url, a.title || '', a.author, issues) : merged ? NEMU.prMerged(ref.number, a.url, a.title || '', issues) : null;
      if (!line) return { thread_id: null, action: 'none' };
      const ch = await channel(cfg);
      const thread = await areaThread(cfg, a.area || (await areaOf(cfg, ref)));
      await post(cfg, thread, line);
      // マージしたら、その PR のほかのメッセージを消す。消せなくても、マージの1行は書いたので成功にする
      const tidied = merged ? await tidy(cfg, thread, { ref, merged: true }).catch((e) => ({ error: e.message })) : undefined;
      return { thread_id: thread.id, thread_url: threadUrl(ch.guild_id, thread.id), action, ...(tidied ? { tidy: tidied } : {}) };
    },
  },

  tidy_pr: {
    description: () =>
      'マージ済みの PR について、ネムが領域のスレッドに書いたメッセージ（PR ができた・レビュー依頼・お試し版のリンクなど）を消し、マージの1行（✅）だけ残す。' +
      'マージの1行が無い前の PR は、「PR ができた」の1行をマージの1行に書き換える。人の投稿と、人が返信したメッセージは残す。マージしていない PR は触らない。' +
      'マージすると link_pr が自動でするので、ふだんは要らない。前の分を片づけるときに使う：url を省いて area を渡すと、その領域のスレッドに出てくる PR を全部確かめて片づける。' +
      '1回で終わらなかったら（remaining か unchecked が残る）、同じ引数でもう一度呼ぶ。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'マージ済みの PR の URL（省くと area のスレッドの PR 全部）' },
        area: { type: 'string', description: '領域（例：声、その他）。url があって area を省くと GitHub のラベルから決める' },
      },
    },
    async run(cfg, a) {
      const ref = a.url ? githubRef(a.url) : null;
      if (a.url && ref?.kind !== 'pr') throw new Error(`PR の URL ではない: ${a.url}`);
      if (!ref && !a.area) throw new Error('url（PR の URL）か area（領域の名前）を渡してね');
      const name = areaName(a.area || (await areaOf(cfg, ref)));
      const thread = (await threads(cfg)).find((t) => t.name === name);
      if (!thread) throw new Error(`領域「${name}」のスレッドが無い`);
      const out = await tidy(cfg, thread, { ref });
      if (ref && out.not_merged.length) throw new Error(`PR #${ref.number} はまだマージされていない（か、GitHub で読めない）。マージされた PR だけ片づける`);
      return { thread_id: thread.id, area: name, ...out, ...(out.remaining || out.unchecked.length ? { next: '同じ引数でもう一度呼ぶと続きをする' } : {}) };
    },
  },

  post_digest: {
    description: () =>
      'チーム全体へのお知らせ（朝夕のダイジェスト、放置ブランチ・Issue の見回り結果など）を Discord のダイジェストの場所に書く。' +
      '文は呼ぶ側が作る（NEMU は AI を使わず、そのまま書く）。PR・Issue を並べるのではなく、何が進んだか・だれが何をすれば進むかを要点でまとめる。' +
      '文の中の #12 は GitHub へのリンクに、@GitHubログイン名 は Discord の名前になる（通知はしない）。2000文字まで。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '見出し（例：11/28 朝のダイジェスト）' },
        content: { type: 'string', description: '書く文（Markdown、2000文字まで）' },
      },
      required: ['content'],
    },
    run: (cfg, a) => postDigest(cfg, kit, a),
  },

  split_issue: {
    description: () =>
      '大きい Issue を、1 PR で終わる大きさのサブタスクに分ける案を AI が作る（見積もり・順番・担当候補つき）。提案だけで、サブ Issue は作らない。' +
      'Issue の Discord スレッドにネムが一言書く。GITHUB_TOKEN が無ければ comment_url が null なので、返ってきた comment を呼んだ側が Issue にコメントする。' +
      'ふだんは「分解」ラベルで GitHub Actions が呼ぶ。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Issue の URL' },
        title: { type: 'string', description: 'Issue のタイトル（無ければ GitHub から読む）' },
        body: { type: 'string', description: 'Issue の本文（無ければ GitHub から読む）' },
        team: { type: 'object', description: 'チームの状況（開いている Issue と担当、最近の PR と作った人など）。担当候補を選ぶのに使う' },
      },
      required: ['url'],
    },
    run: (cfg, a) => splitIssue(cfg, kit, a),
  },

  list_reviews: {
    description: () =>
      '開いているスレッドの一覧。どの PR・Issue の件か（url、スレッド名から作る）と、最後の投稿の ID を返す。返信を読むには inbox を使う。',
    inputSchema: { type: 'object', properties: {} },
    async run(cfg) {
      const ch = await channel(cfg);
      const open = (await threads(cfg)).filter((t) => !t.thread_metadata?.archived);
      return {
        reviews: open.map((t) => ({
          thread_id: t.id,
          name: t.name,
          thread_url: threadUrl(ch.guild_id, t.id),
          url: urlFromName(cfg, t.name),
          last_message_id: t.last_message_id ?? null,
        })),
      };
    },
  },
};

// ---------- MCP（JSON-RPC 2.0） ----------

const READ_ONLY = new Set(['list_reviews']); // read_replies と inbox は既読の印（👀）を付ける

const INSTRUCTIONS =
  '人の確認が要るときに、Discord でその人に直接知らせて、返事を受け取るための道具。' +
  'Discord のスレッドは「領域:◯◯」ラベルごとに1本あり、Issue・PR の動き（1行ずつ）とレビュー依頼がその領域のスレッドに集まる。' +
  'マージ前のレビューや「要相談」の判断のように、人が見ないと先に進めないときだけ request_review を使う。' +
  '作業を始めるときは、着手している Issue か PR の URL を inbox に渡して、その領域のスレッドのまだ読んでいない返信だけを確かめる。' +
  '感想は Issue にするか PR で直す。';

export async function handle(msg, env) {
  const { id, method, params } = msg;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (id === undefined) return null; // 通知には返事をしない
  if (method === 'initialize') {
    return ok({
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'review-bot', version: '0.1.0' },
      instructions: INSTRUCTIONS,
    });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') {
    let cfg = null;
    try {
      cfg = loadConfig(env);
    } catch {}
    // annotations：読むだけの道具を知らせる（ChatGPT などが確認を挟むかどうかの手がかりにする）
    return ok({
      tools: Object.entries(tools).map(([name, t]) => ({
        name,
        description: t.description(cfg),
        inputSchema: t.inputSchema,
        annotations: { readOnlyHint: READ_ONLY.has(name), destructiveHint: false, openWorldHint: true },
      })),
    });
  }
  if (method === 'tools/call') {
    const tool = tools[params?.name];
    if (!tool) return fail(-32602, `知らない道具: ${params?.name}`);
    try {
      const result = await tool.run(loadConfig(env), params.arguments || {});
      return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
    } catch (e) {
      return ok({ content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return fail(-32601, `知らないメソッド: ${method}`);
}
