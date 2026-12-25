/**
 * 阶段3 S-01 / S-02 / S-05 / S-03 最小修复专项验收（隔离 DATA_DIR / mock provider）
 *
 *   node scripts/qa-s01-s05.mjs
 *
 * 覆盖：
 *   S-01 业务冲突计数 / 临时故障有限重试 / 永久错误直接死信 / 租约丢失与迟到返回
 *   S-02 额度检查与写入同一事务；多进程并发不突破上限；嵌套 tx 共享事务边界
 *   S-05 pending/leased 保留 payload；done/dead 清空；会话/消息/账号删除同步清理
 *   S-03 启动恢复（导入不触发、构建期跳过、批次限制、过期租约接管、死信）
 *        定时入口 scripts/extract-sweep.mjs（批次限制、租约、重试上限、死信）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { loadLib, ROOT, rmRetry } from './tslib.mjs';

const TAG = 's01s05';
const mainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-s01s05-'));
const results = [];
let seq = 0;
const uid = (p = 's') => `${p}-${(seq += 1)}-${randomBytes(3).toString('hex')}`;
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(id, name, pass, detail = '') {
  results.push({ id, name, pass: !!pass, detail: String(detail).slice(0, 400) });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${id} ${name}${detail ? ' | ' + String(detail).slice(0, 400) : ''}`);
}
async function test(id, name, fn) {
  try {
    const detail = await fn();
    log(id, name, true, detail ?? '');
  } catch (e) {
    if (process.env.QA_STACK) console.error(e.stack);
    log(id, name, false, `${e?.message ?? e}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}
function eq(a, b, msg) {
  if (a !== b) throw new Error(`${msg || 'not equal'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
}

// 所有环境变量必须在首次 loadLib 之前设置
process.env.DATA_DIR = mainDir;
process.env.NODE_ENV = 'development';
process.env.BAILIAN_API_KEY = '';
process.env.LLM_PROVIDER = 'mock';
process.env.ASR_PROVIDER = 'mock';
process.env.TTS_PROVIDER = 'mock';
process.env.CALL_ASR_PROVIDER = 'mock';
process.env.CALL_TTS_PROVIDER = 'mock';
process.env.YIBAN_EXTRACT_ENABLED = 'true';
process.env.YIBAN_EXTRACT_LEASE_MS = '120000';
process.env.YIBAN_EXTRACT_RETRY_BASE_MS = '0';
process.env.YIBAN_EXTRACT_RETRY_CAP_MS = '1';
process.env.MEMORY_ITEMS_LIMIT = '5';
process.env.POINTS_SIGNUP_GRANT = '10';
process.env.POINTS_TEXT_TURN = '2';
process.env.POINTS_HOLD_EXPIRE_MIN = '30';
process.env.RETENTION_LOW_BALANCE_DAYS = '7';
process.env.CALL_SUMMARY_MAX_ATTEMPTS = '3';
process.env.CALL_PURGE_GRACE_MIN = '15';
process.env.SEED_DEMO = '0';

const EXTRAS = [
  'models', 'extract-tasks', 'call-summary', 'retention', 'account', 'auth', 'crypto',
  'db', 'yiban-memory', 'config', 'providers/index', 'providers/types', 'errors',
].filter((x) => x !== 'models');
const entry = await loadLib('models', EXTRAS, TAG);
const impCache = new Map();
async function imp(name) {
  if (name === 'models') return entry;
  if (!impCache.has(name)) {
    const key = name === 'providers' ? 'providers/index' : name;
    const url = pathToFileURL(path.join(ROOT, `.tmp-lib-load-${TAG}`, 'models', `${key}.mjs`)).href;
    impCache.set(name, await import(url));
  }
  return impCache.get(name);
}
const models = entry;
const dbLib = await imp('db');
const tasks = await imp('extract-tasks');
const summary = await imp('call-summary');
const retention = await imp('retention');
const account = await imp('account');
const auth = await imp('auth');
const cryptoLib = await imp('crypto');
const DB = () => dbLib.db();
const one = (sql, ...a) => dbLib.get(sql, ...a);
const many = (sql, ...a) => dbLib.all(sql, ...a);
const run = (sql, ...a) => dbLib.run(sql, ...a);
const cnt = (table, where = '1=1', ...a) => Number(one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, ...a)?.n ?? 0);
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();

DB(); // 先在父进程建库/迁移完成，避免并发子进程争抢首次迁移

function mkUser() {
  const username = uid('u');
  return auth.insertUser({ username, passwordHash: 'x-test-hash' });
}
function mkAvatar(userId, name = 'A' + (++seq)) {
  return models.insertAvatar({ userId, name });
}
function setup() {
  const u = mkUser();
  const av = mkAvatar(u.id);
  const conv = models.openConversation(u.id, av.id);
  return { u, av, conv };
}
function runNode(args, opts = {}) {
  return new Promise((resolve) => {
    const ch = spawn(process.execPath, args, {
      cwd: opts.cwd ?? ROOT,
      env: { ...process.env, ...(opts.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    ch.stdout.on('data', (d) => { out += d; });
    ch.stderr.on('data', (d) => { err += d; });
    ch.on('close', (code) => resolve({ code, out, err }));
  });
}

/* ====================================================================== S-01 */
await test('S01-01', '业务冲突显式分支与计数：NOT_FOUND/重复/档满均不把任务打失败', async () => {
  const { u, av, conv } = setup();
  // 1) NOT_FOUND：会话不属于该用户/不存在
  const qNotFound = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: 'conv-missing', assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [],
  });
  const r1 = tasks.processChatExtractTaskDetailed(qNotFound.id);
  eq(r1.status, 'done', 'not_found task status');
  eq(r1.business_skips.not_found, 1, 'not_found skip count');
  eq(r1.inserted, 0, 'not_found inserted');
  eq(tasks.getExtractTask(qNotFound.id).status, 'done', 'not_found task row');
  eq(tasks.getExtractTask(qNotFound.id).payload_json, null, 'not_found payload cleared');

  // 2) 重复：先写一轮，再换 sourceRef 用同一句话触发同 dedup_key
  const text = '下周三说好了去复查';
  const qFirst = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: text, known: [],
  });
  const r2 = tasks.processChatExtractTaskDetailed(qFirst.id);
  eq(r2.status, 'done', 'first status');
  assert(r2.inserted >= 1, 'first inserted should >=1: ' + JSON.stringify(r2));
  const before = cnt('memory_item', 'user_id=? AND avatar_id=?', u.id, av.id);
  const qDup = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: text, known: [],
  });
  const r3 = tasks.processChatExtractTaskDetailed(qDup.id);
  eq(r3.status, 'done', 'duplicate status');
  assert(r3.business_skips.duplicate >= 1, 'duplicate skip count: ' + JSON.stringify(r3));
  eq(r3.inserted, 0, 'duplicate inserted');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', u.id, av.id), before, 'duplicate wrote memory');

  // 3) 档满：填满该数字人 5 条额度后再提取一条不同内容
  const fill = setup();
  for (let i = 0; i < 5; i += 1) {
    models.insertMemory({ userId: fill.u.id, avatarId: fill.av.id, content: `档满测试记忆-${i}` });
  }
  const qLimit = tasks.enqueueChatExtractTask({
    userId: fill.u.id, avatarId: fill.av.id, conversationId: fill.conv.id, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [],
  });
  const r4 = tasks.processChatExtractTaskDetailed(qLimit.id);
  eq(r4.status, 'done', 'limit status');
  eq(r4.business_skips.limit, 1, 'limit skip count');
  eq(r4.inserted, 0, 'limit inserted');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', fill.u.id, fill.av.id), 5, 'limit exceeded');
  return `not_found=1 duplicate=${r3.business_skips.duplicate} limit=1，全部 done 且计数明确`;
});

await test('S01-02', '临时故障记 last_error、保留 payload、有限重试后成功', async () => {
  const { u, av, conv } = setup();
  const phrase = '下周六约定好去看花展';
  const q = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: phrase, known: [],
  });
  run(`CREATE TABLE IF NOT EXISTS _s01_fail_ctrl(flag INTEGER)`);
  run(`DELETE FROM _s01_fail_ctrl`);
  run(`INSERT INTO _s01_fail_ctrl(flag) VALUES(1)`);
  run(`DROP TRIGGER IF EXISTS _s01_fail_mem`);
  run(`CREATE TRIGGER _s01_fail_mem BEFORE INSERT ON memory_item WHEN (SELECT flag FROM _s01_fail_ctrl LIMIT 1)=1 BEGIN SELECT RAISE(ABORT,'database is locked'); END`);
  let r1;
  try {
    r1 = tasks.processChatExtractTaskDetailed(q.id);
  } finally {
    run(`UPDATE _s01_fail_ctrl SET flag=0`);
    run(`DROP TRIGGER IF EXISTS _s01_fail_mem`);
  }
  eq(r1.status, 'pending', 'transient status');
  eq(r1.error_kind, 'transient', 'transient class');
  const mid = tasks.getExtractTask(q.id);
  eq(mid.status, 'pending', 'row pending');
  eq(mid.attempts, 1, 'attempts after transient');
  assert(mid.last_error && mid.last_error.includes('locked'), 'last_error not recorded: ' + mid.last_error);
  assert(mid.payload_json && mid.payload_json.includes('复查') === false && mid.payload_json.includes('花展'), 'transient payload lost');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', u.id, av.id), 0, 'transient wrote partial memory');
  const r2 = tasks.processChatExtractTaskDetailed(q.id);
  eq(r2.status, 'done', 'retry status');
  assert(r2.inserted >= 1, 'retry inserted');
  const done = tasks.getExtractTask(q.id);
  eq(done.status, 'done', 'row done');
  eq(done.attempts, 2, 'attempts after success');
  eq(done.payload_json, null, 'done payload not cleared');
  assert(r2.business_skips && r2.inserted >= 1, 'detail counts missing');
  return '第1次临时故障 pending+last_error+payload 保留；第2次成功 done+payload 清空';
});

await test('S01-03', '永久性错误直接死信（坏 payload / 非法 payload 不重试）', async () => {
  const { u, av, conv } = setup();
  const q = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [],
  });
  run(`UPDATE memory_extract_task SET payload_json='{bad-json', max_attempts=3 WHERE id=?`, q.id);
  const r1 = tasks.processChatExtractTaskDetailed(q.id);
  eq(r1.status, 'dead', 'bad json status');
  eq(r1.error_kind, 'permanent', 'bad json class');
  const dead = tasks.getExtractTask(q.id);
  eq(dead.status, 'dead', 'row dead');
  eq(dead.attempts, 1, 'permanent should dead on first attempt');
  assert(dead.last_error && dead.last_error.length > 0, 'last_error missing');
  eq(dead.payload_json, null, 'dead payload not cleared');
  eq(tasks.processChatExtractTask(q.id), 'skipped', 'dead task reprocessed');

  const q2 = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [],
  });
  run(`UPDATE memory_extract_task SET payload_json='[]', max_attempts=3 WHERE id=?`, q2.id);
  const r2 = tasks.processChatExtractTaskDetailed(q2.id);
  eq(r2.status, 'dead', 'array payload status');
  eq(r2.error_kind, 'permanent', 'array payload class');
  eq(tasks.getExtractTask(q2.id).payload_json, null, 'array dead payload not cleared');
  eq(tasks.getExtractTask(q2.id).attempts, 1, 'array payload attempts');
  return '坏 JSON 与非法 payload 首轮即 dead(attempts=1)、payload_json=null，不再重试';
});

await test('S01-04', '租约过期接管与旧进程迟到返回 lost，不覆写新结果', async () => {
  const { u, av, conv } = setup();
  const q = tasks.enqueueChatExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [],
  });
  const old = tasks.claimExtractTask(q.id, { workerId: 'old-proc', leaseMs: 10 });
  assert(old && old.token === 1, 'old claim failed');
  await sleep(25);
  const fresh = tasks.processChatExtractTaskDetailed(q.id, { leaseMs: 60000 });
  eq(fresh.status, 'done', 'new worker status');
  const tAfterFresh = tasks.getExtractTask(q.id);
  eq(tAfterFresh.status, 'done', 'task should be done by new worker');
  eq(tAfterFresh.lease_token, 2, 'token should be 2');
  let lateCommitErr = null;
  try {
    tasks.commitExtractTask(q.id, old.token, () => { throw new Error('must not run'); });
  } catch (e) {
    lateCommitErr = e;
  }
  assert(lateCommitErr && lateCommitErr.name === 'LeaseLostError', 'late commit should throw LeaseLostError: ' + lateCommitErr);
  const lateFail = tasks.failExtractTask(q.id, old.token, new Error('late transient'));
  eq(lateFail, 'lost', 'late fail should be lost');
  const final = tasks.getExtractTask(q.id);
  eq(final.status, 'done', 'old worker overwrote status');
  eq(final.lease_token, 2, 'token overwritten');
  return '新进程 token2 done；旧进程 token1 commit 抛 LeaseLostError、fail 返回 lost，状态/token 不回退';
});

/* ====================================================================== S-02 */
await test('S02-01', '额度检查与写入同事务：嵌套 tx 内不越界且外层回滚干净', async () => {
  const { u, av } = setup();
  let insideCount = -1;
  let limitIssue = '';
  dbLib.tx(() => {
    for (let i = 0; i < 5; i += 1) {
      models.insertMemory({ userId: u.id, avatarId: av.id, content: `嵌套事务记忆-${i}` });
    }
    try {
      models.insertMemory({ userId: u.id, avatarId: av.id, content: '应被额度拒绝的第6条' });
    } catch (e) {
      limitIssue = e?.details?.[0]?.issue ?? '';
    }
    insideCount = Number(one(`SELECT COUNT(*) AS n FROM memory_item WHERE user_id=? AND avatar_id=?`, u.id, av.id).n);
  });
  eq(limitIssue, 'memory_limit', '6th insert should hit memory_limit');
  eq(insideCount, 5, 'inside tx count');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', u.id, av.id), 5, 'committed count');

  // 嵌套 tx 全部属于外层：外层抛错时必须整体回滚（包括额度检查看到的中间行）
  const u2 = mkUser();
  const av2 = mkAvatar(u2.id);
  let rolled = false;
  try {
    dbLib.tx(() => {
      for (let i = 0; i < 5; i += 1) {
        models.insertMemory({ userId: u2.id, avatarId: av2.id, content: `待回滚记忆-${i}` });
      }
      const inside = Number(one(`SELECT COUNT(*) AS n FROM memory_item WHERE user_id=? AND avatar_id=?`, u2.id, av2.id).n);
      eq(inside, 5, 'nested tx visibility');
      throw new Error('outer rollback intent');
    });
  } catch (e) {
    rolled = e.message.includes('outer rollback intent');
  }
  assert(rolled, 'outer tx did not throw');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', u2.id, av2.id), 0, 'nested writes survived outer rollback');
  return '外层 tx 内 5 条成功、第6条 memory_limit；外层抛错后 5 条全部回滚为 0';
});

await test('S02-02', '多进程并发 insertMemory 不突破额度上限', async () => {
  const { u, av } = setup();
  const workerFile = path.join(mainDir, '_quota_worker.mjs');
  const gateFile = path.join(mainDir, '_quota_gate');
  fs.rmSync(gateFile, { force: true });
  const modelsUrl = pathToFileURL(path.join(ROOT, `.tmp-lib-load-${TAG}`, 'models', 'models.mjs')).href;
  fs.writeFileSync(
    workerFile,
    `import fs from 'node:fs';
const { insertMemory } = await import(process.env.MODELS_URL);
const gate = process.env.GATE_FILE;
const deadline = Date.now() + 15000;
while (!fs.existsSync(gate)) {
  if (Date.now() > deadline) { console.log(JSON.stringify({ ok: false, code: 'GATE_TIMEOUT' })); process.exit(0); }
  await new Promise((r) => setTimeout(r, 10));
}
try {
  const row = insertMemory({ userId: process.env.USER_ID, avatarId: process.env.AVATAR_ID, content: process.env.CONTENT });
  console.log(JSON.stringify({ ok: true, id: row.id }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, code: e?.code ?? null, issue: e?.details?.[0]?.issue ?? null, message: e?.message ?? String(e) }));
}
`,
  );
  const N = 8;
  const kids = [];
  for (let i = 0; i < N; i += 1) {
    kids.push(
      runNode([workerFile], {
        env: {
          MODELS_URL: modelsUrl,
          GATE_FILE: gateFile,
          USER_ID: u.id,
          AVATAR_ID: av.id,
          CONTENT: `并发写入-${i}`,
        },
      }),
    );
  }
  await sleep(150);
  fs.writeFileSync(gateFile, 'go');
  const outs = await Promise.all(kids);
  const parsed = outs.map((r) => {
    try { return JSON.parse((r.out.match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch { return { ok: false, code: 'PARSE', raw: r.out, err: r.err }; }
  });
  const okCount = parsed.filter((x) => x.ok).length;
  const limitCount = parsed.filter((x) => !x.ok && (x.issue === 'memory_limit' || String(x.message ?? '').includes('最多保存'))).length;
  const unexpected = parsed.filter((x) => !x.ok && !(x.issue === 'memory_limit' || String(x.message ?? '').includes('最多保存')));
  eq(unexpected.length, 0, 'unexpected concurrent errors: ' + JSON.stringify(unexpected));
  eq(okCount, 5, 'successful inserts should equal limit');
  eq(limitCount, 3, 'rejected inserts should be limit errors');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', u.id, av.id), 5, 'DB count exceeded limit');
  return `8 进程同时起跑：${okCount} 成功 + ${limitCount} memory_limit，库内恰好 5 条`;
});

/* ====================================================================== S-05 */
await test('S05-01', 'payload 生命周期：pending/leased 保留，done/dead 真正清空', async () => {
  const { u, av, conv } = setup();
  const phrase = '下周三说好了去复查';
  const q = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: phrase, known: [] });
  const pending = tasks.getExtractTask(q.id);
  assert(pending.status === 'pending' && pending.payload_json && pending.payload_json.includes('复查'), 'pending payload missing');

  const claimed = tasks.claimExtractTask(q.id, { workerId: 'hold', leaseMs: 600000 });
  assert(claimed, 'claim failed');
  const leased = tasks.getExtractTask(q.id);
  assert(leased.status === 'leased' && leased.payload_json && leased.payload_json.includes('复查'), 'leased payload missing');
  // 未过期租约与未到期 pending 都不能被扫描提前清理/处理
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id=?`, iso(3_600_000), q.id);
  const sw = tasks.sweepExtractTasks({ limit: 10 });
  eq(sw.scanned, 0, 'active leased task should not be scanned');
  const stillLeased = tasks.getExtractTask(q.id);
  assert(stillLeased.payload_json && stillLeased.payload_json.includes('复查'), 'sweep cleared leased payload');
  tasks.commitExtractTask(q.id, claimed.token, () => {});
  const done = tasks.getExtractTask(q.id);
  eq(done.status, 'done', 'commit status');
  eq(done.payload_json, null, 'done payload_json should be SQL NULL');
  eq(one(`SELECT payload_json FROM memory_extract_task WHERE id=?`, q.id).payload_json, null, 'raw done payload not null');

  // 临时失败 pending 保留 payload
  const q2 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [] });
  run(`CREATE TABLE IF NOT EXISTS _s05_fail_ctrl(flag INTEGER)`);
  run(`DELETE FROM _s05_fail_ctrl`);
  run(`INSERT INTO _s05_fail_ctrl(flag) VALUES(1)`);
  run(`DROP TRIGGER IF EXISTS _s05_fail_mem`);
  run(`CREATE TRIGGER _s05_fail_mem BEFORE INSERT ON memory_item WHEN (SELECT flag FROM _s05_fail_ctrl LIMIT 1)=1 BEGIN SELECT RAISE(ABORT,'database is locked'); END`);
  let rf;
  try {
    rf = tasks.processChatExtractTaskDetailed(q2.id);
  } finally {
    run(`DROP TRIGGER IF EXISTS _s05_fail_mem`);
    run(`UPDATE _s05_fail_ctrl SET flag=0`);
  }
  eq(rf.status, 'pending', 'transient fail status');
  const retryTask = tasks.getExtractTask(q2.id);
  assert(retryTask.payload_json && retryTask.payload_json.includes('体检'), 'retry pending payload should be retained');

  // 耗尽 retry -> dead 清空 payload
  run(`CREATE TRIGGER IF NOT EXISTS _s05_dead_trig BEFORE INSERT ON memory_item WHEN (SELECT flag FROM _s05_fail_ctrl LIMIT 1)=1 BEGIN SELECT RAISE(ABORT,'database is locked'); END`);
  run(`UPDATE _s05_fail_ctrl SET flag=1`);
  let rd;
  try {
    rd = tasks.processChatExtractTaskDetailed(q2.id);
  } finally {
    run(`DROP TRIGGER IF EXISTS _s05_dead_trig`);
    run(`UPDATE _s05_fail_ctrl SET flag=0`);
  }
  const dead = tasks.getExtractTask(q2.id);
  eq(dead.status, 'dead', 'exhausted should dead');
  eq(rd.status, 'dead', 'exhausted status detail');
  eq(dead.payload_json, null, 'dead payload_json should be SQL NULL');
  eq(one(`SELECT payload_json FROM memory_extract_task WHERE id=?`, q2.id).payload_json, null, 'raw dead payload not null');
  return 'pending/leased/重试 pending 保留 payload；done 与 dead 的 payload_json 实测均为 null';
});

await test('S05-02', '用户删除会话/消息/账号时同步清关联 payload，保留其他任务原文', async () => {
  // 1) deleteEmptyConversation
  const { u, av, conv } = setup();
  const q1 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '空会话删除前原话', known: [] });
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id=?`, iso(3_600_000), q1.id);
  eq(models.deleteEmptyConversation(u.id, conv.id), true, 'deleteEmptyConversation returned false');
  eq(tasks.getExtractTask(q1.id).payload_json, null, 'empty conv task payload not cleared');
  eq(tasks.getExtractTask(q1.id).status, 'pending', 'empty conv task row should remain');

  // 2) purgeCallConversation（用户删除/通话清理临时对话）
  const s2 = setup();
  const callId = uid('call');
  run(
    `INSERT INTO call_session (id,user_id,avatar_id,conversation_id,status,end_reason,started_at,ended_at,turns,asr_sec,tts_chars,points_charged,points_refunded,created_at,settled_at,summary_status,summary_attempts,purge_status)
     VALUES (?,?,?,?,'ended','hangup',?,?,1,0,0,0,0,?,?, 'done',0,'pending')`,
    callId, s2.u.id, s2.av.id, s2.conv.id, isoAgo(60_000), isoAgo(30_000), isoAgo(60_000), isoAgo(30_000),
  );
  models.insertMessage({ conversationId: s2.conv.id, role: 'user', content: '通话临时原话', inputMode: 'text', replyMode: 'text_only', requestId: uid('rid'), status: 'completed', createdAt: iso() });
  const q2 = tasks.enqueueChatExtractTask({ userId: s2.u.id, avatarId: s2.av.id, conversationId: s2.conv.id, assistantMessageId: uid('am'), userText: '通话临时原话', known: [] });
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id=?`, iso(3_600_000), q2.id);
  eq(summary.purgeCallConversation(callId, { force: true }), true, 'purgeCallConversation false');
  eq(tasks.getExtractTask(q2.id).payload_json, null, 'call conv task payload not cleared');
  eq(cnt('conversation', 'id=?', s2.conv.id), 0, 'call conversation remains');

  // 3) 账号注销（deleteAccount）
  const s3 = setup();
  const q3 = tasks.enqueueChatExtractTask({ userId: s3.u.id, avatarId: s3.av.id, conversationId: s3.conv.id, assistantMessageId: uid('am'), userText: '注销账号前原话', known: [] });
  const hash = await cryptoLib.hashPassword('S01S05Pass123');
  run(`UPDATE user SET password_hash=?, password_algo='argon2id' WHERE id=?`, hash, s3.u.id);
  await account.deleteAccount({ userId: s3.u.id, password: 'S01S05Pass123', reason: null, req: new Request('http://127.0.0.1/x') });
  eq(cnt('memory_extract_task', 'id=?', q3.id), 0, 'account delete task row remains');
  eq(cnt('memory_extract_task', 'user_id=?', s3.u.id), 0, 'account delete user tasks remain');

  // 4) 保留期删除消息/空会话，且不动未到期任务与其他任务
  const s4 = setup();
  const oldConv = models.openConversation(s4.u.id, s4.av.id);
  const oldMsg = models.insertMessage({ conversationId: oldConv.id, role: 'user', content: '保留期到期原话', inputMode: 'text', replyMode: 'text_only', requestId: uid('rid'), status: 'completed', createdAt: isoAgo(5 * 86_400_000) });
  run(`UPDATE conversation SET updated_at=? WHERE id=?`, isoAgo(5 * 86_400_000), oldConv.id);
  const q4 = tasks.enqueueChatExtractTask({ userId: s4.u.id, avatarId: s4.av.id, conversationId: oldConv.id, assistantMessageId: oldMsg.id, userText: '保留期到期原话', known: [] });
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id=?`, iso(3_600_000), q4.id);

  const oldEmpty = models.openConversation(s4.u.id, s4.av.id);
  run(`UPDATE conversation SET updated_at=? WHERE id=?`, isoAgo(5 * 86_400_000), oldEmpty.id);
  const q4b = tasks.enqueueChatExtractTask({ userId: s4.u.id, avatarId: s4.av.id, conversationId: oldEmpty.id, assistantMessageId: uid('am'), userText: '保留期到期空会话原话', known: [] });
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id=?`, iso(3_600_000), q4b.id);

  const keep = setup();
  const qKeep = tasks.enqueueChatExtractTask({ userId: keep.u.id, avatarId: keep.av.id, conversationId: keep.conv.id, assistantMessageId: uid('am'), userText: '仍在执行前应保留的原话', known: [] });
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id=?`, iso(3_600_000), qKeep.id);

  retention.runRetention({ chatDays: 1, logDays: 9999, auditDays: 9999, timbreDays: 9999, callDays: 9999, lowBalanceDays: 9999, batch: 100 });
  eq(cnt('message', 'id=?', oldMsg.id), 0, 'old message not deleted');
  eq(cnt('conversation', 'id=?', oldConv.id), 0, 'old conv not deleted');
  eq(cnt('conversation', 'id=?', oldEmpty.id), 0, 'old empty conv not deleted');
  eq(tasks.getExtractTask(q4.id).payload_json, null, 'retention deleted message payload not cleared');
  eq(tasks.getExtractTask(q4b.id).payload_json, null, 'retention deleted conv payload not cleared');
  const keptTask = tasks.getExtractTask(qKeep.id);
  assert(keptTask.status === 'pending' && keptTask.payload_json && keptTask.payload_json.includes('保留'), 'unrelated pending payload was cleared early');
  return '空会话/通话临时对话/注销/保留期消息与会话删除均清 payload；未到期及无关 pending 任务原文保留';
});

/* ====================================================================== S-03 */
await test('S03-01', '导入 extract-tasks 不触发恢复；构建期/禁用开关跳过恢复', async () => {
  const { u, av, conv } = setup();
  const q1 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [] });
  const q2 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [] });
  const tasksUrl = pathToFileURL(path.join(ROOT, `.tmp-lib-load-${TAG}`, 'models', 'extract-tasks.mjs')).href;
  const imp = await runNode(['--input-type=module', '-e', `await import(${JSON.stringify(tasksUrl)}); console.log('IMPORT_ONLY');`]);
  eq(imp.code, 0, 'import-only child failed: ' + imp.err);
  assert(imp.out.includes('IMPORT_ONLY'), 'import-only child output missing');
  eq(tasks.getExtractTask(q1.id).status, 'pending', 'import-only changed q1');
  eq(tasks.getExtractTask(q2.id).status, 'pending', 'import-only changed q2');

  const buildRes = tasks.startupExtractRecovery({ limit: 1, env: { ...process.env, NEXT_PHASE: 'phase-production-build' } });
  eq(buildRes.ran, false, 'build phase should skip');
  eq(buildRes.reason, 'build_or_export', 'build phase reason');
  const disabledRes = tasks.startupExtractRecovery({ limit: 1, env: { ...process.env, EXTRACT_STARTUP_RECOVERY: '0' } });
  eq(disabledRes.ran, false, 'disabled should skip');
  eq(disabledRes.reason, 'disabled', 'disabled reason');
  eq(tasks.getExtractTask(q1.id).status, 'pending', 'build/disabled changed q1');
  eq(tasks.getExtractTask(q2.id).status, 'pending', 'build/disabled changed q2');
  // 把这两条推到未来，避免干扰后面的 S03-02 / S03-03 批次断言
  run(`UPDATE memory_extract_task SET next_run_at=? WHERE id IN (?,?)`, iso(3_600_000), q1.id, q2.id);
  return '仅导入模块 0 副作用；NEXT_PHASE=phase-production-build 与 EXTRACT_STARTUP_RECOVERY=0 均直接跳过';
});

await test('S03-02', '启动恢复小批量：批次上限、过期租约接管、耗尽死信', async () => {
  const { u, av, conv } = setup();
  const q1 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [] });
  const q2 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [] });
  const env = { ...process.env };
  delete env.NEXT_PHASE;
  delete env.EXTRACT_STARTUP_RECOVERY;

  const first = tasks.startupExtractRecovery({ limit: 1, env });
  eq(first.ran, true, 'startup should run');
  eq(first.scanned, 1, 'startup batch limit');
  eq(first.done, 1, 'startup first done');
  const statusesFirst = [tasks.getExtractTask(q1.id).status, tasks.getExtractTask(q2.id).status].sort();
  eq(statusesFirst.join(','), 'done,pending', 'first batch should leave one pending');
  const second = tasks.startupExtractRecovery({ limit: 10, env });
  eq(second.done, 1, 'second startup done');
  eq(tasks.getExtractTask(q1.id).status === 'done' && tasks.getExtractTask(q2.id).status === 'done', true, 'both done after second batch');

  // 过期 leased 任务由启动恢复接管（attempts+1、token+1）
  const qLease = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周日约定好一起去公园', known: [] });
  const stale = tasks.claimExtractTask(qLease.id, { workerId: 'dead-proc', leaseMs: 10 });
  assert(stale && stale.token === 1, 'stale claim failed');
  await sleep(25);
  const leaseRes = tasks.startupExtractRecovery({ limit: 10, env });
  assert(leaseRes.scanned >= 1 && leaseRes.done >= 1, 'startup did not recover expired lease: ' + JSON.stringify(leaseRes));
  const leaseRow = tasks.getExtractTask(qLease.id);
  eq(leaseRow.status, 'done', 'expired lease not done');
  eq(leaseRow.attempts, 2, 'expired lease attempts');
  eq(leaseRow.lease_token, 2, 'expired lease token');

  // 耗尽次数的未终态任务在启动恢复里被 reap 成 dead 并清 payload
  const qExhausted = tasks.enqueueExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, taskType: 'chat_extract', sourceRef: uid('am'), origin: 'chat_extract',
    payload: { userText: '这条任务已耗尽次数', known: [] }, maxAttempts: 2, attempts: 2,
  });
  assert(tasks.getExtractTask(qExhausted.id).payload_json !== null, 'setup exhausted payload expected');
  const reapRes = tasks.startupExtractRecovery({ limit: 10, env });
  assert(reapRes.dead >= 1, 'startup did not reap exhausted: ' + JSON.stringify(reapRes));
  const exRow = tasks.getExtractTask(qExhausted.id);
  eq(exRow.status, 'dead', 'exhausted row not dead');
  eq(exRow.payload_json, null, 'exhausted payload not cleared');
  return '批次上限 limit=1 生效（1 done + 1 pending）；过期租约 attempts=2/token=2；attempts=max 的 pending 被 reap 为 dead 且 payload=null';
});

await test('S03-03', '独立定时脚本 scripts/extract-sweep.mjs：批次限制/租约/死信真实子进程', async () => {
  const { u, av, conv } = setup();
  const baseEnv = {
    DATA_DIR: mainDir,
    NODE_ENV: 'development',
    BAILIAN_API_KEY: '',
    LLM_PROVIDER: 'mock', ASR_PROVIDER: 'mock', TTS_PROVIDER: 'mock', CALL_ASR_PROVIDER: 'mock', CALL_TTS_PROVIDER: 'mock',
    YIBAN_EXTRACT_ENABLED: 'true', YIBAN_EXTRACT_LEASE_MS: '120000', YIBAN_EXTRACT_RETRY_BASE_MS: '0', YIBAN_EXTRACT_RETRY_CAP_MS: '1',
    MEMORY_ITEMS_LIMIT: '5', SEED_DEMO: '0', EXTRACT_STARTUP_RECOVERY: '0',
  };
  const q1 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [] });
  const q2 = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [] });

  const c1 = await runNode(['scripts/extract-sweep.mjs', '--limit=1', '--json'], { env: baseEnv });
  eq(c1.code, 0, 'sweep script first exit ' + c1.code + ' stderr=' + c1.err);
  const j1 = JSON.parse(c1.out.trim().split(/\r?\n/).filter(Boolean).pop());
  eq(j1.scanned, 1, 'script limit=1 scanned');
  eq(j1.done, 1, 'script limit=1 done');
  eq([tasks.getExtractTask(q1.id).status, tasks.getExtractTask(q2.id).status].sort().join(','), 'done,pending', 'script batch limit state');

  const c2 = await runNode(['scripts/extract-sweep.mjs', '--limit=10', '--json'], { env: baseEnv });
  eq(c2.code, 0, 'sweep script second exit ' + c2.code + ' stderr=' + c2.err);
  const j2 = JSON.parse(c2.out.trim().split(/\r?\n/).filter(Boolean).pop());
  eq(j2.done, 1, 'script second run done');
  eq(tasks.getExtractTask(q2.id).status, 'done', 'q2 not done');

  // 过期租约接管
  const qLease = tasks.enqueueChatExtractTask({ userId: u.id, avatarId: av.id, conversationId: conv.id, assistantMessageId: uid('am'), userText: '下周日约定好一起去公园', known: [] });
  const stale = tasks.claimExtractTask(qLease.id, { workerId: 'dead-proc', leaseMs: 10 });
  assert(stale && stale.token === 1, 'stale claim failed');
  await sleep(25);
  const c3 = await runNode(['scripts/extract-sweep.mjs', '--limit=10', '--json'], { env: baseEnv });
  eq(c3.code, 0, 'sweep script lease exit ' + c3.code + ' stderr=' + c3.err);
  const j3 = JSON.parse(c3.out.trim().split(/\r?\n/).filter(Boolean).pop());
  assert(j3.done >= 1, 'script did not recover expired lease: ' + JSON.stringify(j3));
  const lrow = tasks.getExtractTask(qLease.id);
  eq(lrow.status, 'done', 'script lease row status');
  eq(lrow.attempts, 2, 'script lease attempts');
  eq(lrow.lease_token, 2, 'script lease token');

  // 重试耗尽 pending -> dead + payload 清空
  const qEx = tasks.enqueueExtractTask({
    userId: u.id, avatarId: av.id, conversationId: conv.id, taskType: 'chat_extract', sourceRef: uid('am'), origin: 'chat_extract',
    payload: { userText: '脚本应清理的耗尽任务', known: [] }, maxAttempts: 2, attempts: 2,
  });
  const c4 = await runNode(['scripts/extract-sweep.mjs', '--limit=10', '--json'], { env: baseEnv });
  eq(c4.code, 0, 'sweep script reap exit ' + c4.code + ' stderr=' + c4.err);
  const j4 = JSON.parse(c4.out.trim().split(/\r?\n/).filter(Boolean).pop());
  assert(j4.dead >= 1, 'script did not reap exhausted: ' + JSON.stringify(j4));
  const exRow = tasks.getExtractTask(qEx.id);
  eq(exRow.status, 'dead', 'script exhausted row');
  eq(exRow.payload_json, null, 'script exhausted payload');
  return `子进程 limit=1 首轮 scanned=1/done=1 留下 1 pending；第二轮补齐；过期租约 token2 attempts2 done；耗尽任务 dead+payload=null`;
});

// —— 汇总 ——
const failed = results.filter((r) => !r.pass);
console.log(`SUMMARY total=${results.length} pass=${results.length - failed.length} fail=${failed.length} dataDir=${mainDir}`);
if (failed.length) {
  console.log('FAILED: ' + failed.map((f) => `${f.id} ${f.name} :: ${f.detail}`).join(' | '));
}
// 只清理本脚本创建的临时目录（隔离 DATA_DIR + 本次 loadLib tag）；失败时保留供排查
if (!failed.length) {
  try { DB().close?.(); } catch { /* noop */ }
  await rmRetry(mainDir, 'mc-s01s05', 4);
  await rmRetry(path.join(ROOT, `.tmp-lib-load-${TAG}`), `.tmp-lib-load-${TAG}`, 4);
  await rmRetry(path.join(ROOT, '.tmp-lib-load-extractSweep'), '.tmp-lib-load-extractSweep', 4);
}
process.exit(failed.length ? 1 : 0);
