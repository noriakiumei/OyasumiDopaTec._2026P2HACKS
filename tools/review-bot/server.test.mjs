// 偽の Discord を立てて、MCP サーバーを stdio で動かして確かめる。
// node --test tools/review-bot/server.test.mjs

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

import { GUILD, FORUM_ID, BOT, channels, sent, messages, requests, addMessage, discord } from './fake-discord.mjs';
import { githubApi, ghRoutes, listen } from './fake-apis.mjs';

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

test('レビューを頼むと、メンション付きでスレッドができる', async () => {
  const r = await call('request_review', { to: ['iuti'], title: 'PR #99 ログイン画面', url: PR, message: '試し方：…\n見てほしいこと：…', from: 'chico' });
  assert.equal(r.created, true);
  assert.deepEqual(r.mentioned, ['iuti']);
  assert.equal(r.thread_url, `https://discord.com/channels/${GUILD}/${r.thread_id}`);
  threadId = r.thread_id;
  const first = sent.at(-1);
  assert.match(first.content, /^<@111> レビューおねがい〜！⚡（chico より）\n/);
  assert.ok(first.content.includes(PR));
  assert.deepEqual(first.allowed_mentions, { users: ['111'] });
  assert.equal(channels.get(threadId).name, 'PR #99 ログイン画面');
});

test('同じ URL でもう一度頼むと、同じスレッドに書く（大文字のログイン名でも呼べる）', async () => {
  const r = await call('request_review', { to: ['@NoriakiUmei'], title: 'PR #99 ログイン画面', url: PR, message: '直したので見てほしい' });
  assert.equal(r.created, false);
  assert.equal(r.thread_id, threadId);
  assert.match(sent.at(-1).content, /^<@222> /);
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
  // 読んだ返信には 👀 が付き、inbox では既読になっている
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
  assert.match(r.threads[0].url, /\/pull\/99$/);
  // 印はいちばん新しい返信にだけ付く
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

test('一覧に出て、閉じると消え、また頼むと同じスレッドが開く', async () => {
  requests.length = 0;
  let l = await call('list_reviews', {});
  assert.equal(l.reviews.length, 1);
  assert.match(l.reviews[0].url, /^https:\/\/github\.com\/noriakiumei\/OyasumiDopaTec\._2026P2HACKS\/pull\/99$/);
  // スレッドの数によらず、Discord への問い合わせは一覧の2回だけ（最初のメッセージは読まない）
  assert.ok(!requests.some((x) => /\/messages\//.test(x)), requests.join('\n'));
  const c = await call('close_review', { thread: PR, message: 'マージされたので閉じるね' });
  assert.equal(c.closed, true);
  assert.equal(channels.get(threadId).thread_metadata.archived, true);
  l = await call('list_reviews', {});
  assert.equal(l.reviews.length, 0);
  const r = await call('request_review', { to: ['all'], title: 'PR #99', url: PR, message: 'もう一度' });
  assert.equal(r.thread_id, threadId);
  assert.equal(r.created, false);
  assert.deepEqual(r.mentioned.sort(), ['iuti', 'noriakiumei']);
  assert.equal(channels.get(threadId).thread_metadata.archived, false);
});

test('知らない人だけを呼ぶとエラーになり、何も送らない', async () => {
  const before = sent.length;
  const r = await call('request_review', { to: ['someone'], title: 't', url: 'https://example.com/x', message: 'm' });
  assert.match(r.error, /呼べる人がいない/);
  assert.equal(sent.length, before);
});

const REPO = 'https://github.com/noriakiumei/oyasumidopatec._2026p2hacks';
let issueThread;

test('Issue ができるとメンションなしでスレッドが立ち、タイトルが変わると名前も変わる', async () => {
  const r = await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャ画面', state: 'open', author: 'iuti', body: '<!-- テンプレ -->\n### やること\nガチャを引ける @everyone', action: 'opened' });
  assert.equal(r.action, 'created');
  issueThread = r.thread_id;
  assert.equal(channels.get(issueThread).name, '#20 ガチャ画面');
  const first = sent.at(-1);
  assert.deepEqual(first.allowed_mentions, { parse: [] });
  assert.ok(first.content.includes(`${REPO}/issues/20`));
  assert.ok(!first.content.includes('テンプレ'));
  const again = await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャ画面', state: 'open', action: 'edited' });
  assert.equal(again.action, 'none');
  const renamed = await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャを引く画面', state: 'open', action: 'edited' });
  assert.equal(renamed.action, 'renamed');
  assert.equal(channels.get(issueThread).name, '#20 ガチャを引く画面');
});

test('PR をつなぐと名前に PR 番号が付き、PR の URL でもそのスレッドに届く', async () => {
  const PR21 = `${REPO}/pull/21`;
  const l = await call('link_pr', { url: PR21, title: 'ガチャ画面を作る', author: 'iuti', issues: ['20', '999'] });
  assert.deepEqual(l.linked.map((x) => x.thread_id), [issueThread]);
  assert.equal(channels.get(issueThread).name, '#20 ガチャを引く画面（PR #21）');
  assert.match(sent.at(-1).content, /PR #21 きたー！⚡/);
  const before = sent.length;
  await call('link_pr', { url: PR21, issues: ['20'] }); // 2回つないでも書かない
  assert.equal(sent.length, before);
  const r = await call('request_review', { to: ['iuti'], title: 'ガチャ画面を作る', url: PR21, message: '見てね' });
  assert.equal(r.created, false);
  assert.equal(r.thread_id, issueThread);
  assert.match(sent.at(-1).content, /^<@111> レビューおねがい〜！⚡/);
  assert.match(r.mention_error, /404/); // 偽の GitHub に PR #21 が無くても、to の人には届く
  // タイトルが変わっても PR 番号は残る
  await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャ', state: 'open', action: 'edited' });
  assert.equal(channels.get(issueThread).name, '#20 ガチャ（PR #21）');
  const replies = await call('read_replies', { thread: PR21 });
  assert.equal(replies.thread_id, issueThread);
});

test('PR を issue 付きで頼むと、その場で Issue のスレッドにつなぐ。Issue の無い PR は「PR #番号」のスレッドになる', async () => {
  const r = await call('request_review', { to: ['iuti'], title: '二つ目', url: `${REPO}/pull/22`, issue: `${REPO}/issues/20`, message: 'm' });
  assert.equal(r.thread_id, issueThread);
  assert.equal(channels.get(issueThread).name, '#20 ガチャ（PR #21, #22）');
  const n = await call('request_review', { to: ['iuti'], title: 'docs だけ', url: `${REPO}/pull/23`, message: 'm' });
  assert.equal(n.created, true);
  assert.equal(channels.get(n.thread_id).name, 'PR #23 docs だけ');
});

test('PR のレビュー依頼は、Issue を立てた人と PR を出した人もメンションする（同じ人は1回）', async () => {
  const API = '/repos/noriakiumei/oyasumidopatec._2026p2hacks';
  const pr = (n, login, body) => ghRoutes.set(`GET ${API}/pulls/${n}`, () => ({ title: 't', body, user: { login } }));
  const issue = (n, login) => ghRoutes.set(`GET ${API}/issues/${n}`, () => ({ title: 't', user: { login } }));
  issue(20, 'NoriakiUmei');
  // Issue のスレッドにつながった PR：Issue はスレッド名の #20 から探す。PR を出した人は to と同じなので1回だけ
  pr(21, 'iuti', '本文に Closes は無い');
  let r = await call('request_review', { to: ['iuti'], title: 'ガチャ', url: `${REPO}/pull/21`, message: '見てね' });
  assert.equal(r.thread_id, issueThread);
  assert.deepEqual(r.mentioned, ['iuti', 'noriakiumei']);
  assert.equal(r.mention_error, undefined);
  assert.match(sent.at(-1).content, /^<@111> <@222> レビューおねがい〜！⚡/);
  assert.deepEqual(sent.at(-1).allowed_mentions, { users: ['111', '222'] });
  // Issue のスレッドが無い PR：本文の Closes #番号 から Issue を探す。知らない人（ボットなど）は not_found に出る
  pr(24, 'dependabot', 'Closes #20');
  r = await call('request_review', { to: ['iuti'], title: 'ライブラリ更新', url: `${REPO}/pull/24`, message: 'm' });
  assert.equal(r.created, true);
  assert.deepEqual(r.mentioned, ['iuti', 'noriakiumei']);
  assert.deepEqual(r.not_found, ['dependabot']);
  // to に入っていても、Issue を立てた人と PR を出した人が同じでも、メンションは1回
  pr(25, 'NoriakiUmei', 'fixes #20');
  r = await call('request_review', { to: ['noriakiumei'], title: '三つ目', url: `${REPO}/pull/25`, message: 'm' });
  assert.deepEqual(r.mentioned, ['noriakiumei']);
  assert.equal((sent.at(-1).content.match(/<@222>/g) || []).length, 1);
});

test('Issue を閉じるとスレッドも閉じ、開き直すと開く', async () => {
  const c = await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャ', state: 'closed', action: 'closed' });
  assert.equal(c.action, 'closed');
  assert.equal(channels.get(issueThread).thread_metadata.archived, true);
  const before = sent.length;
  const c2 = await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャ', state: 'closed', action: 'edited' });
  assert.equal(c2.action, 'none');
  assert.equal(sent.length, before);
  const o = await call('sync_issue', { url: `${REPO}/issues/20`, title: 'ガチャ', state: 'open', action: 'reopened' });
  assert.equal(o.action, 'reopened');
  assert.equal(channels.get(issueThread).thread_metadata.archived, false);
  assert.match(sent.at(-1).content, /開き直された！ネムも起きた/);
  const none = await call('sync_issue', { url: `${REPO}/issues/77`, title: '閉じたまま', state: 'closed' });
  assert.equal(none.action, 'none');
});

test('状態のタグ：status を渡すと Issue マップと同じ状態のタグを付け替え、人が付けたタグは残す', async () => {
  const forum = channels.get(FORUM_ID);
  forum.available_tags = [{ id: '50', name: 'バグ', moderated: false, emoji_id: null, emoji_name: null }];
  const tagName = (id) => channels.get(FORUM_ID).available_tags.find((t) => t.id === id)?.name;
  const tags = (thread) => channels.get(thread).applied_tags.map(tagName);
  const sync = (n, more) => call('sync_issue', { url: `${REPO}/issues/${n}`, title: 'タグ', state: 'open', action: 'edited', ...more });
  // status を渡さない（古い呼び方）ときはタグを触らない
  const old = await sync(30, { action: 'opened' });
  assert.deepEqual(channels.get(old.thread_id).applied_tags, []);
  // 立てるときに付ける。フォーラムに無いタグは足す（もとのタグは残す）
  const r = await sync(31, { action: 'opened', status: 'wait' });
  const t = r.thread_id;
  assert.deepEqual(tags(t), ['待ち']);
  assert.deepEqual(channels.get(FORUM_ID).available_tags.map((x) => x.name), ['バグ', '着手できる', '進行中', '待ち', '要相談', '完了']);
  channels.get(t).applied_tags.push('50'); // 人が付けたタグ
  assert.equal((await sync(31, { status: 'ready' })).action, 'tagged:着手できる');
  assert.deepEqual(tags(t), ['着手できる', 'バグ']);
  assert.equal((await sync(31, { status: 'ready' })).action, 'none');
  await sync(31, { status: 'wip' });
  assert.deepEqual(tags(t), ['進行中', 'バグ']);
  // 7日書き込みがなく Discord が閉じたスレッドでも、開いて付け替える
  channels.get(t).thread_metadata.archived = true;
  await sync(31, { status: 'decision' });
  assert.deepEqual(tags(t), ['要相談', 'バグ']);
  // 閉じた Issue のタグは触らない。知らない status はエラー
  await call('sync_issue', { url: `${REPO}/issues/31`, title: 'タグ', state: 'closed', action: 'closed', status: 'ready' });
  assert.deepEqual(tags(t), ['要相談', 'バグ']);
  assert.match((await sync(31, { status: 'review' })).error, /status は/);
});

test('状態のタグ：Issue が完了で閉じたら「完了」を付けて閉じ、開き直したら付け替える', async () => {
  const tagName = (id) => channels.get(FORUM_ID).available_tags.find((t) => t.id === id)?.name;
  const tags = (thread) => channels.get(thread).applied_tags.map(tagName);
  const sync = (n, more) => call('sync_issue', { url: `${REPO}/issues/${n}`, title: '完了', state: 'open', action: 'edited', ...more });
  const t = (await sync(40, { action: 'opened', status: 'wip' })).thread_id;
  channels.get(t).applied_tags.push('50'); // 人が付けたタグ
  const before = sent.length;
  const c = await sync(40, { state: 'closed', action: 'closed', status: 'done' });
  assert.equal(c.action, 'tagged:完了,closed');
  assert.deepEqual(tags(t), ['完了', 'バグ']);
  assert.equal(channels.get(t).thread_metadata.archived, true);
  assert.equal(sent.length, before + 1); // おやすみの一言だけ
  // もう付いていれば何もしない（開かない）
  assert.equal((await sync(40, { state: 'closed', status: 'done' })).action, 'none');
  // 前に閉じたスレッドにもあとから付けられる（手動実行で付け直すとき）。一言は書かずに閉じ直す
  const old = (await sync(41, { action: 'opened', status: 'ready' })).thread_id;
  await sync(41, { state: 'closed', action: 'closed' });
  assert.deepEqual(tags(old), ['着手できる']);
  const n = sent.length;
  assert.equal((await sync(41, { state: 'closed', status: 'done' })).action, 'tagged:完了');
  assert.deepEqual(tags(old), ['完了']);
  assert.equal(channels.get(old).thread_metadata.archived, true);
  assert.equal(sent.length, n);
  // 開き直したら、そのときの状態に付け替える
  await sync(40, { action: 'reopened', status: 'ready' });
  assert.deepEqual(tags(t), ['着手できる', 'バグ']);
  assert.equal(channels.get(t).thread_metadata.archived, false);
});

test('設定が無いときは、道具がエラーで設定の仕方を返す', async () => {
  const p = start({});
  const r = await call('list_reviews', {}, p);
  assert.match(r.error, /DISCORD_BOT_TOKEN と DISCORD_REVIEW_CHANNEL_ID が無い/);
  const list = await rpc(p, 'tools/list', {});
  assert.equal(list.result.tools.length, 10);
  p.kill();
});
