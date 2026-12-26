# 第二轮审查 · 需要进一步核查的问题清单（OPEN-ISSUES）

- 审查轮次：`2026-12-25-stage3-s01-s05` 第二轮审查（round2）
- 交付日期：2026-12-26
- 来源：本轮 `CODE-CONTEXT.md` 第五节「标注为"需要进一步核查"的条目清单」（原文第 3581–3593 行）
- 整理口径：以下 9 条结论**原样照抄**，未改写、未补充推测；编号与原文一致
- 性质：以下条目均为只读导出方明确标注「无法确认、待核查」的事项，**不是已确认的缺陷结论**；本轮未执行任何测试

## 一、第五节原文（逐字照抄，CODE-CONTEXT.md 第 3583–3593 行）

以下条目本次只读导出**无法确认**，明确标为待核查，未写成事实：

1. 生产 `.env` 是否调高 `MEMORY_PROMPT_MAX_CHARS` / `TEXT_MAX_CHARS`，从而让 `payload_json` 的 16_000 字符截断（extract-tasks.ts L135）真正可达。本任务不读取 `.env`。
2. `memory_extract_task` 中 `avatar_id IS NULL` 的历史任务行是否存在（决定"删数字人靠 FK 级联清任务"的覆盖面，A9）。
3. 生产库中 `call_session.summary_status` 与 `memory_extract_task.status` 不一致的实际行数分布（E-Q2 的量化）。
4. `app/api/v1/me/route.ts` 对 `deleteAccount` 抛错是否有重试/告警（C-Q4：tx 失败时 cleanup_task 补录被跳过的影响面）。
5. `migrate()` 用普通 `BEGIN` 与业务 `BEGIN IMMEDIATE` 的差别，在现网"多进程同时首次开库"场景下是否可能交错（B6-7）。
6. `memory_mapping.status` 的人工确认（confirmed/rejected）是否规划在后续阶段——当前无服务端更新函数，`resolved_by/resolved_at` 两列无写入方（D 段末）。
7. `call-summary.ts L177` 绕过 `models.insertMemory` 是否为有意保留，以及 `qa-yiban.mjs:253` 源码钉为何只扫 `chat.ts` / `extract-tasks.ts`（D-Q1）。
8. `'empty transcript'` 异常被分类为 `transient`（可重试）而非业务跳过，是否导致 `attempts` 白耗与统计口径失真（问题 3 路径乙）。
9. `setCallPurge` 与 `removeAssetFile` 在 `purgeCallConversation` 事务外的失败面（E-Q4），是否需要把状态写入并入事务。

## 二、正文内同主题行内标注（位置索引）

下列条目给出 `CODE-CONTEXT.md` 正文中对应「需要进一步核查」原句所在的行号与原文摘录（自「需要进一步核查」起至该行行尾，逐字摘录），仅作定位索引，便于对照第五节 9 条；不新增任何结论。

### 2.1 与第五节 9 条对应的行内标注

- 第 1 条 ← `CODE-CONTEXT.md` L3465（问题 1）：
  > 需要进一步核查：生产环境是否调高了 `MEMORY_PROMPT_MAX_CHARS` / `TEXT_MAX_CHARS`。本任务不读取 `.env`，因此不下结论。

- 第 2 条 ← `CODE-CONTEXT.md` L1450（A9）：
  > 需要进一步核查：删数字人路径下，若历史任务行 `avatar_id IS NULL`（m2-16 之前的遗留或手工写入），FK 级联不会触发，任务行会残留。本次审查未查生产库行数分布（属数据库读取，未在只读导出范围内）。

- 第 3 条 ← `CODE-CONTEXT.md` L2783（E 段）：
  > 需要进一步核查：生产库里 `summary_status='pending'` 而对应 `memory_extract_task` 行为 done/dead 的通话条数（本次未做数据库读取统计）。

- 第 4 条 ← `CODE-CONTEXT.md` L2106（C 段）：
  > 需要进一步核查：调用方（`app/api/v1/me/route.ts`）是否对 `deleteAccount` 抛错有重试或告警。

- 第 5 条 ← `CODE-CONTEXT.md` L1676（B 段）：
  > 需要进一步核查：现网是否可能有两个进程同时首次打开同一库（PM2 单实例 + 脚本并发时会触发）。

- 第 6 条 ← `CODE-CONTEXT.md` L2625（D 段末）：
  > 需要进一步核查这是否属于后续阶段（人工确认 UI/API）的范围。

- 第 7 条 ← `CODE-CONTEXT.md` L2251（D-Q1）：
  > 需要进一步核查：该旁路是否被本轮维修有意保留（注释 L174-176 只解释了来源标记，未解释为何不走 `insertMemory`）。

- 第 8 条 ← `CODE-CONTEXT.md` L3496（问题 3 路径乙）：
  > 需要进一步核查：这条 `empty transcript` 目前用的是裸 `Error`（不带 `AppError.code`），因此 `classifyExtractError` 走默认分支归为 `transient`（lib/extract-tasks.ts L69-75）而非业务跳过，是否应改判为 `business_not_found`。

- 第 9 条 ← `CODE-CONTEXT.md` L2787（E-Q4）：
  > 需要进一步核查：`setCallPurge` 之前没有任何 try/catch，L327 的 `removeAssetFile` 内部已自带 catch。

### 2.2 其他行内标注（未列入第五节 9 条）

- `CODE-CONTEXT.md` L3486（问题 2）：
  > 需要进一步核查：`deleteAccount` 与 `retention` 在同库并发时，SQLite 单写锁 + `busy_timeout=4000` 之下若写事务超时会抛 SQLITE_BUSY，此时 `failExtractTask` 的 `'transient'` 分类（extract-tasks.ts:73）会把任务退回 pending 重试——语义安全，但重试次数会消耗。

- `CODE-CONTEXT.md` L3543（问题 4）：
  > 需要进一步核查：同一 user 的"未关联档"是否可能同时作为 global 映射进入多个数字人的查询（会与其它档叠加进同一个 200 名额）。

## 三、说明

- 第一节 11 行与 `CODE-CONTEXT.md` 第 3583–3593 行逐字节一致（已用脚本比对）。
- 第二节为原文行内后缀摘录，仅作定位索引，未改写原句。
- 9 条的完整上下文请直接阅读同目录 [`CODE-CONTEXT.md`](CODE-CONTEXT.md)；材料入口见 [`../../LATEST.md`](../../LATEST.md)，历史轮次见 [`../../round-index.md`](../../round-index.md)。
- 本轮未执行任何测试；仓库中的测试记录仅存在于第一轮材料 `audit/TEST-REPORT.md`，不属于本轮结果。
