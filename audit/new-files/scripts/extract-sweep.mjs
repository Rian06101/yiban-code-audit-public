#!/usr/bin/env node
/**
 * 独立聊天提取任务恢复扫描（S-03）。
 *
 *   npm run sweep:extract                 # 默认最多扫 20 条
 *   npm run sweep:extract -- --limit=50   # 批次上限（1..200）
 *   node scripts/extract-sweep.mjs --json
 *
 * 只复用 lib/extract-tasks.ts 的 sweepExtractTasks：
 *   · 批次限制：LIMIT + 上限 200，避免一次扫全表；
 *   · 租约校验：只接管 pending 或 lease_expires_at<=now 的过期 leased，claim 时校验 token；
 *   · 重试上限：attempts < max_attempts，失败由 failExtractTask 退避或转 dead；
 *   · 死信处理：耗尽次数的未终态任务由 reapExhaustedTasks 置 dead 并清 payload_json。
 * 不做任何复杂调度，不依赖服务进程是否活着；可由 crontab 定时调用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadDotEnv, loadLib, ROOT } from './tslib.mjs';

const argv = process.argv.slice(2);
const json = argv.includes('--json');
const numArg = (name, def) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  const n = hit ? Number(hit.split('=')[1]) : def;
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : def;
};
const limit = Math.min(200, Math.max(1, numArg('limit', 20)));
const leaseMsArg = argv.find((a) => a.startsWith('--lease-ms='));
const leaseMs = leaseMsArg && Number(leaseMsArg.split('=')[1]) > 0 ? Math.trunc(Number(leaseMsArg.split('=')[1])) : undefined;

loadDotEnv();
const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const dbFile = path.join(dataDir, 'micro-chat.db');
if (!fs.existsSync(dbFile)) {
  console.error(`找不到数据库：${dbFile}\n先在项目目录启动一次服务让它建库，再来跑提取任务恢复扫描。`);
  process.exit(2);
}

// m2-16 之前没有 memory_extract_task 表；给出明确提示，避免静默扫空表。
{
  const d = new DatabaseSync(dbFile, { readOnly: true });
  const mig = d.prepare(`SELECT id FROM schema_migration WHERE id='m2-16-memory-mapping-extract-task'`).get();
  const tbl = d.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='memory_extract_task'`).get();
  d.close();
  if (!mig || !tbl) {
    console.error(
      `库里还没有 memory_extract_task（迁移 m2-16-memory-mapping-extract-task 未执行）。\n` +
        `启动一次新版本服务（或跑 npm run retention）让 lib/db.ts 的迁移登记后，再来跑这个任务。`,
    );
    process.exit(2);
  }
}

try {
  const tasks = await loadLib('extract-tasks', [], 'extractSweep');
  const r = tasks.sweepExtractTasks({ limit, leaseMs });
  const stats = tasks.extractTaskStats();
  if (json) {
    console.log(JSON.stringify({ ...r, limit, lease_ms: leaseMs ?? null, stats }));
    process.exit(0);
  }
  console.log(`聊天提取任务恢复扫描 ${new Date().toISOString()}`);
  console.log('—'.repeat(56));
  console.log(`本轮扫描：${r.scanned}（批次上限 ${limit}）`);
  console.log(`完成：${r.done}　待重试：${r.pending}　跳过：${r.skipped}　耗尽/死信：${r.dead}`);
  console.log(`新增记忆：${r.inserted}　业务跳过：not_found=${r.business_skips.not_found} duplicate=${r.business_skips.duplicate} limit=${r.business_skips.limit}`);
  console.log(`当前任务：pending=${stats.pending} leased=${stats.leased} done=${stats.done} dead=${stats.dead}`);
  if (!r.scanned && !r.dead) console.log('本轮没有可恢复的提取任务。');
  process.exit(0);
} catch (e) {
  console.error(`提取任务恢复扫描失败：${e instanceof Error ? e.stack ?? e.message : String(e)}`);
  process.exit(1);
}
