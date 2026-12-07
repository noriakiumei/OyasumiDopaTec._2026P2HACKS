// 偽の Discord を立てて、MCP サーバーを stdio で動かして確かめる。
// node --test tools/review-bot/server.test.mjs

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

import { GUILD, FORUM_ID, BOT, channels, sent, messages, requests, addMessage, discord } from './fake-discord.mjs';
import { githubApi, ghRoutes, ghRequests, listen } from './fake-apis.mjs';

// ---------- MCP サーバーを動かす ----------

let proc;
let lines;
let rpcId = 0;
const waiting = new Map();

function start(extraEnv) {
  const p = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { PATH: process.env.PATH, ...extraEnv },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const rl = createInterface({ input: p.stdout });
  rl.on('line', (l) => {
    const msg = JSON.parse(l);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  return p;
}

function rpc(p, method, params) {
  const id = ++rpcId;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

async function call(name, args, p = proc) {
  const res = await rpc(p, 'tools/call', { name, arguments: args });
  const text = res.result.content[0].text;
  return res.result.isError ? { error: text } : JSON.parse(text);
}

before(async () => {
  await new Promise((r) => discord.listen(0, r));
  proc = start({
    DISCORD_API_URL: `http://127.0.0.1:${discord.address().port}/api`,
    DISCORD_BOT_TOKEN: 'test-token',
    DISCORD_REVIEW_CHANNEL_ID: FORUM_ID,
    DISCORD_MEMBERS: JSON.stringify({ iuti: '111', NoriakiUmei: '222' }),
    GITHUB_API_URL: await listen(githubApi), // 偽の GitHub に無い PR は 404 になる（本物は読まない）
  });
});

after(() => {
  proc.kill();
  discord.close();
  githubApi.close();
});

// ---------- テスト ----------

const PR = 'https://github.com/noriakiumei/oyasumidopatec._2026p2hacks/pull/99';

test('initialize と道具の一覧', async () => {
  const init = await rpc(proc, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'review-bot');
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const list = await rpc(proc, 'tools/list', {});
  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['request_review', 'read_replies', 'inbox', 'post_to_thread', 'close_review', 'sync_issue', 'link_pr', 'post_digest', 'split_issue', 'list_reviews']);
  assert.match(list.result.tools[0].description, /iuti, noriakiumei/);
});

let threadId;

const REPO = 'https://github.com/noriakiumei/oyasumidopatec._2026p2hacks';
const API = '/repos/noriakiumei/oyasumidopatec._2026p2hacks';
async function discord_createLegacy(name) {
  const id = String(70000 + channels.size);
  channels.set(id, { id, type: 11, guild_id: GUILD, parent_id: FORUM_ID, name, applied_tags: [], thread_metadata: { archived: false } });
  return id;
}
const named = (name) => [...channels.values()].filter((c) => c.thread_metadata && c.name === name);

test('PR のレビューを頼むと、その領域のスレッドにメンション付きで短く書く（ラベルが読めなければ「その他」）', async () => {
  const r = await call('request_review', { to: ['iuti'], title: 'PR #99 ログイン画面', url: PR, message: '試し方：…\n見てほしいこと：…', from: 'chico' });
  assert.equal(r.created, false);
  assert.deepEqual(r.mentioned, ['iuti']);
  assert.equal(r.thread_url, `https://discord.com/channels/${GUILD}/${r.thread_id}`);
  threadId = r.thread_id;
  assert.equal(channels.get(threadId).name, 'その他');
  assert.match(messages.get(threadId)[0].content, /領域「その他」/); // 最初のメッセージ
  const last = sent.at(-1);
  assert.equal(last.content, `<@111> レビューおねがい⚡ [PR #99](<${PR}>) ログイン画面（chico）\n試し方：…\n見てほしいこと：…`);
  assert.deepEqual(last.allowed_mentions, { users: ['111'] });
});

test('同じ領域なら同じスレッドに書く（大文字のログイン名でも呼べる）', async () => {
  const r = await call('request_review', { to: ['@NoriakiUmei'], title: 'ログイン画面', url: PR, message: '直したので見てほしい' });
  assert.equal(r.thread_id, threadId);
  assert.match(sent.at(-1).content, /^<@222> /);
  assert.equal(named('その他').length, 1);
});

test('人の返信だけを読めて、after で続きだけ読める', async () => {
  addMessage(threadId, { id: '111', username: 'chico', global_name: 'ちこ' }, { content: 'ボタンが小さいかも' });
  const r = await call('read_replies', { thread: PR });
  assert.equal(r.replies.length, 1);
  assert.equal(r.replies[0].content, 'ボタンが小さいかも');
  assert.equal(r.replies[0].author, 'ちこ');
  assert.equal(r.replies[0].github, 'iuti');
  const again = await call('read_replies', { thread: threadId, after: r.last_id });
  assert.equal(again.replies.length, 0);
  assert.equal(again.last_id, r.last_id);
  const seen = messages.get(threadId).find((m) => m.content === 'ボタンが小さいかも');
  assert.deepEqual(seen.reactions.map((x) => x.emoji.name), ['👀']);
  assert.deepEqual((await call('inbox', { thread: PR })).threads, []);
});

test('inbox は未読の人の返信だけを返し、読んだら既読になる', async () => {
  const ume = { id: '222', username: 'ume' };
  addMessage(threadId, ume, { content: '色も変えたい' });
  addMessage(threadId, BOT, { content: 'ボットの投稿は返らない' });
  addMessage(threadId, ume, { content: '文字も大きく' });
  const peek = await call('inbox', { thread: PR, mark_read: false });
  assert.deepEqual(peek.threads[0].unread.map((m) => m.content), ['色も変えたい', '文字も大きく']);
  assert.equal(peek.threads[0].marked_read, false);
  const r = await call('inbox', { thread: PR });
  assert.deepEqual(r.threads[0].unread.map((m) => m.content), ['色も変えたい', '文字も大きく']);
  assert.equal(r.threads[0].unread[0].github, 'noriakiumei');
  assert.equal(r.threads[0].marked_read, true);
  assert.equal(r.threads[0].name, 'その他');
  assert.equal(messages.get(threadId).filter((m) => m.reactions?.length).length, 2);
  assert.deepEqual((await call('inbox', { thread: PR })).threads, []);
  addMessage(threadId, ume, { content: 'あと1つ' });
  const next = await call('inbox', {}); // スレッドを省くと、開いたスレッドを広く見る
  assert.deepEqual(next.threads.map((t) => [t.thread_id, t.unread.map((m) => m.content)]), [[threadId, ['あと1つ']]]);
});

test('スレッドに書ける（スレッドの URL でも指定できる）', async () => {
  const r = await call('post_to_thread', { thread: `https://discord.com/channels/${GUILD}/${threadId}`, message: '大きくしたよ', mention: ['iuti'] });
  assert.equal(r.thread_id, threadId);
  assert.equal(sent.at(-1).content, '<@111> 大きくしたよ');
});

test('PR の URL で close_review しても、領域のスレッドは閉じずに一言だけ書く。スレッド ID なら閉じる', async () => {
  const c = await call('close_review', { thread: PR, message: 'マージされたよ' });
  assert.equal(c.closed, false);
  assert.equal(channels.get(threadId).thread_metadata.archived, false);
  assert.equal(sent.at(-1).content, 'マージされたよ');
  assert.equal((await call('list_reviews', {})).reviews.length, 1);
  assert.equal((await call('close_review', { thread: threadId })).closed, true);
  assert.equal((await call('list_reviews', {})).reviews.length, 0);
  // 閉じたスレッドにも、また頼めば開いて書く
  const r = await call('request_review', { to: ['all'], title: 'PR #99', url: PR, message: 'もう一度' });
  assert.equal(r.thread_id, threadId);
  assert.deepEqual(r.mentioned.sort(), ['iuti', 'noriakiumei']);
  assert.equal(channels.get(threadId).thread_metadata.archived, false);
});

test('GitHub 以外の URL は、その URL のスレッドを立て、次からはそこに書く', async () => {
  const DOC = 'https://docs.example.com/d/1';
  const a = await call('request_review', { to: ['iuti'], title: '企画書', url: DOC, message: '読んでね' });
  assert.equal(a.created, true);
  assert.equal(channels.get(a.thread_id).name, '企画書');
  const b = await call('request_review', { to: ['iuti'], title: '企画書', url: DOC, message: '直したよ' });
  assert.equal(b.created, false);
  assert.equal(b.thread_id, a.thread_id);
  // 前だけ同じ URL は別もの
  const c = await call('request_review', { to: ['iuti'], title: '別の資料', url: `${DOC}0`, message: 'm' });
  assert.equal(c.created, true);
});

test('inbox に Issue・PR の URL を渡すと、前の Issue ごとのスレッドが残っていればそこも読む', async () => {
  const t = await discord_createLegacy('#113 用語を決める（PR #120）');
  addMessage(t, { id: '222', username: 'ume' }, { content: '「手」はやめよう' });
  const r = await call('inbox', { thread: `${REPO}/pull/120`, mark_read: false });
  assert.deepEqual(r.threads.map((x) => x.name), ['#113 用語を決める（PR #120）']);
  assert.match(r.threads[0].url, /\/issues\/113$/);
  const i = await call('inbox', { thread: `${REPO}/issues/113` });
  assert.equal(i.threads[0].unread[0].content, '「手」はやめよう');
  assert.deepEqual((await call('inbox', { thread: `${REPO}/issues/11` })).threads, []); // 「#113」は「#11」ではない
});

test('知らない人だけを呼ぶとエラーになり、何も送らない', async () => {
  const before = sent.length;
  const r = await call('request_review', { to: ['someone'], title: 't', url: 'https://example.com/x', message: 'm' });
  assert.match(r.error, /呼べる人がいない/);
  assert.equal(sent.length, before);
});

test('Issue の動きは、その領域のスレッドに1行ずつ、メンションなしで書く', async () => {
  const issue = (n, more) => call('sync_issue', { url: `${REPO}/issues/${n}`, title: 'ガチャ画面', state: 'open', area: '声', ...more });
  const r = await issue(20, { action: 'opened', author: 'iuti' });
  const voice = r.thread_id;
  assert.equal(channels.get(voice).name, '声');
  assert.equal(r.area, '声');
  assert.equal(sent.at(-1).content, `🆕 [#20](<${REPO}/issues/20>) ガチャ画面（iuti）`);
  assert.deepEqual(sent.at(-1).allowed_mentions, { parse: [] });
  // 書かない動き
  const before = sent.length;
  for (const action of ['edited', 'labeled', 'unassigned']) assert.equal((await issue(20, { action })).action, 'none');
  assert.equal(sent.length, before);
  await issue(20, { action: 'assigned', assignee: 'noriakiumei' });
  assert.equal(sent.at(-1).content, `🔨 [#20](<${REPO}/issues/20>) ガチャ画面 → noriakiumei`);
  await issue(20, { action: 'closed', state: 'closed', reason: 'completed' });
  assert.equal(sent.at(-1).content, `✅ [#20](<${REPO}/issues/20>) ガチャ画面`);
  await issue(20, { action: 'reopened' });
  assert.match(sent.at(-1).content, /^🔁 /);
  await issue(20, { action: 'closed', state: 'closed', reason: 'not_planned' });
  assert.match(sent.at(-1).content, /（やらない）$/);
  // 領域が変わったら、新しい領域のスレッドに書く。ラベルが無ければ「その他」
  const moved = await issue(21, { action: 'moved', area: '領域:UI' });
  assert.equal(channels.get(moved.thread_id).name, 'UI');
  assert.match(sent.at(-1).content, /（ここに移動）$/);
  assert.equal((await issue(22, { action: 'opened', area: undefined })).thread_id, threadId);
  assert.equal(named('声').length, 1);
  assert.match((await call('sync_issue', { url: PR, title: 't', state: 'open', action: 'opened' })).error, /Issue の URL ではない/);
});

test('領域のスレッドには、どの領域にも同じ「領域」タグが付く（無ければ1つだけ足す。人のタグは残す）', async () => {
  const forum = channels.get(FORUM_ID);
  forum.available_tags = [...(forum.available_tags || []), { id: '60', name: 'バグ', moderated: false, emoji_id: null, emoji_name: null }];
  const tagName = (id) => channels.get(FORUM_ID).available_tags.find((t) => t.id === id)?.name;
  const r = await call('sync_issue', { url: `${REPO}/issues/50`, title: 'BGM', state: 'open', action: 'opened', area: '発表' });
  assert.deepEqual(channels.get(r.thread_id).applied_tags.map(tagName), ['領域']);
  assert.ok(channels.get(FORUM_ID).available_tags.some((t) => t.name === 'バグ'));
  // タグの無いまま閉じていた領域のスレッドにも、開いて付ける
  const t = channels.get(threadId); // 「その他」
  t.applied_tags = ['60'];
  t.thread_metadata.archived = true;
  await call('sync_issue', { url: `${REPO}/issues/51`, title: 'x', state: 'open', action: 'opened' });
  assert.deepEqual(t.applied_tags.map(tagName), ['領域', 'バグ']);
  assert.equal(channels.get(FORUM_ID).available_tags.filter((x) => x.name === '領域').length, 1);
  assert.ok(!channels.get(FORUM_ID).available_tags.some((x) => x.name === '発表' || x.name === 'その他'));
  const before = requests.length;
  await call('sync_issue', { url: `${REPO}/issues/52`, title: 'y', state: 'open', action: 'opened' });
  assert.ok(!requests.slice(before).some((x) => x === `PATCH /channels/${threadId}`)); // 付いていれば触らない
});

test('PR ができたら領域のスレッドに1行。領域はラベル、無ければ Closes の Issue のラベルから読む', async () => {
  ghRoutes.set(`GET ${API}/issues/30`, () => ({ labels: [{ name: '領域:声' }], user: { login: 'iuti' } }));
  ghRoutes.set(`GET ${API}/issues/31`, () => ({ labels: [], body: 'Closes #30', pull_request: {} }));
  const r = await call('link_pr', { url: `${REPO}/pull/31`, title: '声をつなぐ', author: 'iuti', issues: ['30'] });
  assert.equal(channels.get(r.thread_id).name, '声');
  assert.equal(sent.at(-1).content, `🔀 [PR #31](<${REPO}/pull/31>) 声をつなぐ（iuti） → #30`);
  // area を渡せば GitHub を読まない
  const n = ghRequests.length;
  await call('link_pr', { url: `${REPO}/pull/32`, title: 'UI', area: 'UI', issues: [] });
  assert.equal(ghRequests.length, n);
  // Issue につながった PR のマージは書かない（Issue が閉じたときに書く）。つながっていない PR だけ書く
  const before = sent.length;
  assert.equal((await call('link_pr', { url: `${REPO}/pull/31`, area: '声', issues: ['30'], action: 'closed', merged: true })).action, 'none');
  assert.equal((await call('link_pr', { url: `${REPO}/pull/32`, area: 'UI', action: 'closed', merged: false })).action, 'none');
  assert.equal(sent.length, before);
  await call('link_pr', { url: `${REPO}/pull/32`, title: 'UI', area: 'UI', action: 'closed', merged: true });
  assert.equal(sent.at(-1).content, `✅ [PR #32](<${REPO}/pull/32>) UI`);
});

test('PR のレビュー依頼は、Issue を立てた人と PR を出した人もメンションする（同じ人は1回）', async () => {
  const pr = (n, login, body) => ghRoutes.set(`GET ${API}/pulls/${n}`, () => ({ title: 't', body, user: { login } }));
  const issue = (n, login) => ghRoutes.set(`GET ${API}/issues/${n}`, () => ({ title: 't', user: { login } }));
  issue(40, 'NoriakiUmei');
  // issue 引数から Issue を探す。PR を出した人は to と同じなので1回だけ
  pr(41, 'iuti', '本文に Closes は無い');
  let r = await call('request_review', { to: ['iuti'], title: 'ガチャ', url: `${REPO}/pull/41`, issue: '40', message: '見てね' });
  assert.deepEqual(r.mentioned, ['iuti', 'noriakiumei']);
  assert.equal(r.mention_error, undefined);
  assert.match(sent.at(-1).content, /^<@111> <@222> レビューおねがい⚡/);
  assert.deepEqual(sent.at(-1).allowed_mentions, { users: ['111', '222'] });
  // 本文の Closes #番号 からも探す。知らない人（ボットなど）は not_found に出る
  pr(44, 'dependabot', 'Closes #40');
  r = await call('request_review', { to: ['iuti'], title: 'ライブラリ更新', url: `${REPO}/pull/44`, message: 'm' });
  assert.deepEqual(r.mentioned, ['iuti', 'noriakiumei']);
  assert.deepEqual(r.not_found, ['dependabot']);
  pr(45, 'NoriakiUmei', 'fixes #40');
  r = await call('request_review', { to: ['noriakiumei'], title: '三つ目', url: `${REPO}/pull/45`, message: 'm' });
  assert.deepEqual(r.mentioned, ['noriakiumei']);
  assert.equal((sent.at(-1).content.match(/<@222>/g) || []).length, 1);
  // GitHub が読めなくても、to の人には届く
  r = await call('request_review', { to: ['iuti'], title: 'x', url: `${REPO}/pull/46`, message: 'm' });
  assert.match(r.mention_error, /404/);
});

test('設定が無いときは、道具がエラーで設定の仕方を返す', async () => {
  const p = start({});
  const r = await call('list_reviews', {}, p);
  assert.match(r.error, /DISCORD_BOT_TOKEN と DISCORD_REVIEW_CHANNEL_ID が無い/);
  const list = await rpc(p, 'tools/list', {});
  assert.equal(list.result.tools.length, 10);
  p.kill();
});
