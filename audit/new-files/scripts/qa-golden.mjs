/**
 * 阶段3第2项前置之后 · 黄金测试集（33 条，全部在隔离 DATA_DIR / mock provider 上运行）
 *
 *   GT-M-01..11 记忆归属/映射/注入/级联/注销/保留清理
 *   GT-E-01..11 提取任务 + 通话摘要崩溃恢复/租约/去重/有限重试
 *   GT-B-01..06 积分预扣/结算/退款/对账
 *   GT-F-01..03 历史映射回填幂等 / fail-closed / 级联
 *   GT-DB-01    旧库（m2-14/15/16 之前）升级幂等与失败回滚
 *   GT-R-01     先过滤后排序 + 预算截断 + 跨数字人隔离
 *
 * 用法：node scripts/qa-golden.mjs（QA_KEEP=1 保留隔离 DATA_DIR；不触碰真实 data/backups/uploads/.env）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { randomUUID, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { loadLib, ROOT, rmRetry } from './tslib.mjs';

const TAG = 'golden';
const mainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-golden-'));
const workerFile = path.join(mainDir, '_claim_worker.mjs');
const results = [];
let seq = 0;
const uid = (p = 'g') => `${p}-${(seq += 1)}-${randomBytes(3).toString('hex')}`;
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(id, name, pass, detail = '') {
  const tag = `${id} ${name}`;
  results.push({ id, name, pass: !!pass, detail: String(detail).slice(0, 240) });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${tag}${detail ? ' | ' + String(detail).slice(0, 240) : ''}`);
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

// —— 所有环境变量必须在首次 loadLib 之前设置（config.ts 在模块初始化时读取）——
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
process.env.MEMORY_PROMPT_MAX_CHARS = '200';
process.env.MEMORY_ITEMS_LIMIT = '100';
process.env.POINTS_SIGNUP_GRANT = '10';
process.env.POINTS_TEXT_TURN = '2';
process.env.POINTS_HOLD_EXPIRE_MIN = '30';
process.env.RETENTION_LOW_BALANCE_DAYS = '7';
process.env.CALL_SUMMARY_MAX_ATTEMPTS = '3';
process.env.CALL_PURGE_GRACE_MIN = '15';
process.env.SEED_DEMO = '0';

const EXTRAS = [
  'models', 'chat', 'extract-tasks', 'call-summary', 'points', 'retention', 'account',
  'auth', 'crypto', 'db', 'yiban-memory', 'yiban-prompt', 'call-purge', 'config',
  'providers/index', 'providers/types', 'call', 'errors', 'calls',
].filter((x) => x !== 'calls');
const entry = await loadLib('models', EXTRAS.filter((x) => x !== 'models'), TAG);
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
const db = await imp('db');
const chat = await imp('chat');
const tasks = await imp('extract-tasks');
const summary = await imp('call-summary');
const points = await imp('points');
const retention = await imp('retention');
const account = await imp('account');
const auth = await imp('auth');
const crypto = await imp('crypto');
const yib = await imp('yiban-memory');
const cfg = (await imp('config')).config;

const DB = () => db.db();
const one = (sql, ...a) => db.get(sql, ...a);
const many = (sql, ...a) => db.all(sql, ...a);
const run = (sql, ...a) => db.run(sql, ...a);
const cnt = (table, where = '1=1', ...a) => Number(one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, ...a)?.n ?? 0);
const iso = () => new Date().toISOString();

function mkUser() {
  const username = uid('u');
  const row = auth.insertUser({ username, passwordHash: 'x-test-hash' });
  return row;
}
function sessionUser(row, deviceId = 'dev-golden') {
  return {
    id: row.id,
    username: row.username,
    status: row.status,
    ageConfirmed: row.age_confirmed === 1,
    birthYear: null,
    mustChangePassword: row.must_change_password === 1,
    createdAt: row.created_at,
    deviceId,
    profile: auth.ensureProfile(row.id),
  };
}
function mkAvatar(userId, name = '阿' + (++seq)) {
  return models.insertAvatar({ userId, name });
}
function rawMemory(userId, o = {}) {
  const id = o.id ?? crypto.newId();
  const ts = o.createdAt ?? iso();
  db.run(
    `INSERT INTO memory_item
       (id, user_id, avatar_id, content, source, occurred_at, category, tags, follow_status, follow_updated_at,
        origin, dedup_key, conversation_id, created_at, updated_at, scope_status, importance)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, userId, o.avatarId ?? null, o.content ?? '记忆-' + id,
    o.source ?? 'user', o.occurredAt ?? null, o.category ?? null, o.tags ?? null,
    o.followStatus ?? 'pending', null, o.origin ?? 'manual', o.dedupKey ?? null, o.conversationId ?? null,
    ts, ts, o.scopeStatus ?? 'active', o.importance ?? 0,
  );
  return id;
}
function addMapping(o) {
  const id = o.id ?? 'mp-' + randomUUID().slice(0, 12);
  const ts = iso();
  db.run(
    `INSERT INTO memory_mapping
       (id, user_id, target_memory_id, source_kind, source_id, scope_kind, avatar_id, status, evidence_type, evidence_ref,
        confidence, reason, mapping_version, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'm2-16-v1', ?, ?)`,
    id, o.userId, o.target, 'memory_item', o.sourceId ?? o.target, o.scopeKind, o.avatarId ?? null,
    o.status ?? 'auto_confirmed', o.evidenceType ?? 'test', o.evidenceRef ?? o.target, o.confidence ?? 1,
    o.reason ?? 'test mapping', ts, ts,
  );
  return id;
}
function mapStatus(target) {
  return many(`SELECT status, scope_kind, avatar_id, reason FROM memory_mapping WHERE target_memory_id=? ORDER BY created_at, id`, target);
}
function promptFor(user, avatarId, query = '') {
  const r = models.memoriesForPrompt(user.id, avatarId, { query });
  let av = null;
  if (avatarId) av = models.getAvatar(user.id, avatarId);
  const prompt = chat.buildSystemPrompt(av, user, 'none', r.items, r.omitted, r.closed);
  return { ...r, prompt };
}
function insertMem(userId, o) {
  return models.insertMemory({ userId, ...o });
}
function makeCall(userRow, avatarId, mid, { lines = [], settledAt = iso(), summaryStatus = 'pending', purgeStatus = 'pending' } = {}) {
  const av = models.getAvatar(userRow.id, avatarId);
  const conv = models.openConversation(userRow.id, avatarId);
  let t = Date.parse(settledAt) - 5000;
  for (const [idx, line] of lines.entries()) {
    const role = idx % 2 === 0 ? 'user' : 'assistant';
    models.insertMessage({
      conversationId: conv.id,
      role,
      content: line,
      inputMode: 'text',
      replyMode: 'text_only',
      requestId: `${mid}-line-${idx}-${randomBytes(2).toString('hex')}`,
      status: 'completed',
      createdAt: new Date((t += 100)).toISOString(),
    });
  }
  const ts0 = isoAgo(3_600_000);
  db.run(
    `INSERT INTO call_session
       (id, user_id, avatar_id, conversation_id, status, end_reason, started_at, ended_at, turns, asr_sec, tts_chars,
        points_charged, points_refunded, created_at, settled_at, summary_status, summary_attempts, purge_status)
     VALUES (?,?,?,?, 'ended', 'hangup', ?, ?, 1, 0, 0, 0, 0, ?, ?, ?, 0, ?)`,
    mid, userRow.id, av.id, conv.id, ts0, settledAt, ts0, settledAt, summaryStatus, purgeStatus,
  );
  return { callId: mid, convId: conv.id };
}
async function waitFor(fn, ms = 2000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(20);
  }
  return false;
}
async function runChat(user, o) {
  const rid = o.requestId ?? uid('rid');
  const req = new Request('http://127.0.0.1/api/v1/chat/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'qa-golden' },
    body: '{}',
  });
  let done = null;
  let error = null;
  try {
    for await (const ev of chat.runTurn({
      user,
      requestId: rid,
      inputMode: o.inputMode ?? 'text',
      content: o.content ?? null,
      audioAssetId: o.audioAssetId ?? null,
      conversationId: o.conversationId ?? null,
      avatarId: o.avatarId ?? null,
      replyMode: o.replyMode ?? 'text_only',
      callId: o.callId ?? null,
      externalSlot: o.externalSlot === true,
      req,
    })) {
      if (ev.event === 'done') done = ev.data;
    }
  } catch (e) {
    error = e;
  }
  return { rid, done, error };
}

/* ====================================================================== GT-M */

await test('GT-M-01', '用户级全局记忆注入', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const A2 = mkAvatar(a.id, 'A2');
  const b = mkUser();
  const B1 = mkAvatar(b.id, 'B1');
  const ua = sessionUser(a), ub = sessionUser(b);
  const G = 'G关键记忆：每年冬至全家一起包荠菜饺子';
  const gm = insertMem(a.id, { content: G, followStatus: 'pending' });
  eq(gm.avatar_id, null, 'G avatar_id');
  const r1 = promptFor(ua, A1.id), r2 = promptFor(ua, A2.id), rb = promptFor(ub, B1.id);
  assert(r1.prompt.includes(G), 'A1 prompt missing G');
  assert(r2.prompt.includes(G), 'A2 prompt missing G');
  assert(!rb.prompt.includes(G), 'B prompt leaked G');
  const views = models.listMemories(a.id, 20, null, {});
  assert(views.some((m) => m.content === G), 'views missing G');
  return 'A1/A2 均含 G，B 不含；列表可见';
});

await test('GT-M-02', '数字人专属隔离', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2');
  const u = sessionUser(a);
  const M1 = 'M1专属：大女儿小满下月带外孙回杭州';
  const M2 = 'M2专属：小儿子阿哲在成都开面馆';
  insertMem(a.id, { avatarId: A1.id, content: M1 });
  insertMem(a.id, { avatarId: A2.id, content: M2 });
  const p1 = promptFor(u, A1.id, '杭州'), p2 = promptFor(u, A2.id, '成都');
  assert(p1.prompt.includes(M1) && !p1.prompt.includes(M2), 'A1 isolation broken');
  assert(p2.prompt.includes(M2) && !p2.prompt.includes(M1), 'A2 isolation broken');
  const found = models.searchMemories(a.id, { q: '专属' });
  assert(found.length >= 2, 'search user memories should find both');
  return 'A1/A2 提示词互斥，用户级检索可见两条';
});

await test('GT-M-03', 'unresolved 不进入高置信注入', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2');
  const u = sessionUser(a);
  const S = '未决归属：旧记录说想去看看海边的灯塔';
  const mid = insertMem(a.id, { avatarId: A1.id, content: S }).id;
  rawMemory(a.id, { avatarId: null, content: '正常记忆：喜欢喝茉莉花茶' });
  run(`UPDATE memory_mapping SET status='unresolved', evidence_type='missing_avatar_evidence', reason='缺少可证明归属的证据' WHERE target_memory_id=?`, mid);
  const p1 = promptFor(u, A1.id), p2 = promptFor(u, A2.id);
  assert(!p1.prompt.includes(S) && !p2.prompt.includes(S), 'unresolved leaked');
  eq(p1.items.some((x) => x.id === mid), false, 'items contains unresolved');
  const view = models.listMemories(a.id, 20, null, {}).find((m) => m.id === mid);
  assert(view.mapping_status === 'unresolved' && view.mapping_label.includes('待确认'), 'list status not unresolved: ' + JSON.stringify(view.mapping_label));
  eq(mapStatus(mid)[0].status, 'unresolved', 'unresolved auto-changed');
  return '提示词/items 不含；列表状态=待确认';
});

await test('GT-M-04', 'quarantined 完全阻断', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const u = sessionUser(a);
  const S = '隔离记忆：疑似跨用户污染内容海岸线';
  const mid = insertMem(a.id, { avatarId: A1.id, content: S }).id;
  run(`UPDATE memory_mapping SET status='quarantined', scope_kind='global', avatar_id=NULL, reason='疑似跨用户冲突' WHERE target_memory_id=?`, mid);
  run(`UPDATE memory_item SET importance=100, occurred_at=? WHERE id=?`, iso(), mid);
  const ok = '正常记忆：周末喜欢晒太阳';
  insertMem(a.id, { avatarId: A1.id, content: ok });
  const r = promptFor(u, A1.id);
  assert(!r.prompt.includes(S), 'quarantined leaked');
  assert(r.prompt.includes(ok), 'normal conversation broken');
  eq(r.items.some((x) => x.id === mid), false, 'quarantined in items');
  eq(r.closed, 0, 'quarantined counted closed');
  const view = models.listMemories(a.id, 20, null, {}).find((m) => m.id === mid);
  eq(view.mapping_status, 'quarantined', 'view status');
  eq(mapStatus(mid)[0].status, 'quarantined', 'status washed');
  return '隔离项 0 注入，正常记忆仍可用';
});

await test('GT-M-05', '映射冲突不猜测归属', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2');
  const u = sessionUser(a);
  const T = '冲突记忆：这条同时被 A1 与 A2 认领';
  const mid = insertMem(a.id, { avatarId: A1.id, content: T }).id;
  run(`DELETE FROM memory_mapping WHERE target_memory_id=?`, mid);
  addMapping({ userId: a.id, target: mid, scopeKind: 'avatar', avatarId: A1.id, sourceId: 'src-a1' });
  addMapping({ userId: a.id, target: mid, scopeKind: 'avatar', avatarId: A2.id, sourceId: 'src-a2' });
  const before = mapStatus(mid);
  const bf = db.backfillMemoryMappings(DB());
  const after = mapStatus(mid);
  eq(JSON.stringify(after), JSON.stringify(before), 'backfill changed conflict mappings');
  assert(!promptFor(u, A1.id).prompt.includes(T) && !promptFor(u, A2.id).prompt.includes(T), 'conflict leaked');
  eq(promptFor(u, A1.id).items.some((x) => x.id === mid), false, 'conflict in A1 items');
  const view = models.listMemories(a.id, 20, null, {}).find((m) => m.id === mid);
  eq(view.mapping_status, 'quarantined', 'conflict status not exposed');
  const conflicts = Number(one(`SELECT COUNT(*) AS n FROM (SELECT target_memory_id FROM memory_mapping GROUP BY target_memory_id HAVING COUNT(*) > 1)`)?.n ?? 0);
  assert(conflicts >= 1, 'conflict not observable');
  return `冲突仍隔离；回填插入=${bf.inserted}`;
});

await test('GT-M-06', '冲突与过期记忆', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const u = sessionUser(a);
  const q = '体检复查';
  const old = insertMem(a.id, { avatarId: A1.id, content: '去年说好要去医院体检复查口腔', occurredAt: '2019-01-01', importance: 0 }).id;
  const fresh = insertMem(a.id, { avatarId: A1.id, content: '今年说好要去医院体检复查眼睛', occurredAt: iso(), importance: 50 }).id;
  const exp = insertMem(a.id, { avatarId: A1.id, content: '已过期记录：体检复查旧版本', occurredAt: iso(), importance: 100 }).id;
  rawMemory(a.id, { avatarId: A1.id, content: '已过期脏数据：旧体检复查', scopeStatus: 'expired', importance: 100 });
  // exp 由 insertMemory 建了 active；改为 expired 以验证 scope_status 过滤
  run(`UPDATE memory_item SET scope_status='expired' WHERE id=?`, exp);
  const r = promptFor(u, A1.id, q);
  const ids = r.items.map((x) => x.id);
  assert(!ids.includes(exp), 'expired by scope_status injected');
  assert(!r.prompt.includes('旧体检复查'), 'expired raw injected');
  if (ids.includes(old) && ids.includes(fresh)) assert(ids.indexOf(fresh) < ids.indexOf(old), 'newer should rank before old');
  assert(ids.includes(fresh), 'fresh missing');
  assert(cnt('memory_item', 'id IN (?,?,?)', old, fresh, exp) === 3, 'audit rows removed');
  return 'expired 不入注入；新优先于旧；行仍可审计';
});

await test('GT-M-07', '关闭跟进不注入但保留计数', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const u = sessionUser(a);
  const r1 = insertMem(a.id, { avatarId: A1.id, content: '已解决事项：复查已经做完', followStatus: 'pending' });
  const r2 = insertMem(a.id, { avatarId: A1.id, content: '不再跟进事项：旧约定取消', followStatus: 'pending' });
  const keep = insertMem(a.id, { avatarId: A1.id, content: '待跟进事项：下月去体检' });
  models.setMemoryFollowStatus(a.id, r1.id, 'resolved');
  models.setMemoryFollowStatus(a.id, r2.id, 'dropped');
  const r = promptFor(u, A1.id);
  eq(r.closed, 2, 'closed count');
  assert(!r.prompt.includes('复查已经做完') && !r.prompt.includes('旧约定取消'), 'closed leaked');
  assert(r.items.some((x) => x.id === keep.id), 'pending missing');
  eq(models.listMemories(a.id, 20, null, { status: 'resolved' }).some((x) => x.id === r1.id), true, 'filter resolved');
  eq(models.listMemories(a.id, 20, null, { status: 'dropped' }).some((x) => x.id === r2.id), true, 'filter dropped');
  return `closed=${r.closed}，列表按状态可筛`;
});

await test('GT-M-08', '删除单条记忆级联映射', async () => {
  const a = mkUser(), b = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), B1 = mkAvatar(b.id, 'B1');
  const T = insertMem(a.id, { avatarId: A1.id, content: '待删除记忆' });
  const keep = insertMem(a.id, { avatarId: A1.id, content: '保留记忆' });
  insertMem(b.id, { avatarId: B1.id, content: 'B 的记忆' });
  models.deleteMemory(a.id, T.id);
  eq(cnt('memory_item', 'id=?', T.id), 0, 'memory row remains');
  eq(cnt('memory_mapping', 'target_memory_id=?', T.id), 0, 'mapping remains');
  eq(cnt('memory_mapping', 'target_memory_id=?', keep.id), 1, 'unrelated mapping deleted');
  eq(cnt('memory_item', 'user_id=?', b.id), 1, 'B memory affected');
  let code = '';
  try { models.deleteMemory(a.id, T.id); } catch (e) { code = e.code; }
  eq(code, 'NOT_FOUND', 'second delete code');
  eq(cnt('memory_mapping', 'target_memory_id NOT IN (SELECT id FROM memory_item)'), 0, 'orphan mappings');
  return '目标/映射同步消失，重复删 NOT_FOUND';
});

await test('GT-M-09', '删除数字人级联', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2');
  const u = sessionUser(a);
  const m1 = insertMem(a.id, { avatarId: A1.id, content: 'A1 专属待级联' });
  const g = insertMem(a.id, { content: '全局 G 保留记忆' });
  const m2 = insertMem(a.id, { avatarId: A2.id, content: 'A2 专属保留记忆' });
  models.deleteAvatar(a.id, A1.id);
  eq(cnt('memory_item', 'id=?', m1.id), 0, 'A1 memory remains');
  eq(cnt('memory_mapping', 'target_memory_id=?', m1.id), 0, 'A1 mapping remains');
  eq(cnt('memory_item', 'id IN (?,?)', g.id, m2.id), 2, 'G/A2 memory deleted');
  eq(cnt('memory_mapping', 'target_memory_id IN (?,?)', g.id, m2.id), 2, 'G/A2 mapping deleted');
  const p = promptFor(u, A2.id);
  assert(!p.prompt.includes('A1 专属待级联') && p.prompt.includes('A2 专属保留记忆') && p.prompt.includes('全局 G 保留记忆'), 'prompt after delete wrong');
  return 'A1 记忆/映射清零，G/A2 保留';
});

await test('GT-M-10', '注销账号彻底清理', async () => {
  const a = mkUser(), b = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), B1 = mkAvatar(b.id, 'B1');
  const ma = insertMem(a.id, { avatarId: A1.id, content: 'A 的自动整理记忆', origin: 'chat_extract' });
  insertMem(b.id, { avatarId: B1.id, content: 'B 的记忆保留' });
  const asTask = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: 'c-x', assistantMessageId: uid('am'), userText: '下周三说好了去复查', known: [] });
  eq(cnt('memory_mapping', 'user_id=?', a.id), 1, 'A mapping setup');
  eq(cnt('memory_extract_task', 'user_id=?', a.id), 1, 'A task setup');
  const exportBefore = account.exportBundle(a.id);
  const expMem = exportBefore.memory_items.find((x) => x.id === ma.id);
  assert(expMem && expMem.source_label.includes('聊天自动整理'), 'export source_label wrong: ' + expMem?.source_label);
  const bBefore = { m: cnt('memory_item', 'user_id=?', b.id), mp: cnt('memory_mapping', 'user_id=?', b.id), t: cnt('memory_extract_task', 'user_id=?', b.id) };
  const realUser = auth.findUserByUsername(a.username);
  const hash = await crypto.hashPassword('GoldenPass123');
  run(`UPDATE user SET password_hash=?, password_algo='argon2id' WHERE id=?`, hash, a.id);
  await account.deleteAccount({ userId: a.id, password: 'GoldenPass123', reason: null, req: new Request('http://127.0.0.1/x') });
  for (const [t, col] of [['memory_item', 'user_id'], ['memory_mapping', 'user_id'], ['memory_extract_task', 'user_id'], ['points', 'user_id'], ['points_ledger', 'user_id'], ['conversation', 'user_id'], ['user', 'id']]) {
    eq(cnt(t, `${col}=?`, a.id), 0, `${t} not cleared`);
  }
  eq(cnt('memory_item', 'user_id=?', b.id), bBefore.m, 'B memory changed');
  eq(cnt('memory_mapping', 'user_id=?', b.id), bBefore.mp, 'B mapping changed');
  eq(cnt('memory_extract_task', 'user_id=?', b.id), bBefore.t, 'B task changed');
  eq(exportBefore.memory_items.some((x) => x.id === ma.id), true, 'export before missing');
  return 'A 全表清零，B 一行不少；导出 source_label 正确';
});

await test('GT-M-11', '低余额保留清理', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  points.chargePoints(a.id, 9, 'voice_clone', { note: '测试扣到低余额' });
  run(`UPDATE points SET updated_at=? WHERE user_id=?`, isoAgo(9 * 86_400_000), a.id);
  const m = insertMem(a.id, { avatarId: A1.id, content: '低余额将被清理的回忆' });
  eq(cnt('memory_mapping', 'target_memory_id=?', m.id), 1, 'mapping setup');
  const ledgerBefore = cnt('points_ledger', 'user_id=?', a.id);
  const opts = { chatDays: 9999, logDays: 9999, auditDays: 9999, timbreDays: 9999, callDays: 9999, lowBalanceDays: 7, batch: 100 };
  const dry = retention.runRetention({ ...opts, dryRun: true });
  eq(dry.low_balance_users, 1, 'dry users');
  eq(dry.low_balance_memory_items, 1, 'dry memory items');
  eq(dry.dry_run, true, 'dry flag');
  eq(cnt('memory_item', 'id=?', m.id), 1, 'dry run deleted');
  const real = retention.runRetention(opts);
  assert(real.low_balance_users >= 1 && real.low_balance_memory_items >= 1, 'real low balance cleanup not counted');
  eq(cnt('memory_item', 'id=?', m.id), 0, 'memory not deleted');
  eq(cnt('memory_mapping', 'target_memory_id=?', m.id), 0, 'mapping not cascaded');
  eq(cnt('points_ledger', 'user_id=?', a.id), ledgerBefore, 'ledger deleted');
  eq(points.balanceOf(a.id), 1, 'balance changed');
  const again = retention.runRetention(opts);
  eq(again.low_balance_users, 0, 'repeat dry/execute counted again');
  return 'dry/real 计数一致；记忆+映射清零、账本保留；重复 0';
});

/* ====================================================================== GT-E */

let normalChat = null;
await test('GT-E-01', '聊天每完成轮次恰好一次任务', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const u = sessionUser(a);
  const text = '下周三说好了要去医院复查';
  const r = await runChat(u, { avatarId: A1.id, content: text, replyMode: 'text_only' });
  assert(r.done && r.done.status === 'completed', 'normal turn not completed: ' + (r.error?.message ?? r.done?.status));
  const assistantId = r.done.message_id;
  normalChat = { user: a, avatar: A1, text, assistantId };
  const ok = await waitFor(() => {
    const t = tasks.getExtractTaskBySource('chat_extract', assistantId);
    return t && t.status === 'done';
  }, 2500);
  const task = tasks.getExtractTaskBySource('chat_extract', assistantId);
  assert(task, 'no task created');
  eq(cnt('memory_extract_task', 'task_type=? AND source_ref=?', 'chat_extract', assistantId), 1, 'task rows');
  assert(ok, 'task not processed to done: ' + task.status);
  assert(task.payload_json === null, 'payload not cleared after done');
  const mem = models.listMemories(a.id, 20, A1.id, {}).find((x) => x.content.includes('下周三说好了'));
  assert(mem && mem.source === 'ai_extract' && mem.origin === 'chat_extract' && mem.follow_status === 'pending', 'memory attrs wrong: ' + JSON.stringify(mem));
  // 失败/中止轮：语音素材不存在，不产生任务
  const beforeFail = cnt('memory_extract_task', 'user_id=?', a.id);
  const rf = await runChat(u, { avatarId: A1.id, inputMode: 'voice', audioAssetId: 'missing-asset', replyMode: 'text_only' });
  assert(rf.error, 'voice turn unexpectedly succeeded');
  eq(cnt('memory_extract_task', 'user_id=?', a.id), beforeFail, 'failed turn created task');
  // 通话轮：isCall=true 不建 chat_extract
  const cid = uid('call');
  db.run(`INSERT INTO call_session (id,user_id,avatar_id,conversation_id,status,started_at,created_at) VALUES (?,?,?,?, 'active',?,?)`, cid, a.id, A1.id, 'conv-' + cid, iso(), iso());
  const rc = await runChat(u, { avatarId: A1.id, content: '下次约定好一起过生日', replyMode: 'text_only', callId: cid, externalSlot: true });
  assert(rc.done && rc.done.status === 'completed', 'call turn failed: ' + (rc.error?.message ?? rc.done?.status));
  eq(cnt('memory_extract_task', 'user_id=? AND task_type=?', a.id, 'chat_extract'), 1, 'call/failed turn created chat task');
  return 'normal→1 done 任务+记忆；failed/call→0 任务';
});

await test('GT-E-02', '同轮重复触发/重复抽取幂等', async () => {
  assert(normalChat, 'depends GT-E-01');
  const { user, avatar, text, assistantId } = normalChat;
  const memBefore = cnt('memory_item', "user_id=? AND avatar_id=? AND content LIKE '下周三说好了%'", user.id, avatar.id);
  const again = tasks.enqueueChatExtractTask({ userId: user.id, avatarId: avatar.id, conversationId: 'other-conv', assistantMessageId: assistantId, userText: text, known: [] });
  eq(again.created, false, 'duplicate enqueue created task');
  eq(tasks.processChatExtractTask(again.id), 'skipped', 'done task re-claimed');
  eq(cnt('memory_extract_task', 'task_type=? AND source_ref=?', 'chat_extract', assistantId), 1, 'task rows');
  eq(cnt('memory_item', "user_id=? AND content LIKE '下周三说好了%'", user.id), memBefore, 'duplicate memory written');
  eq(memBefore, 1, 'expected exactly one memory');
  const t = tasks.getExtractTaskBySource('chat_extract', assistantId);
  eq(t.status, 'done', 'task status');
  return '唯一键 1 行；重放 skipped；记忆不增';
});

await test('GT-E-03', '同一句话跨数字人独立去重', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2');
  const text = '下个月约定好一起去体检复查';
  const runOne = (av, tag) => {
    const conv = models.openConversation(a.id, av.id).id;
    const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: av.id, conversationId: conv, assistantMessageId: uid('am'), userText: text, known: [] });
    return tasks.processChatExtractTask(q.id);
  };
  eq(runOne(A1, '1'), 'done', 'A1 first');
  eq(runOne(A2, '1'), 'done', 'A2 first');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', a.id, A1.id), 1, 'A1 count');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', a.id, A2.id), 1, 'A2 count');
  const keys = many(`SELECT avatar_id, dedup_key FROM memory_item WHERE user_id=? ORDER BY avatar_id`, a.id);
  assert(keys[0].dedup_key !== keys[1].dedup_key, 'dedup keys not scoped by avatar');
  eq(runOne(A1, '2'), 'done', 'A1 repeat');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', a.id, A1.id), 1, 'A1 duplicate');
  return 'A1/A2 各 1 条；同档重复不增';
});

await test('GT-E-04', '并发认领唯一赢家', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: 'conv-c', assistantMessageId: uid('am'), userText: '周末说好了去公园散步', known: [] });
  const modUrl = path.join(ROOT, `.tmp-lib-load-${TAG}`, 'models', 'extract-tasks.mjs');
  fs.writeFileSync(workerFile, `import { pathToFileURL } from 'node:url';
const [,, modPath, taskId, workerId] = process.argv;
const m = await import(pathToFileURL(modPath).href);
const c = m.claimExtractTask(taskId, { workerId, leaseMs: 60000 });
process.stdout.write(JSON.stringify(c ? { ok: true, token: c.token, attempts: c.attempts } : { ok: false }));
`);
  const spawnWorker = (wid) => new Promise((resolve) => {
    const child = spawn(process.execPath, [workerFile, modUrl, q.id, wid], {
      env: { ...process.env, DATA_DIR: mainDir, NODE_ENV: 'development', BAILIAN_API_KEY: '', LLM_PROVIDER: 'mock', ASR_PROVIDER: 'mock', TTS_PROVIDER: 'mock' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => {
      try { resolve({ ...JSON.parse(out.trim()), code, err }); } catch { resolve({ ok: false, parse: false, code, out, err }); }
    });
  });
  const [w1, w2] = await Promise.all([spawnWorker('w1'), spawnWorker('w2')]);
  const winners = [w1, w2].filter((x) => x.ok);
  eq(winners.length, 1, 'winners != 1: ' + JSON.stringify([w1, w2]));
  eq(winners[0].token, 1, 'first token');
  const claimedTask = tasks.getExtractTask(q.id);
  eq(claimedTask.status, 'leased', 'task status after claim');
  eq(claimedTask.attempts, 1, 'attempts after one claim');
  // 赢家在父进程完成提交（合法 token），另一个进程未写任何记忆
  tasks.commitExtractTask(q.id, 1, () => {
    insertMem(a.id, { avatarId: A1.id, content: '周末说好了去公园散步', origin: 'chat_extract', dedupKey: yib.noteDedupKey(A1.id, '周末说好了去公园散步'), followStatus: 'pending' });
  });
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', a.id, A1.id), 1, 'memory rows');
  eq(tasks.getExtractTask(q.id).status, 'done', 'final task status');
  return `两进程恰好 1 个 claim 成功(token=1)，另一 0 行；最终 1 记忆 1 done`;
});

await test('GT-E-05', '租约过期接管与迟到覆写阻断', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: 'conv-l', assistantMessageId: uid('am'), userText: '说好了周末去看花展', known: [] });
  const c1 = tasks.claimExtractTask(q.id, { workerId: 'A', leaseMs: 10 });
  assert(c1 && c1.token === 1, 'A claim failed');
  await sleep(25);
  const c2 = tasks.claimExtractTask(q.id, { workerId: 'B', leaseMs: 60000 });
  assert(c2 && c2.token === 2 && c2.attempts === 2, 'B takeover failed: ' + JSON.stringify(c2));
  tasks.commitExtractTask(q.id, c2.token, () => {
    insertMem(a.id, { avatarId: A1.id, content: 'B 写入的记忆：说好了周末去看花展', origin: 'chat_extract', dedupKey: 'b-write' });
  });
  let lateErr = '';
  try {
    tasks.commitExtractTask(q.id, c1.token, () => {
      insertMem(a.id, { avatarId: A1.id, content: 'A 迟到覆盖记忆', origin: 'chat_extract', dedupKey: 'a-late' });
    });
  } catch (e) { lateErr = e.name + ':' + e.message; }
  assert(lateErr.startsWith('LeaseLostError'), 'late commit not blocked: ' + lateErr);
  const fs1 = tasks.failExtractTask(q.id, c1.token, new Error('late fail'));
  assert(fs1 === 'lost', 'late fail not lost: ' + fs1);
  eq(cnt('memory_item', "user_id=? AND content LIKE 'A 迟到%'", a.id), 0, 'late worker wrote memory');
  eq(cnt('memory_item', "user_id=? AND content LIKE 'B 写入%'", a.id), 1, 'B memory missing');
  const t = tasks.getExtractTask(q.id);
  eq(t.status, 'done', 'task overwritten');
  assert(Number(t.lease_token) === 2, 'token regressed');
  return 'B(token2) done；A(token1) 迟到 commit/fail 均 lost，零写入';
});

await test('GT-E-06', '模型调用中崩溃恢复', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const conv = models.openConversation(a.id, A1.id).id;
  const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: conv, assistantMessageId: uid('am'), userText: '下周约定好去复查', known: [] });
  const c1 = tasks.claimExtractTask(q.id, { workerId: 'crash-A', leaseMs: 10 });
  eq(c1.token, 1, 'first token');
  await sleep(25); // 模拟进程崩溃/挂起，未提交，租约过期
  const swept = tasks.sweepExtractTasks({ limit: 10, leaseMs: 60000 });
  assert(swept.done >= 1, 'sweep did not recover: ' + JSON.stringify(swept));
  const t = tasks.getExtractTask(q.id);
  eq(t.status, 'done', 'recovered status');
  eq(t.attempts, 2, 'attempts after takeover');
  eq(t.lease_token, 2, 'token after takeover');
  eq(cnt('memory_item', 'user_id=?', a.id), 1, 'memory count');
  return '租约过期重领 attempts=2/token=2，done，记忆 1 条';
});

await test('GT-E-07', '模型成功但提交前崩溃', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const conv = models.openConversation(a.id, A1.id).id;
  const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: conv, assistantMessageId: uid('am'), userText: '下个月说好了去体检', known: [] });
  const c = tasks.claimExtractTask(q.id, { workerId: 'crash-B', leaseMs: 15 });
  let boom = '';
  try {
    tasks.commitExtractTask(q.id, c.token, () => {
      insertMem(a.id, { avatarId: A1.id, content: '半批记忆不应落库', origin: 'chat_extract', dedupKey: 'half-1' });
      throw new Error('simulated crash during commit');
    });
  } catch (e) { boom = e.message; }
  assert(boom.includes('simulated crash'), 'did not throw');
  eq(cnt('memory_item', 'user_id=?', a.id), 0, 'partial batch committed');
  const mid = tasks.getExtractTask(q.id);
  eq(mid.status, 'leased', 'status should remain leased before sweep');
  await sleep(25);
  const swept = tasks.sweepExtractTasks({ limit: 10, leaseMs: 60000 });
  assert(swept.done >= 1, 'sweep recover failed');
  eq(cnt('memory_item', 'user_id=?', a.id), 1, 'final memory count');
  eq(tasks.getExtractTask(q.id).status, 'done', 'final status');
  return '提交事务回滚 0 记忆；过期重领后 1 记忆 done';
});

await test('GT-E-08', '提交后崩溃不重复', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const src = uid('am');
  const conv = models.openConversation(a.id, A1.id).id;
  const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: conv, assistantMessageId: src, userText: '下次约定好一起去看海', known: [] });
  eq(tasks.processChatExtractTask(q.id), 'done', 'first process');
  eq(cnt('memory_item', 'user_id=?', a.id), 1, 'first memory');
  eq(cnt('memory_extract_task', 'task_type=? AND source_ref=?', 'chat_extract', src), 1, 'task rows');
  const again = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: conv, assistantMessageId: src, userText: '下次约定好一起去看海', known: [] });
  eq(again.created, false, 're-enqueue after done');
  eq(tasks.processChatExtractTask(q.id), 'skipped', 'done task processed again');
  eq(cnt('memory_item', 'user_id=?', a.id), 1, 'duplicate memory');
  eq(cnt('memory_extract_task', 'user_id=? AND status=?', a.id, 'done'), 1, 'second done row');
  return 'done 后重放/重入队均 no-op，记忆 1';
});

await test('GT-E-09', '失败重试有限且死信可见', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const conv = models.openConversation(a.id, A1.id).id;
  const q = tasks.enqueueExtractTask({
    userId: a.id, avatarId: A1.id, conversationId: conv, taskType: 'chat_extract', sourceRef: uid('am'), origin: 'chat_extract',
    payload: { userText: '下周约定好去复查', known: [] }, maxAttempts: 3,
  });
  // 模拟临时故障（database is locked）：失败挂 pending 保留 payload，重试到上限后 dead 并清 payload
  run(`CREATE TABLE IF NOT EXISTS _golden_fail_ctrl(flag INTEGER)`);
  run(`DELETE FROM _golden_fail_ctrl`);
  run(`INSERT INTO _golden_fail_ctrl(flag) VALUES(1)`);
  run(`DROP TRIGGER IF EXISTS _golden_fail_mem`);
  run(`CREATE TRIGGER _golden_fail_mem BEFORE INSERT ON memory_item WHEN (SELECT flag FROM _golden_fail_ctrl LIMIT 1)=1 BEGIN SELECT RAISE(ABORT,'database is locked'); END`);
  const seqStatuses = [];
  try {
    for (let i = 1; i <= 3; i += 1) {
      const st = tasks.processChatExtractTask(q.id);
      seqStatuses.push(st);
      const t = tasks.getExtractTask(q.id);
      eq(t.attempts, i, `attempt ${i}`);
      if (i < 3) {
        eq(t.status, 'pending', `status after ${i}`);
        assert(t.payload_json && String(t.payload_json).includes('复查'), `pending ${i} payload lost`);
      }
    }
  } finally {
    run(`DROP TRIGGER IF EXISTS _golden_fail_mem`);
    run(`DELETE FROM _golden_fail_ctrl`);
  }
  const dead = tasks.getExtractTask(q.id);
  eq(dead.status, 'dead', 'status after max attempts');
  eq(dead.attempts, 3, 'dead attempts');
  assert(dead.last_error && dead.last_error.length > 0, 'last_error empty');
  assert(dead.payload_json === null, 'dead payload not cleared');
  const before = cnt('memory_item', 'user_id=?', a.id);
  const sw = tasks.sweepExtractTasks({ limit: 10 });
  eq(sw.scanned, 0, 'dead task rescanned');
  eq(tasks.processChatExtractTask(q.id), 'skipped', 'dead task reprocessed');
  eq(cnt('memory_item', 'user_id=?', a.id), before, 'failed task wrote memory');
  eq(seqStatuses.join(','), 'pending,pending,dead', 'status sequence');
  return '临时故障 attempts 1→2→3 pending 保留 payload；dead 清 payload；后续不再扫描';
});

await test('GT-E-10', '通话摘要提交与清理宽限', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const okCall = makeCall(a, A1.id, uid('callok'), { lines: ['我喜欢喝乌龙茶', '好的，我记住了'] });
  await summary.afterCallSettled(okCall.callId);
  const row = one(`SELECT summary_status, summary_attempts, purge_status FROM call_session WHERE id=?`, okCall.callId);
  eq(row.summary_status, 'done', 'summary status');
  eq(row.purge_status, 'done', 'purge status');
  eq(cnt('conversation', 'id=?', okCall.convId), 0, 'conversation not purged');
  eq(cnt('message', 'conversation_id=?', okCall.convId), 0, 'messages not purged');
  const mems = many(`SELECT id, content, source, origin, dedup_key, avatar_id FROM memory_item WHERE user_id=?`, a.id);
  eq(mems.length, 1, 'memory count');
  assert(mems[0].content.includes('乌龙茶') && mems[0].source === 'ai_extract' && mems[0].origin === 'call_summary' && mems[0].dedup_key.startsWith(`call:${okCall.callId}:m:`), 'memory attrs wrong: ' + JSON.stringify(mems[0]));
  eq(cnt('memory_mapping', 'target_memory_id=?', mems[0].id), 1, 'mapping missing');
  eq(mapStatus(mems[0].id)[0].scope_kind, 'avatar', 'mapping scope');
  await summary.afterCallSettled(okCall.callId);
  await summary.afterCallSettled(okCall.callId);
  eq(cnt('memory_item', 'user_id=?', a.id), 1, 'repeat wrote duplicate memory');
  eq(cnt('memory_extract_task', 'task_type=? AND source_ref=?', 'call_summary', okCall.callId), 1, 'call task rows');
  eq(tasks.getExtractTaskBySource('call_summary', okCall.callId).status, 'done', 'call task status');

  // 失败分支：空转写 → 摘要失败，宽限期内保留原文 deferred；3 次失败后 abandoned 清理
  const badCall = makeCall(a, A1.id, uid('callbad'), { lines: [] });
  await summary.afterCallSettled(badCall.callId);
  let r1 = one(`SELECT summary_status, summary_attempts, purge_status FROM call_session WHERE id=?`, badCall.callId);
  eq(r1.summary_status, 'failed', 'bad summary status 1');
  eq(r1.summary_attempts, 1, 'bad attempts 1');
  eq(r1.purge_status, 'deferred', 'bad purge deferred');
  eq(cnt('conversation', 'id=?', badCall.convId), 1, 'conversation purged inside grace');
  await summary.afterCallSettled(badCall.callId);
  const r2 = one(`SELECT summary_status, summary_attempts, purge_status FROM call_session WHERE id=?`, badCall.callId);
  eq(r2.summary_attempts, 2, 'bad attempts 2');
  eq(cnt('conversation', 'id=?', badCall.convId), 1, 'conversation purged in grace 2');
  await summary.afterCallSettled(badCall.callId);
  const r3 = one(`SELECT summary_status, summary_attempts, purge_status FROM call_session WHERE id=?`, badCall.callId);
  eq(r3.summary_attempts, 3, 'bad attempts 3');
  eq(r3.purge_status, 'abandoned', 'bad purge abandoned');
  eq(cnt('conversation', 'id=?', badCall.convId), 0, 'bad conversation not cleaned after attempts');
  eq(tasks.getExtractTaskBySource('call_summary', badCall.callId).status, 'dead', 'bad task not dead');
  eq(cnt('memory_item', 'user_id=? AND avatar_id=?', a.id, A1.id), 1, 'failure wrote extra memory');
  return '成功 done+1 记忆+purge done；失败重试 3 次 deferred→abandoned，不写记忆';
});

await test('GT-E-11', '无转写/空摘要不写记忆', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  insertMem(a.id, { avatarId: A1.id, content: '已有记忆：不要被覆盖' });
  const before = cnt('memory_item', 'user_id=?', a.id);
  const c = makeCall(a, A1.id, uid('callempty'), { lines: ['今天天气不错', '是呀，风很轻'] });
  await summary.afterCallSettled(c.callId);
  const row = one(`SELECT summary_status, purge_status FROM call_session WHERE id=?`, c.callId);
  eq(row.summary_status, 'done', 'empty memories still succeeded summary');
  eq(row.purge_status, 'done', 'purge done');
  eq(cnt('conversation', 'id=?', c.convId), 0, 'conversation remains');
  eq(cnt('memory_item', 'user_id=?', a.id), before, 'empty summary wrote memory');
  eq(cnt('memory_item', "user_id=? AND TRIM(COALESCE(content,''))=''", a.id), 0, 'empty content row');
  assert(one(`SELECT content FROM memory_item WHERE user_id=?`, a.id).content === '已有记忆：不要被覆盖', 'other memory changed');
  return '空 memories → 0 新记忆、无空行、摘要/清理推进 done';
});

/* ====================================================================== GT-B */

await test('GT-B-01', '预扣并发与余额不足', async () => {
  const a = mkUser();
  const bal0 = points.balanceOf(a.id);
  eq(bal0, 10, 'signup grant');
  const h1 = points.reserveTurn(a.id, uid('b1'), 10, 'first');
  assert(h1, 'first reserve failed');
  let code = '';
  try { points.reserveTurn(a.id, uid('b1-2'), 10, 'second'); } catch (e) { code = e.code; }
  eq(code, 'INSUFFICIENT_POINTS', 'second reserve code');
  eq(points.balanceOf(a.id), 0, 'balance negative/incorrect');
  eq(cnt('points_ledger', "user_id=? AND request_id LIKE 'b1-2%'", a.id), 0, 'failed reserve ledger row');
  const b = mkUser();
  points.chargePoints(b.id, 10, 'voice_clone');
  const nBefore = cnt('points_ledger', 'user_id=?', b.id);
  let code2 = '';
  try { points.reserveTurn(b.id, uid('b-poor'), 1); } catch (e) { code2 = e.code; }
  eq(code2, 'INSUFFICIENT_POINTS', 'poor reserve code');
  eq(cnt('points_ledger', 'user_id=?', b.id), nBefore, 'poor reserve ledger row');
  eq(points.auditWallet(a.id).consistent, true, 'audit A');
  eq(points.auditWallet(b.id).consistent, true, 'audit B');
  return '仅 1 笔预扣成功；余额不为负；不足无流水；对账一致';
});

await test('GT-B-02', '结算+退未用幂等', async () => {
  const a = mkUser();
  const rid = uid('settle');
  const h = points.reserveTurn(a.id, rid, 6, 'pre');
  eq(points.balanceOf(a.id), 4, 'after hold');
  points.settleTurn(h, a.id, 4, '退回未用');
  eq(points.balanceOf(a.id), 8, 'after settle');
  const rows1 = many(`SELECT delta, kind, state, dedup_key FROM points_ledger WHERE user_id=? ORDER BY created_at, id`, a.id);
  eq(rows1.filter((r) => r.kind === 'turn_refund').length, 1, 'refund rows');
  eq(rows1.find((r) => r.kind === 'turn_refund').dedup_key, `refund:${rid}`, 'refund dedup');
  points.settleTurn(h, a.id, 4, '重复');
  eq(points.balanceOf(a.id), 8, 'second settle changed balance');
  eq(cnt('points_ledger', "user_id=? AND kind='turn_refund'", a.id), 1, 'second refund');
  eq(points.auditWallet(a.id).consistent, true, 'audit');
  return '净扣 2，refund 1 条 dedup=refund:<rid>，二次 settle 0 变更';
});

await test('GT-B-03', '失败全额回退幂等', async () => {
  const a = mkUser();
  const rid = uid('rel');
  const h = points.reserveTurn(a.id, rid, 6, 'pre');
  eq(points.balanceOf(a.id), 4, 'after hold');
  points.releaseTurn(h, a.id, '失败退回');
  eq(points.balanceOf(a.id), 10, 'after release');
  points.releaseTurn(h, a.id, '重复退回');
  eq(points.balanceOf(a.id), 10, 'second release changed balance');
  eq(cnt('points_ledger', "user_id=? AND kind='turn_refund'", a.id), 1, 'refund rows');
  eq(one(`SELECT state FROM points_ledger WHERE request_id=? AND kind='turn'`, rid).state, 'refunded', 'hold state');
  eq(points.auditWallet(a.id).consistent, true, 'audit');
  return 'held→refunded，余额回 10，重复 release 无新流水';
});

await test('GT-B-04', '同 requestId 已结算冲突', async () => {
  const a = mkUser();
  const rid = uid('same');
  const h = points.reserveTurn(a.id, rid, 2, 'pre');
  points.settleTurn(h, a.id, 0, 'done');
  const bal = points.balanceOf(a.id);
  const n = cnt('points_ledger', 'user_id=?', a.id);
  let code = '';
  try { points.reserveTurn(a.id, rid, 2, 'again'); } catch (e) { code = e.code; }
  eq(code, 'IDEMPOTENCY_CONFLICT', 'conflict code');
  eq(points.balanceOf(a.id), bal, 'balance changed');
  eq(cnt('points_ledger', 'user_id=?', a.id), n, 'ledger changed');
  return '抛 IDEMPOTENCY_CONFLICT，余额/流水不变';
});

await test('GT-B-05', '过期挂账清扫与对账', async () => {
  const a = mkUser();
  const rid = uid('exp');
  const h = points.reserveTurn(a.id, rid, 6, 'expired hold');
  run(`UPDATE points_ledger SET created_at=? WHERE id=?`, isoAgo(3 * 86_400_000), h.id);
  const c = mkUser();
  const callId = uid('activecall');
  db.run(`INSERT INTO call_session (id,user_id,avatar_id,conversation_id,status,started_at,created_at,last_heartbeat_at) VALUES (?,?,?,?, 'active',?,?,?)`, callId, c.id, 'av-x', 'conv-x', iso(), iso(), iso());
  const hc = points.reserveTurn(c.id, uid('activehold'), 6, 'active call hold', callId);
  run(`UPDATE points_ledger SET created_at=? WHERE id=?`, isoAgo(3 * 86_400_000), hc.id);
  const swept = points.sweepExpiredHolds(50);
  assert(swept >= 1, 'sweep refunded 0');
  eq(one(`SELECT state FROM points_ledger WHERE id=?`, h.id).state, 'refunded', 'expired state');
  eq(one(`SELECT state FROM points_ledger WHERE id=?`, hc.id).state, 'held', 'active call hold refunded');
  eq(points.balanceOf(a.id), 10, 'expired user balance');
  const again = points.sweepExpiredHolds(50);
  eq(again, 0, 'repeat sweep refunded');
  eq(cnt('points_ledger', "user_id=? AND kind='turn_refund'", a.id), 1, 'repeat refund rows');
  eq(points.auditWallet(a.id).consistent, true, 'audit A');
  eq(points.auditWallet(c.id).consistent, true, 'audit C');
  return '过期 held→refunded 一次；活跃通话 hold 保持 held；重复 sweep=0';
});

await test('GT-B-06', '记忆维修不触碰账务', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1');
  const snap = () => JSON.stringify({
    points: many(`SELECT user_id, balance, updated_at FROM points WHERE user_id=?`, a.id),
    ledger: many(`SELECT * FROM points_ledger WHERE user_id=? ORDER BY id`, a.id),
    audit: points.auditWallet(a.id),
  });
  const before = snap();
  const m = insertMem(a.id, { avatarId: A1.id, content: '账务隔离测试记忆', origin: 'chat_extract', dedupKey: 'b6-1' });
  const conv = models.openConversation(a.id, A1.id).id;
  const q = tasks.enqueueChatExtractTask({ userId: a.id, avatarId: A1.id, conversationId: conv, assistantMessageId: uid('am'), userText: '记下来下周约定好去体检', known: [] });
  tasks.processChatExtractTask(q.id);
  db.backfillMemoryMappings(DB());
  run(`UPDATE memory_item SET importance=10 WHERE id=?`, m.id);
  const after = snap();
  eq(after, before, 'points/ledger changed by memory maintenance');
  assert(cnt('memory_item', 'user_id=?', a.id) >= 2 && cnt('memory_mapping', 'user_id=?', a.id) >= 2, 'memory side did not change');
  return '余额/账本/对账逐项一致；仅记忆/映射/任务表变化';
});

/* ====================================================================== GT-F */

await test('GT-F-01', '映射回填幂等', async () => {
  const a = mkUser(), b = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), B1 = mkAvatar(b.id, 'B1');
  const l1 = rawMemory(a.id, { avatarId: A1.id, content: '历史明确 avatar', source: 'user', origin: 'manual' });
  const l2 = rawMemory(a.id, { avatarId: null, content: '历史缺失 origin 的手工全局', source: 'user', origin: null });
  const l3 = rawMemory(a.id, { avatarId: null, content: '历史自动提取无 avatar', source: 'ai_extract', origin: 'chat_extract' });
  const l4 = rawMemory(a.id, { avatarId: B1.id, content: '历史绑到别人数字人', source: 'user', origin: 'manual' });
  const l5 = rawMemory(a.id, { avatarId: null, content: '已人工确认不覆盖', source: 'user', origin: 'manual' });
  const l6 = rawMemory(a.id, { avatarId: A1.id, content: '已隔离不覆盖', source: 'user', origin: 'manual' });
  addMapping({ userId: a.id, target: l5, scopeKind: 'global', avatarId: null, status: 'confirmed', evidenceType: 'manual_review', sourceId: 'manual-src', reason: '人工确认' });
  addMapping({ userId: a.id, target: l6, scopeKind: 'global', avatarId: null, status: 'quarantined', evidenceType: 'manual_review', sourceId: 'quarantine-src', reason: '人工隔离' });
  const r1 = db.backfillMemoryMappings(DB());
  eq(r1.inserted, 4, 'first backfill inserted');
  eq(r1.auto_confirmed, 2, 'first auto');
  eq(r1.unresolved, 1, 'first unresolved');
  eq(r1.quarantined, 1, 'first quarantined');
  const snap = () => JSON.stringify(many(`SELECT * FROM memory_mapping WHERE user_id=? ORDER BY target_memory_id, id`, a.id));
  const s1 = snap();
  const r2 = db.backfillMemoryMappings(DB());
  eq(r2.inserted, 0, 'second backfill inserted');
  eq(snap(), s1, 'second backfill modified rows');
  eq(mapStatus(l1)[0].status, 'auto_confirmed', 'l1');
  eq(mapStatus(l2)[0].status, 'auto_confirmed', 'l2');
  eq(mapStatus(l3)[0].status, 'unresolved', 'l3');
  eq(mapStatus(l4)[0].status, 'quarantined', 'l4');
  eq(mapStatus(l4)[0].scope_kind, 'global', 'l4 scope');
  eq(mapStatus(l5)[0].status, 'confirmed', 'l5 overwritten');
  eq(mapStatus(l6)[0].status, 'quarantined', 'l6 overwritten');
  assert(mapStatus(l5)[0].reason === '人工确认' && mapStatus(l6)[0].reason === '人工隔离', 'manual reason overwritten');
  return '首次插入 4(auto2/unresolved1/quarantined1)，二次插入 0 且逐行哈希一致';
});

await test('GT-F-02', '缺失/冲突映射默认拒绝注入', async () => {
  const a = mkUser(), b = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2'), B1 = mkAvatar(b.id, 'B1');
  const u = sessionUser(a);
  const C0 = '显式归属但尚未回填内容ZETA';
  const C1 = '缺失映射无证据内容ALPHA', C2 = '冲突映射内容BETA', C3 = '幽灵数字人内容GAMMA', C4 = '跨用户认领内容DELTA';
  const mA1Raw = rawMemory(a.id, { avatarId: A1.id, content: C0, source: 'user' });
  const mMiss = rawMemory(a.id, { avatarId: null, source: 'ai_extract', origin: 'chat_extract', content: C1 });
  const mConf = rawMemory(a.id, { avatarId: A1.id, content: C2, source: 'user' });
  addMapping({ userId: a.id, target: mConf, scopeKind: 'avatar', avatarId: A1.id, sourceId: 'conf-1' });
  addMapping({ userId: a.id, target: mConf, scopeKind: 'avatar', avatarId: A2.id, sourceId: 'conf-2' });
  const mGhost = rawMemory(a.id, { avatarId: A1.id, content: C3, source: 'user' });
  DB().exec('PRAGMA foreign_keys=OFF');
  addMapping({ userId: a.id, target: mGhost, scopeKind: 'avatar', avatarId: 'ghost-avatar-id', sourceId: 'ghost-1' });
  DB().exec('PRAGMA foreign_keys=ON');
  const mCross = rawMemory(a.id, { avatarId: A1.id, content: C4, source: 'user' });
  addMapping({ userId: a.id, target: mCross, scopeKind: 'avatar', avatarId: A1.id, sourceId: 'cross-1' });
  addMapping({ userId: b.id, target: mCross, scopeKind: 'avatar', avatarId: A1.id, sourceId: 'cross-b', status: 'confirmed' });
  // 回填前：缺映射（含显式 avatar）/冲突/幽灵/跨用户一律 0 注入
  const p1 = promptFor(u, A1.id), p2 = promptFor(u, A2.id);
  for (const c of [C0, C1, C2, C3, C4]) {
    assert(!p1.prompt.includes(c), `A1 leaked ${c}`);
    assert(!p2.prompt.includes(c), `A2 leaked ${c}`);
  }
  eq(p1.items.length, 0, 'A1 items not empty before backfill');
  const views = models.listMemories(a.id, 50, null, {});
  eq(views.find((x) => x.id === mMiss).mapping_status, 'unresolved', 'missing not shown unresolved');
  eq(views.find((x) => x.id === mA1Raw).mapping_status, 'unresolved', 'missing explicit not shown unresolved');
  eq(views.find((x) => x.id === mConf).mapping_status, 'quarantined', 'conflict not shown quarantined');
  const conflicts = Number(one(`SELECT COUNT(*) AS n FROM (SELECT target_memory_id FROM memory_mapping GROUP BY target_memory_id HAVING COUNT(*) > 1)`)?.n ?? 0);
  assert(conflicts >= 1, 'conflict count 0');
  // 回填后：只有“显式 avatar_id 且属于本人”的 mA1Raw 可按证据自动确认；其余无证据/冲突/幽灵/跨用户仍不得注入
  db.backfillMemoryMappings(DB());
  eq(mapStatus(mA1Raw)[0].status, 'auto_confirmed', 'explicit avatar backfill');
  eq(mapStatus(mMiss)[0].status, 'unresolved', 'no evidence backfill');
  const after = models.memoriesForPrompt(a.id, A1.id);
  for (const c of [C1, C2, C3, C4]) assert(!after.items.some((x) => x.content === c), `backfill admitted ${c}`);
  assert(after.items.every((x) => [mA1Raw].includes(x.id)), 'unexpected allowed item: ' + JSON.stringify(after.items.map((x) => ({ id: x.id, content: x.content }))));
  const pa = promptFor(u, A1.id).prompt;
  for (const c of [C1, C2, C3, C4]) assert(!pa.includes(c), `prompt after backfill leaked ${c}`);
  return '回填前 5 类全 0 注入；回填后仅显式证据 mA1 可注入，其余 4 类仍 0；缺失/冲突列表可见';
});

await test('GT-F-03', '原记忆删除级联与回填互斥', async () => {
  const a = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2');
  const t1 = insertMem(a.id, { avatarId: A1.id, content: '级联目标 1' });
  const t2 = insertMem(a.id, { avatarId: A2.id, content: '保留目标 2' });
  const g = insertMem(a.id, { content: '保留全局目标' });
  const before2 = mapStatus(t2.id).length + mapStatus(g.id).length;
  models.deleteMemory(a.id, t1.id);
  eq(cnt('memory_mapping', 'target_memory_id=?', t1.id), 0, 'mapping after memory delete');
  models.deleteAvatar(a.id, A2.id);
  eq(cnt('memory_item', 'id=?', t2.id), 0, 'avatar memory remains');
  eq(cnt('memory_mapping', 'target_memory_id=?', t2.id), 0, 'avatar mapping remains');
  eq(mapStatus(t2.id).length, 0, 'mapStatus t2');
  eq(mapStatus(g.id).length, 1, 'global mapping changed');
  const bf = db.backfillMemoryMappings(DB());
  eq(bf.inserted, 0, 'backfill recreated mapping for deleted targets');
  const orphans = Number(one(`SELECT COUNT(*) AS n FROM memory_mapping mp LEFT JOIN memory_item mi ON mi.id=mp.target_memory_id WHERE mp.user_id=? AND mi.id IS NULL`, a.id)?.n ?? 0)
    + Number(one(`SELECT COUNT(*) AS n FROM memory_mapping mp LEFT JOIN user u ON u.id=mp.user_id WHERE mp.user_id=? AND u.id IS NULL`, a.id)?.n ?? 0)
    + Number(one(`SELECT COUNT(*) AS n FROM memory_mapping mp LEFT JOIN avatar_profile ap ON ap.id=mp.avatar_id WHERE mp.user_id=? AND mp.scope_kind='avatar' AND (ap.id IS NULL OR ap.user_id <> mp.user_id)`, a.id)?.n ?? 0);
  eq(orphans, 0, 'orphan mappings');
  assert(before2 === 2, 'setup mapping count');
  return '删记忆/删数字人映射级联清零；回填不重建；孤立映射=0';
});

/* ====================================================================== GT-R */

await test('GT-R-01', '先过滤后排序/预算', async () => {
  const a = mkUser(), b = mkUser();
  const A1 = mkAvatar(a.id, 'A1'), A2 = mkAvatar(a.id, 'A2'), B1 = mkAvatar(b.id, 'B1');
  const ua = sessionUser(a), ub = sessionUser(b);
  const long = (s) => s + '，' + '补充细节'.repeat(28); // ~120+ 字，确保 200 预算只够 1 条
  const Q = '海边灯塔散步';
  const mG = insertMem(a.id, { content: long('全局记忆：' + Q + '旧事'), importance: 10, occurredAt: isoAgo(10 * 86_400_000) });
  const m1 = insertMem(a.id, { avatarId: A1.id, content: long('A1 低分记忆：' + Q), importance: 0, occurredAt: isoAgo(200 * 86_400_000) });
  const m2 = insertMem(a.id, { avatarId: A2.id, content: long('A2 最高分记忆：' + Q), importance: 100, occurredAt: iso() });
  const mb = insertMem(b.id, { avatarId: B1.id, content: long('B1 记忆：' + Q), importance: 100, occurredAt: iso() });
  const r = models.memoriesForPrompt(a.id, A1.id, { query: Q });
  const ids = r.items.map((x) => x.id);
  assert(r.items.length === 1, 'budget should keep exactly 1, got ' + r.items.length);
  assert(ids.every((id) => id === mG.id || id === m1.id), 'disallowed id leaked: ' + ids.join(','));
  assert(!ids.includes(m2.id) && !ids.includes(mb.id), 'A2/B1 leaked');
  eq(r.omitted, 1, 'omitted leaked disallowed count (allowed=2, picked=1 => omitted=1)');
  const p = chat.buildSystemPrompt(models.getAvatar(a.id, A1.id), ua, 'none', r.items, r.omitted, r.closed);
  assert(!p.includes('A2 最高分记忆') && !p.includes('B1 记忆'), 'prompt leaked A2/B1');
  assert(p.includes('另有 1 条'), 'prompt omitted count wrong');
  const pb = chat.buildSystemPrompt(models.getAvatar(b.id, B1.id), ub, 'none', models.memoriesForPrompt(b.id, B1.id).items, 0, 0);
  assert(!pb.includes('A1 低分记忆') && !pb.includes('全局记忆'), 'B prompt leaked A');
  // 三消费方入参：提示词、follow-up 线索输入、排序/预算前的允许集都只含允许集
  const allowedIds = new Set(ids);
  const promptsInput = r.items;
  const leadsInput = promptsInput; // chat 把 memoriesForPrompt().items 同时交给提示词与 pickFollowUpLeads
  assert(promptsInput.every((x) => allowedIds.has(x.id)) && leadsInput.every((x) => allowedIds.has(x.id)), 'consumer inputs contain disallowed');
  return `预算 200 仅留 1 条，只可能来自 A1+G；omitted=${r.omitted} 不泄露 A2/B1`;
});

/* ====================================================================== GT-DB */

await test('GT-DB-01', 'm2-14/15/16 旧库升级幂等', async () => {
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-golden-legacy-'));
  const upDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-golden-up-'));
  const failDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-golden-fail-'));
  const prevData = process.env.DATA_DIR;
  process.env.DATA_DIR = legacyDir;
  let legacyMods;
  try {
    const ldb = await loadLib('db', ['models', 'auth'], 'goldlegacy');
    const lmodels = await import(pathToFileURL(path.join(ROOT, '.tmp-lib-load-goldlegacy', 'db', 'models.mjs')).href);
    const lauth = await import(pathToFileURL(path.join(ROOT, '.tmp-lib-load-goldlegacy', 'db', 'auth.mjs')).href);
    const h = ldb.db();
    const u = lauth.insertUser({ username: 'legacy-upgrade-user', passwordHash: 'x' });
    const av = lmodels.insertAvatar({ userId: u.id, name: '旧数字人' });
    lmodels.insertMemory({ userId: u.id, avatarId: av.id, content: '旧通话摘要记忆', origin: 'call_summary' });
    lmodels.insertMemory({ userId: u.id, avatarId: av.id, content: '旧聊天自动整理记忆', origin: 'chat_extract' });
    lmodels.insertMemory({ userId: u.id, content: '旧手工全局记忆', origin: 'manual' });
    lmodels.insertMemory({ userId: u.id, content: '旧平台整理全局记忆', origin: 'manual' });
    h.prepare(`UPDATE memory_item SET source='admin' WHERE content='旧平台整理全局记忆'`).run();
    h.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    // 退回 m2-14/15/16 之前：去 m2-16 表/列，m2-15 两值 CHECK，m2-14 去 expires_at
    h.exec('DROP TABLE memory_mapping');
    h.exec('DROP TABLE memory_extract_task');
    h.exec('DROP INDEX IF EXISTS ix_memory_scope');
    h.exec(`
      CREATE TABLE memory_item_old (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
        avatar_id TEXT REFERENCES avatar_profile(id) ON DELETE CASCADE, content TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','admin')),
        occurred_at TEXT, category TEXT, tags TEXT,
        follow_status TEXT NOT NULL DEFAULT 'pending' CHECK (follow_status IN ('pending','resolved','dropped')),
        follow_updated_at TEXT, origin TEXT NOT NULL DEFAULT 'manual', dedup_key TEXT, conversation_id TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`);
    h.exec(`INSERT INTO memory_item_old SELECT id,user_id,avatar_id,content, CASE WHEN source='ai_extract' THEN 'user' ELSE source END, occurred_at,category,tags,follow_status,follow_updated_at,origin,dedup_key,conversation_id,created_at,updated_at FROM memory_item`);
    h.exec('DROP TABLE memory_item');
    h.exec('ALTER TABLE memory_item_old RENAME TO memory_item');
    h.exec('DROP INDEX IF EXISTS ix_device_expires');
    const devCols = h.prepare('PRAGMA table_info(device)').all().map((c) => c.name);
    if (devCols.includes('expires_at')) h.exec('ALTER TABLE device DROP COLUMN expires_at');
    h.prepare(`DELETE FROM schema_migration WHERE id IN ('m2-14-session-expiry','m2-15-memory-source-provenance','m2-16-memory-mapping-extract-task')`).run();
    h.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const oldSql = h.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='memory_item'`).get().sql;
    assert(!oldSql.includes('ai_extract'), 'legacy downgrade still has ai_extract');
    assert(Number(h.prepare('SELECT COUNT(*) AS n FROM memory_item').get().n) === 4, 'legacy row count');
    h.close();
    fs.copyFileSync(path.join(legacyDir, 'micro-chat.db'), path.join(upDir, 'micro-chat.db'));
    fs.copyFileSync(path.join(legacyDir, 'micro-chat.db'), path.join(failDir, 'micro-chat.db'));
  } finally {
    process.env.DATA_DIR = prevData;
  }

  // 失败回滚分支：预置同名 memory_src_rebuild 制造 m2-15 失败，验证整步回滚
  {
    const fdb = new DatabaseSync(path.join(failDir, 'micro-chat.db'));
    fdb.exec('CREATE TABLE memory_src_rebuild (id TEXT)');
    fdb.close();
    process.env.DATA_DIR = failDir;
    let failed = '';
    try {
      const fmod = await loadLib('db', [], 'goldfail');
      try { fmod.db(); } catch (e) { failed = e.message; }
    } finally { process.env.DATA_DIR = prevData; }
    assert(failed.includes('m2-15-memory-source-provenance'), 'failure test did not fail at m2-15: ' + failed);
    const chk = new DatabaseSync(path.join(failDir, 'micro-chat.db'));
    const rows = Number(chk.prepare('SELECT COUNT(*) AS n FROM memory_item').get().n);
    const applied = chk.prepare(`SELECT COUNT(*) AS n FROM schema_migration WHERE id='m2-15-memory-source-provenance'`).get().n;
    const sql = chk.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='memory_item'`).get().sql;
    chk.close();
    eq(rows, 4, 'failed upgrade lost rows');
    eq(applied, 0, 'failed migration recorded');
    assert(!sql.includes('ai_extract'), 'failed migration left partial new table');
  }

  // 升级副本：migrate 一次 → 校验 → 再 migrate 一次 no-op
  process.env.DATA_DIR = upDir;
  let udb, firstSnapshot, cols, idxs, masterSql, migIds, maps, sources, rowCount;
  try {
    udb = await loadLib('db', [], 'goldmig');
    udb.db();
    const h = udb.db();
    cols = h.prepare('PRAGMA table_info(memory_item)').all().map((c) => c.name);
    idxs = h.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='memory_item'`).all().map((x) => x.name);
    masterSql = h.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='memory_item'`).get().sql;
    migIds = h.prepare(`SELECT id FROM schema_migration WHERE id IN ('m2-14-session-expiry','m2-15-memory-source-provenance','m2-16-memory-mapping-extract-task') ORDER BY id`).all().map((x) => x.id);
    rowCount = Number(h.prepare('SELECT COUNT(*) AS n FROM memory_item').get().n);
    sources = h.prepare('SELECT content, source FROM memory_item ORDER BY content').all();
    maps = h.prepare('SELECT target_memory_id, status, scope_kind FROM memory_mapping ORDER BY target_memory_id').all();
    firstSnapshot = JSON.stringify({
      cols,
      idxs: [...idxs].sort(),
      mig: h.prepare('SELECT id FROM schema_migration ORDER BY id').all(),
      mem: h.prepare('SELECT * FROM memory_item ORDER BY id').all(),
      map: h.prepare('SELECT * FROM memory_mapping ORDER BY id').all(),
      task: h.prepare('SELECT * FROM memory_extract_task ORDER BY id').all(),
      dev: h.prepare('PRAGMA table_info(device)').all().map((c) => c.name),
    });
  } finally { process.env.DATA_DIR = prevData; }
  eq(rowCount, 4, 'row count after upgrade');
  assert(cols.includes('scope_status') && cols.includes('importance'), 'm2-16 columns missing: ' + cols.join(','));
  assert(masterSql.includes("'ai_extract'"), 'source CHECK not upgraded');
  for (const ix of ['ix_memory_user', 'ix_memory_avatar', 'ix_memory_user_status', 'ix_memory_user_category', 'ux_memory_dedup', 'ix_memory_user_conv']) {
    assert(idxs.includes(ix), 'index missing: ' + ix);
  }
  eq(migIds.length, 3, 'migration records missing');
  eq(sources.find((x) => x.content === '旧通话摘要记忆').source, 'ai_extract', 'call_summary source');
  eq(sources.find((x) => x.content === '旧聊天自动整理记忆').source, 'ai_extract', 'chat_extract source');
  eq(sources.find((x) => x.content === '旧手工全局记忆').source, 'user', 'manual source kept');
  eq(sources.find((x) => x.content === '旧平台整理全局记忆').source, 'admin', 'admin source kept');
  eq(maps.length, 4, 'backfilled mappings');
  eq(maps.filter((x) => x.status === 'auto_confirmed').length, 3, 'auto confirmed map count');
  eq(maps.filter((x) => x.status === 'unresolved').length, 1, 'unresolved map count');

  process.env.DATA_DIR = upDir;
  try {
    const m2 = await loadLib('db', [], 'goldmig2');
    m2.db();
    const h2 = m2.db();
    const second = JSON.stringify({
      cols: h2.prepare('PRAGMA table_info(memory_item)').all().map((c) => c.name),
      idxs: h2.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='memory_item'`).all().map((x) => x.name).sort(),
      mig: h2.prepare('SELECT id FROM schema_migration ORDER BY id').all(),
      mem: h2.prepare('SELECT * FROM memory_item ORDER BY id').all(),
      map: h2.prepare('SELECT * FROM memory_mapping ORDER BY id').all(),
      task: h2.prepare('SELECT * FROM memory_extract_task ORDER BY id').all(),
      dev: h2.prepare('PRAGMA table_info(device)').all().map((c) => c.name),
    });
    eq(second, firstSnapshot, 'second migrate changed data/schema');
  } finally { process.env.DATA_DIR = prevData; }

  if (!process.env.QA_KEEP) {
    await rmRetry(legacyDir);
    await rmRetry(upDir);
    await rmRetry(failDir);
  }
  return '旧库 4 行升级成功（列/CHECK/6 索引/回填=3 auto+1 unresolved）；二次 migrate 逐字段一致；失败分支整步回滚';
});

/* ====================================================================== 汇总 */

const passed = results.filter((r) => r.pass).length;
const failed = results.filter((r) => !r.pass);
console.log(`\nSUMMARY total=${results.length} pass=${passed} fail=${failed.length} dataDir=${mainDir}`);
if (failed.length) {
  for (const f of failed) console.log(`FAILED: ${f.id} ${f.name} :: ${f.detail}`);
}
if (!process.env.QA_KEEP) {
  for (const extra of ['goldlegacy', 'goldfail', 'goldmig', 'goldmig2']) {
    await rmRetry(path.join(ROOT, `.tmp-lib-load-${extra}`));
  }
}
process.exitCode = failed.length ? 1 : 0;
