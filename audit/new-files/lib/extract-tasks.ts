/**
 * 记忆提取任务（阶段3第2项前置之后 · 上线前维修）：
 *   把聊天自动整理（chat_extract）与通话摘要（call_summary）的异步工作收口到持久化任务表
 *   memory_extract_task，提供：唯一键幂等入队、原子认领、lease_token 代际号、租约过期接管、
 *   有限重试与 dead 死信、失败退避、以及「校验 token + 写记忆 + 标记 done」同一事务提交。
 *
 * 设计不变量（对应前置报告 C 节）：
 *   1) UNIQUE(task_type, source_ref)：同一来源只建一个任务；
 *   2) 认领是单条条件 UPDATE（BEGIN IMMEDIATE 下），多进程同时认领只有一个 changes=1；
 *   3) 每次认领 lease_token + 1、attempts + 1，并写入 lease_expires_at；
 *   4) 提交 / 失败回写全部带 WHERE lease_token=? 守卫；旧代际（迟到的旧进程）永远改不动新状态；
 *   5) 提交事务里先守卫 UPDATE ... SET status='done'，不命中就抛 LeaseLostError 整笔回滚，一条记忆都不写；
 *   6) 记忆写入仍走 models.insertMemory 唯一入口，ux_memory_dedup 二次兜底；
 *   7) 终态 done/dead 时清空 payload_json（不给长期库留用户原文），失败只留截断后的 last_error。
 */
import { newId } from './crypto';
import { all, get, nowIso, run, tx } from './db';
import { config } from './config';
import { AppError } from './errors';
import { countMemories, insertMemory } from './models';
import { EXTRACT_ORIGIN, EXTRACT_PER_TURN, extractChatNotes, noteDedupKey } from './yiban-memory';

export type ExtractTaskType = 'chat_extract' | 'call_summary';
export type ExtractTaskStatus = 'pending' | 'leased' | 'done' | 'dead';

export type ExtractTaskRow = {
  id: string;
  user_id: string;
  avatar_id: string | null;
  conversation_id: string | null;
  call_id: string | null;
  task_type: ExtractTaskType;
  source_ref: string;
  origin: string;
  payload_json: string | null;
  status: ExtractTaskStatus;
  attempts: number;
  max_attempts: number;
  lease_token: number;
  lease_owner: string | null;
  lease_expires_at: string | null;
  next_run_at: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
};

export class LeaseLostError extends Error {
  constructor(taskId: string) {
    super(`extract task lease lost: ${taskId}`);
    this.name = 'LeaseLostError';
  }
}

/** 允许被显式跳过并计数的业务冲突；临时故障走有限重试，永久性错误直接死信，租约丢失返回 lost。 */
export type ExtractBusinessSkip = 'not_found' | 'duplicate' | 'limit';
export type ExtractErrorClass = 'lease_lost' | 'business_not_found' | 'business_duplicate' | 'business_limit' | 'transient' | 'permanent';

/** 任务异常分类（S-01）：只按错误类型/错误码/已知 SQLite 文案判断，不根据错误正文猜业务。 */
export function classifyExtractError(error: unknown): ExtractErrorClass {
  if (error instanceof LeaseLostError) return 'lease_lost';
  if (error instanceof AppError) {
    if (error.code === 'NOT_FOUND') return 'business_not_found';
    if (error.code === 'IDEMPOTENCY_CONFLICT') return 'business_duplicate';
    if (error.code === 'VALIDATION_FAILED' && error.details?.some((d) => d.issue === 'memory_limit')) return 'business_limit';
    if (error.code === 'VALIDATION_FAILED' || error.code === 'FORBIDDEN' || error.code === 'UNAUTHORIZED') return 'permanent';
  }
  const msg = String((error as Error)?.message ?? error ?? '');
  const code = String((error as { code?: unknown })?.code ?? '');
  if (/UNIQUE constraint failed:\s*memory_item\b/i.test(msg)) return 'business_duplicate';
  if (error instanceof SyntaxError || error instanceof TypeError) return 'permanent';
  if (/SQLITE_(BUSY|LOCKED|IOERR|FULL|PROTOCOL)|SQLITE_BUSY|database (table )?is locked/i.test(`${code} ${msg}`)) return 'transient';
  // 未识别的异常按“临时故障”处理，但仍受 max_attempts 上限约束（耗尽即 dead），绝不无限重试
  return 'transient';
}

export type ChatExtractResult = {
  status: 'done' | 'pending' | 'dead' | 'skipped';
  inserted: number;
  business_skips: { not_found: number; duplicate: number; limit: number };
  error_kind?: ExtractErrorClass | 'lost' | 'none';
  error?: string;
  reason?: 'not_claimed' | 'lease_lost' | 'done' | 'pending' | 'dead';
};

/** 租约时长：必须覆盖单次模型调用超时 + 余量；测试可用 YIBAN_EXTRACT_LEASE_MS 压缩到毫秒级 */
export function leaseTtlMs(): number {
  const n = Number(process.env.YIBAN_EXTRACT_LEASE_MS ?? '');
  if (Number.isFinite(n) && n > 0) return Math.max(10, Math.trunc(n));
  return 120_000;
}

function retryBaseMs(): number {
  const n = Number(process.env.YIBAN_EXTRACT_RETRY_BASE_MS ?? '');
  if (Number.isFinite(n) && n >= 0) return Math.max(0, Math.trunc(n));
  return 5_000;
}

function retryCapMs(): number {
  const n = Number(process.env.YIBAN_EXTRACT_RETRY_CAP_MS ?? '');
  if (Number.isFinite(n) && n > 0) return Math.max(1, Math.trunc(n));
  return 300_000;
}

const WORKER_ID = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

/** 单条任务状态（只按 id；调用方必须自己保证 id 来自归属校验后的入队/扫描） */
export function getExtractTask(id: string): ExtractTaskRow | undefined {
  return get(`SELECT * FROM memory_extract_task WHERE id=?`, id) as unknown as ExtractTaskRow | undefined;
}

export function getExtractTaskBySource(taskType: ExtractTaskType, sourceRef: string): ExtractTaskRow | undefined {
  return get(`SELECT * FROM memory_extract_task WHERE task_type=? AND source_ref=?`, taskType, sourceRef) as unknown as ExtractTaskRow | undefined;
}

/** 幂等入队：UNIQUE(task_type, source_ref) + INSERT OR IGNORE；重复触发不产生第二个任务 */
export function enqueueExtractTask(input: {
  userId: string;
  avatarId: string | null;
  conversationId?: string | null;
  callId?: string | null;
  taskType: ExtractTaskType;
  sourceRef: string;
  origin: string;
  payload?: unknown;
  maxAttempts?: number;
  /** 测试/恢复场景可指定已有 attempts（历史回填用） */
  attempts?: number;
  nextRunAt?: string;
  id?: string;
}): { id: string; created: boolean } {
  const ts = nowIso();
  const id = input.id ?? newId();
  const payload = input.payload === undefined ? null : JSON.stringify(input.payload).slice(0, 16_000);
  const r = run(
    `INSERT OR IGNORE INTO memory_extract_task
       (id, user_id, avatar_id, conversation_id, call_id, task_type, source_ref, origin, payload_json,
        status, attempts, max_attempts, lease_token, next_run_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?, 'pending', ?, ?, 0, ?, ?, ?)`,
    id,
    input.userId,
    input.avatarId,
    input.conversationId ?? null,
    input.callId ?? null,
    input.taskType,
    input.sourceRef,
    input.origin,
    payload,
    Math.max(0, Math.trunc(input.attempts ?? 0)),
    Math.max(1, Math.trunc(input.maxAttempts ?? 3)),
    input.nextRunAt ?? ts,
    ts,
    ts,
  );
  if (Number(r.changes) === 1) return { id, created: true };
  const existing = getExtractTaskBySource(input.taskType, input.sourceRef);
  return { id: existing?.id ?? id, created: false };
}

/** 原子认领：单条条件 UPDATE；成功返回本次代际号 token 与认领后的任务行，失败 null */
export function claimExtractTask(
  taskId: string,
  opts: { workerId?: string; leaseMs?: number } = {},
): { id: string; token: number; attempts: number; task: ExtractTaskRow } | null {
  const ttl = Math.max(10, Math.trunc(opts.leaseMs ?? leaseTtlMs()));
  const worker = opts.workerId ?? WORKER_ID;
  return tx(() => {
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const until = new Date(nowMs + ttl).toISOString();
    const r = run(
      `UPDATE memory_extract_task
          SET status='leased', lease_token=lease_token+1, lease_owner=?, lease_expires_at=?,
              attempts=attempts+1, updated_at=?
        WHERE id=?
          AND next_run_at<=?
          AND attempts < max_attempts
          AND (status='pending' OR (status='leased' AND lease_expires_at IS NOT NULL AND lease_expires_at<=?))`,
      worker,
      until,
      now,
      taskId,
      now,
      now,
    );
    if (Number(r.changes) !== 1) return null;
    const task = getExtractTask(taskId);
    if (!task || task.status !== 'leased') return null;
    return { id: taskId, token: Number(task.lease_token), attempts: Number(task.attempts), task };
  });
}

/**
 * 提交事务：先以 lease_token + 租约未过期守卫把任务置 done，再在同一事务里执行 fn（写记忆等）。
 * 守卫不命中或 fn 抛错 → 整笔回滚（记忆一行都不会落库）。fn 内可继续调用 insertMemory（嵌套 tx 复用外层）。
 */
export function commitExtractTask<T>(taskId: string, token: number, fn: () => T): T {
  return tx(() => {
    const now = nowIso();
    const r = run(
      `UPDATE memory_extract_task
          SET status='done', lease_owner=NULL, lease_expires_at=NULL, payload_json=NULL,
              last_error=NULL, finished_at=?, updated_at=?
        WHERE id=? AND status='leased' AND lease_token=? AND lease_expires_at IS NOT NULL AND lease_expires_at > ?`,
      now,
      now,
      taskId,
      token,
      now,
    );
    if (Number(r.changes) !== 1) throw new LeaseLostError(taskId);
    return fn();
  });
}

/**
 * 失败回写：只有仍持有当前 lease_token 的进程能回写（旧代际 changes=0，绝不覆盖新状态）。
 * attempts 已在认领时 +1；未耗尽 → pending + 指数退避；耗尽 → dead 死信（清空 payload）。
 */
export function failExtractTask(taskId: string, token: number, error: unknown, opts: { permanent?: boolean } = {}): ExtractTaskStatus | 'lost' {
  const msg = String((error as Error)?.message ?? error ?? 'unknown').slice(0, 240);
  const permanent = opts.permanent === true;
  return tx(() => {
    const row = getExtractTask(taskId);
    if (!row || row.status !== 'leased' || Number(row.lease_token) !== Number(token)) return 'lost';
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const attempts = Math.max(0, Number(row.attempts));
    const maxAttempts = Math.max(1, Number(row.max_attempts));
    if (permanent || attempts >= maxAttempts) {
      const r = run(
        `UPDATE memory_extract_task
            SET status='dead', lease_owner=NULL, lease_expires_at=NULL, payload_json=NULL,
                last_error=?, finished_at=?, updated_at=?
          WHERE id=? AND status='leased' AND lease_token=?`,
        msg,
        now,
        now,
        taskId,
        token,
      );
      return Number(r.changes) === 1 ? 'dead' : 'lost';
    }
    const backoff = Math.min(retryCapMs(), retryBaseMs() * 2 ** Math.max(0, attempts - 1));
    const next = new Date(nowMs + backoff).toISOString();
    const r = run(
      `UPDATE memory_extract_task
          SET status='pending', next_run_at=?, last_error=?, lease_owner=NULL, lease_expires_at=NULL, updated_at=?
        WHERE id=? AND status='leased' AND lease_token=?`,
      next,
      msg,
      now,
      taskId,
      token,
    );
    return Number(r.changes) === 1 ? 'pending' : 'lost';
  });
}

/** 把 attempts 已耗尽且不在有效租约中的未终态任务置 dead（扫描器的死信收口） */
function reapExhaustedTasks(now: string): number {
  return Number(
    run(
      `UPDATE memory_extract_task
          SET status='dead', lease_owner=NULL, lease_expires_at=NULL, payload_json=NULL,
              last_error=COALESCE(last_error, 'attempts_exhausted'), finished_at=?, updated_at=?
        WHERE status IN ('pending','leased')
          AND attempts >= max_attempts
          AND (status='pending' OR lease_expires_at IS NULL OR lease_expires_at <= ?)`,
      now,
      now,
      now,
    ).changes,
  );
}

export type ChatTaskPayload = { userText: string; known: string[] };

/** 聊天入口用：入队 chat_extract 任务并安排异步执行（唯一键 = assistant message id） */
export function enqueueChatExtractTask(input: {
  userId: string;
  avatarId: string;
  conversationId: string;
  assistantMessageId: string;
  userText: string;
  known: string[];
  maxAttempts?: number;
}): { id: string; created: boolean } {
  return enqueueExtractTask({
    userId: input.userId,
    avatarId: input.avatarId,
    conversationId: input.conversationId,
    taskType: 'chat_extract',
    sourceRef: input.assistantMessageId,
    origin: EXTRACT_ORIGIN,
    payload: { userText: input.userText, known: input.known.slice(0, 200) } satisfies ChatTaskPayload,
    maxAttempts: input.maxAttempts ?? 2,
  });
}

/** 执行一条聊天提取任务（详细结果）：认领 → 纯规则计算（事务外）→ 校验 token + 写记忆 + done（同一事务） */
export function processChatExtractTaskDetailed(taskId: string, opts: { leaseMs?: number } = {}): ChatExtractResult {
  const empty = () => ({ not_found: 0, duplicate: 0, limit: 0 });
  const claimed = claimExtractTask(taskId, { leaseMs: opts.leaseMs });
  if (!claimed) return { status: 'skipped', inserted: 0, business_skips: empty(), error_kind: 'none', reason: 'not_claimed' };
  const { token, task } = claimed;
  const committed = { inserted: 0, business_skips: empty() };
  try {
    const payload = (task.payload_json ? JSON.parse(task.payload_json) : {}) as Partial<ChatTaskPayload>;
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('invalid extract payload');
    const userText = String(payload.userText ?? '');
    const known = Array.isArray(payload.known) ? payload.known.map((x) => String(x ?? '')) : [];
    const notes = userText ? extractChatNotes(userText, known, EXTRACT_PER_TURN) : [];
    commitExtractTask(taskId, token, () => {
      for (const n of notes) {
        if (countMemories(task.user_id, task.avatar_id) >= config.limits.memoryItems) {
          committed.business_skips.limit += 1;
          continue;
        }
        try {
          insertMemory({
            userId: task.user_id,
            avatarId: task.avatar_id,
            conversationId: task.conversation_id,
            content: n.content,
            category: n.category,
            tags: n.tags.join(','),
            followStatus: 'pending',
            origin: EXTRACT_ORIGIN,
            dedupKey: noteDedupKey(task.avatar_id ?? '', n.content),
          });
          committed.inserted += 1;
        } catch (e) {
          const cls = classifyExtractError(e);
          if (cls === 'business_not_found') {
            committed.business_skips.not_found += 1;
            continue;
          }
          if (cls === 'business_duplicate') {
            committed.business_skips.duplicate += 1;
            continue;
          }
          if (cls === 'business_limit') {
            committed.business_skips.limit += 1;
            continue;
          }
          // 临时故障/永久错误/租约丢失：抛出，让 commitExtractTask 整笔回滚（前面的插入一条都不留）
          throw e;
        }
      }
    });
    return { status: 'done', ...committed, error_kind: 'none', reason: 'done' };
  } catch (e) {
    const cls = classifyExtractError(e);
    if (cls === 'lease_lost') {
      return { status: 'skipped', inserted: 0, business_skips: empty(), error_kind: 'lease_lost', error: String((e as Error)?.message ?? e).slice(0, 240), reason: 'lease_lost' };
    }
    const permanent = cls === 'permanent' || cls.startsWith('business_');
    const st = failExtractTask(taskId, token, e, { permanent });
    const status: 'done' | 'pending' | 'dead' | 'skipped' = st === 'dead' ? 'dead' : st === 'lost' ? 'skipped' : 'pending';
    return {
      status,
      inserted: 0,
      business_skips: empty(),
      error_kind: st === 'lost' ? 'lost' : cls,
      error: String((e as Error)?.message ?? e).slice(0, 240),
      reason: status === 'dead' ? 'dead' : status === 'pending' ? 'pending' : 'lease_lost',
    };
  }
}

/** 兼容既有调用：只返回状态字符串；需要插入/业务跳过计数请用 processChatExtractTaskDetailed */
export function processChatExtractTask(taskId: string, opts: { leaseMs?: number } = {}): 'done' | 'pending' | 'dead' | 'skipped' {
  return processChatExtractTaskDetailed(taskId, opts).status;
}

/** 入队后异步唤醒（setTimeout(...,0) 挂在本轮 done 之后；失败只记日志，由扫描器兜底） */
export function scheduleChatExtractTask(taskId: string): void {
  setTimeout(() => {
    try {
      processChatExtractTask(taskId);
    } catch (e) {
      console.warn('[micro-chat] chat extract task failed', (e as Error).message.slice(0, 120));
    }
  }, 0);
}

/**
 * 恢复扫描：把可运行/租约过期的 chat_extract 任务逐条认领执行；耗尽次数的未终态任务置 dead。
 * 通话任务由 lib/call-summary.ts 的队列负责（避免循环依赖）。
 */
export type SweepExtractResult = {
  dead: number;
  scanned: number;
  done: number;
  pending: number;
  skipped: number;
  inserted: number;
  business_skips: { not_found: number; duplicate: number; limit: number };
};

export function sweepExtractTasks(opts: { limit?: number; leaseMs?: number } = {}): SweepExtractResult {
  const limit = Math.min(200, Math.max(1, Math.trunc(opts.limit ?? 20)));
  const now = nowIso();
  const dead = reapExhaustedTasks(now);
  const rows = all(
    `SELECT id FROM memory_extract_task
      WHERE task_type='chat_extract'
        AND attempts < max_attempts
        AND next_run_at <= ?
        AND (status='pending' OR (status='leased' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?))
      ORDER BY next_run_at, created_at LIMIT ?`,
    now,
    now,
    limit,
  ) as { id: string }[];
  const out: SweepExtractResult = {
    dead,
    scanned: rows.length,
    done: 0,
    pending: 0,
    skipped: 0,
    inserted: 0,
    business_skips: { not_found: 0, duplicate: 0, limit: 0 },
  };
  for (const r of rows) {
    const res = processChatExtractTaskDetailed(r.id, { leaseMs: opts.leaseMs });
    out[res.status] += 1;
    out.inserted += res.inserted;
    out.business_skips.not_found += res.business_skips.not_found;
    out.business_skips.duplicate += res.business_skips.duplicate;
    out.business_skips.limit += res.business_skips.limit;
  }
  return out;
}

export type StartupExtractRecoveryResult =
  | { ran: false; reason: 'build_or_export' | 'disabled' }
  | ({ ran: true } & SweepExtractResult);

/** 服务启动时的小批量恢复：只由 instrumentation 显式调用；导入本模块本身零副作用，绝不自动扫描。 */
export function startupExtractRecovery(opts: { limit?: number; leaseMs?: number; env?: NodeJS.ProcessEnv } = {}): StartupExtractRecoveryResult {
  const env = opts.env ?? process.env;
  const phase = String(env.NEXT_PHASE ?? '');
  if (phase === 'phase-production-build' || phase === 'phase-export') return { ran: false, reason: 'build_or_export' };
  if (String(env.EXTRACT_STARTUP_RECOVERY ?? '').toLowerCase() === '0' || String(env.EXTRACT_STARTUP_RECOVERY ?? '').toLowerCase() === 'false') {
    return { ran: false, reason: 'disabled' };
  }
  const limit = Math.min(20, Math.max(1, Math.trunc(opts.limit ?? 10)));
  return { ran: true, ...sweepExtractTasks({ limit, leaseMs: opts.leaseMs }) };
}

/** 用户删除会话/消息时同步清掉关联任务里的原文；pending/leased 任务会被保留用于重试，仅在数据被删除时清 payload。 */
export function clearExtractTaskPayloadForConversation(conversationId: string): number {
  return Number(
    run(
      `UPDATE memory_extract_task SET payload_json=NULL, updated_at=? WHERE conversation_id=? AND payload_json IS NOT NULL`,
      nowIso(),
      conversationId,
    ).changes,
  );
}

export function clearExtractTaskPayloadForSourceRefs(sourceRefs: string[]): number {
  const ids = [...new Set(sourceRefs.filter(Boolean))];
  let n = 0;
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    n += Number(
      run(
        `UPDATE memory_extract_task SET payload_json=NULL, updated_at=? WHERE payload_json IS NOT NULL AND source_ref IN (${chunk.map(() => '?').join(',')})`,
        nowIso(),
        ...chunk,
      ).changes,
    );
  }
  return n;
}

/** 任务计数（可观测/测试用；不含任何正文） */
export function extractTaskStats(): Record<ExtractTaskStatus, number> {
  const out: Record<ExtractTaskStatus, number> = { pending: 0, leased: 0, done: 0, dead: 0 };
  for (const r of all(`SELECT status, COUNT(*) AS n FROM memory_extract_task GROUP BY status`) as { status: ExtractTaskStatus; n: number }[]) {
    if (r.status in out) out[r.status] = Number(r.n);
  }
  return out;
}
