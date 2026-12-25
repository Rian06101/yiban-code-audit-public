# 忆伴审查快照变更说明（CHANGELOG-AUDIT）

## 1. 快照口径

- 补丁应用基线：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`（标签 `pre-rectify-20261225`）
- 私有待审代码快照提交：`e869ef69caf1ed4d8c6164af59b61af835805fb9`
- 公开镜像审查材料对应提交：私有审查分支 `review/yiban-code-audit` commit `4d080b18531dd0c3df1028e8fce9af70d49d79e4`；公开镜像使用全新的单一根提交，无 parent，不复制私有历史。
- 变更规模：31 个代码文件（27 个修改 + 4 个新增），私有快照 3319 insertions / 287 deletions；公开版因对 3 个文档中的部署域名/服务器路径占位做进一步脱敏，公开补丁统计以 `FULL-DIFF.patch` 与 `TEST-REPORT.md` 公开复核节为准。
- 历史说明：私有审查分支已用 orphan 根提交重建（仅 2 个提交，不含原基线祖先历史）；公开镜像另行使用单一根提交，只承载必要审查材料。
- 说明：本快照完整保留当前业务工作区相对基线的全部未提交修改（22 个文件），并叠加 GitHub 上传前脱敏复查产生的 9 个额外基线文件修改及 `docs/M1-契约.md` 内的邮箱脱敏；其中 12 个文件为阶段 3 的 S-01 / S-02 / S-05 / S-03 最小修复及测试适配，10 个文件为前序阶段已存在的工作区改动。`audit/` 下均为审查材料，不计入业务差异。
- 4 个新增文件在基线中不存在，普通 `git diff` 默认不展示；本通道已把其完整内容纳入 `FULL-DIFF.patch`，并镜像到 `audit/new-files/`。

## 2. A 组：阶段 3 的 S-01 / S-02 / S-05 / S-03 最小修复（12 个文件）

### S-01 提取任务异常处理、有限重试与租约安全

- `lib/extract-tasks.ts`（新增）：任务处理错误分类；业务冲突（NOT_FOUND、重复、档满）显式计数且不把任务打失败；临时错误保留 payload 并按退避重试；永久错误直接转 dead；租约 token 代际校验，拒绝旧进程迟到回写；提供恢复与 payload 清理 helper。
- `scripts/qa-golden.mjs`（新增）：黄金链路测试；GT-E-09 改为使用临时 SQLite 触发器模拟 `database is locked` 临时故障，验证 attempts 1→2→3 有限重试、pending 保留 payload、dead 清空 payload。
- `scripts/qa-s01-s05.mjs`（新增）：11 条专项验收，覆盖 S-01 业务冲突计数、临时/永久错误、租约丢失与迟到返回。

### S-02 记忆额度检查与写入同事务

- `lib/models.ts`：`insertMemory` 将归属/额度校验、`memory_item` 插入和 `memory_mapping` 写入合入同一个 `tx()`，避免并发突破回忆上限；同时包含本文件前序阶段的映射/来源适配内容。
- `scripts/qa-s01-s05.mjs`：S02-01 验证嵌套事务/回滚边界；S02-02 以 8 个真实子进程并发写入验证不突破额度上限。

### S-05 提取任务 payload 生命周期与删除清理

- `lib/extract-tasks.ts`：pending/leased/待重试任务保留原始 payload；done/dead 清空；提供按会话/通话/用户/消息关联清理的 helper。
- `lib/models.ts`：`deleteEmptyConversation` 清空关联任务 payload，保留其他任务。
- `lib/call-summary.ts`：`purgeCallConversation` 删除通话临时会话前清关联任务 payload。
- `lib/retention.ts`：保留期清理删除消息/旧空会话时同步清关联任务 payload，不误删无关任务。
- `scripts/qa-s01-s05.mjs`：S05-01 以原始 SQL 校验 done/dead 的 `payload_json` 为 NULL；S05-02 覆盖空会话、通话临时对话、账号注销、保留期清理与无关任务保留。

### S-03 启动恢复与独立定时恢复入口

- `lib/extract-tasks.ts`：新增 `startupExtractRecovery` 与 `sweepExtractTasks` 扩展统计；支持批次上限、过期租约接管、耗尽转 dead。
- `instrumentation.ts`：在 `ensureSeed` 之后调用启动小批恢复（limit=10），并带构建期/禁用开关守卫。
- `scripts/extract-sweep.mjs`（新增）：独立定时扫描脚本，含迁移检查、批次/租约/重试上限/死信处理。
- `package.json`：新增 `sweep:extract` 脚本入口。
- `deploy/crontab`：追加每 10 分钟执行 `extract-sweep` 的定时项与说明。
- `scripts/qa-s01-s05.mjs`：S03-01 验证仅导入无副作用、构建期/禁用跳过；S03-02 验证启动小批恢复、过期租约与死信；S03-03 以真实子进程验证定时脚本。

### 测试适配

- `scripts/qa-golden.mjs`：GT-E-09 适配新错误分类语义（见上）。
- `scripts/qa-memory.mjs`：迁移 fixture 补充 `DROP INDEX IF EXISTS ix_memory_scope`，解决旧表形状回退时的索引兼容问题。
- `scripts/qa-yiban.mjs`：源码钉适配“聊天入队 + extract-tasks 真实写入点”的新架构，业务断言未放松。

## 3. B 组：前序阶段已存在于工作区的改动（10 个文件）

以下文件相对基线有改动，属于阶段 1/2/3 前置已存在的工作区内容，本次仅只读复制并纳入审查快照；其中 `docs/M1-契约.md` 在脱敏复查中额外改写了运营邮箱占位：

- `lib/db.ts`：追加 `m2-16-memory-mapping-extract-task` 迁移，创建 `memory_mapping`、`memory_extract_task` 表，补齐 `memory_item.scope_status` / `importance` 与索引；提供历史记忆归属回填 `backfillMemoryMappings()` 与 `insertMemoryMapping()`；为未终态历史通话补建 `call_summary` 任务。
- `lib/account.ts`：注销账号时显式删除 `memory_mapping` 与 `memory_extract_task`，再删 `memory_item`，保证计数与审计口径一致。
- `lib/chat.ts`：统一 SSE 收尾顺序（失败重放 `meta → delta → error → done`，`done` 恒为末条）；`notice` 作为 `done/error` 数据字段；安全改写在本应朗读轮次返回提示；记忆来源说明与 `memoriesForPrompt` 查询参数；聊天自动整理改为持久化任务入队与异步唤醒。
- `lib/client.ts`：`MemoryItem.source` 增加 `ai_extract` 并更新注释。
- `components/ChatPanel.tsx`：失败气泡优先使用服务端 `notice`，缺省回退 `message`。
- `app/api/v1/tts/synthesize/route.ts`：更新同消息并发闸门与默认 `request_id` 轮换语义的注释说明。
- `docs/M1-契约.md`：同步 `MemoryItem.source`、`Idempotency-Key` 白名单、SSE 八事件与终态顺序、安全改写提示、TTS 请求号与冲突等契约口径；脱敏复查中将其 2 处运营邮箱替换为 `operator@example.com`。
- `docs/openapi.yaml`：与契约同步更新 API 描述，包括 `MemoryItem.source`、`Idempotency-Key` 适用范围、chat/call SSE 事件与重放语义、TTS 409/请求号说明。
- `scripts/qa-call.mjs`：新增 TTS 默认 `request_id` 轮换、显式号冲突 409 后换号恢复、streaming 状态边界等断言。
- `scripts/qa-step3.mjs`：新增失败回合幂等重放 `error + done` 断言，以及 SSE 八事件/`Idempotency-Key`/`MemoryItem.source` 静态契约钉。

## 4. D 组：GitHub 上传前脱敏复查改动（10 个代码/文档文件，其中 9 个新增相对基线修改）

- `README.md`：本地 Windows 示例路径替换为通用路径 `/path/to/micro-chat`。
- `deploy/admin-totp-onboard.md`：服务器公网 IP 替换为 `<SERVER_IP>`，个人 SSH 密钥文件名与本地下载路径替换为 `<SSH_KEY_FILE>`。
- `docs/M1-契约.md`：2 处运营邮箱替换为 `operator@example.com`（该文件已在 B 组计数）。
- `docs/微极简聊天_用户协议_2026-12-14.txt`：3 处运营邮箱替换为 `operator@example.com`。
- `docs/微极简聊天_隐私政策_2026-12-14.txt`：3 处运营邮箱替换为 `operator@example.com`。
- `lib/legal.ts`：1 处运营邮箱替换为 `operator@example.com`。
- `docs/微极简聊天_M1.1修复与接入报告.txt`：4 处本机路径替换为 `<LOCAL_REPO_DIR>` / `<LOCAL_REF_DIR>` / `<LOCAL_BACKUP_DIR>`。
- `docs/微极简聊天_M1项目详细报告.txt`：2 处本机路径替换为 `<LOCAL_REPO_DIR>`。
- `docs/微极简聊天_M2交付汇报_2026-12-14.txt`：1 处本机路径替换为 `<LOCAL_REPO_DIR>`。
- `scripts/qa-hardening.mjs`：测试夹具公网 IP 替换为保留文档地址 `198.51.100.99`，断言仍验证“忽略伪造最左项、取最后一跳”，语义不变。
- 审查材料 `audit/TEST-REPORT.md` 内的本机路径同步替换为 `<LOCAL_REPO_DIR>` / `<TEMP_DIR>` / `<EXTERNAL_REPORT_DIR>`。

公开镜像进一步脱敏说明：在私有审查材料基础上，公开版把 `deploy/admin-totp-onboard.md`、`deploy/crontab`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt` 中的部署域名与服务器用户名路径替换为 `example.com` / `/srv` 占位，不改变业务逻辑。公开材料中保留的仅为通用 TLS 证书占位名/证书文件名（如 `fullchain.pem`、`privkey.pem`、`KEY.pem`），不含私钥内容。

## 5. C 组：审查材料（公开仓库根目录与 `audit/`）

- `README.md`（根目录，公开版新增）：公开镜像总说明、版本映射、文件索引、虚构夹具与验证方式。
- `audit/README-AUDIT.md`：公开审查镜像说明、范围、复现方式、脱敏结论与复用步骤（公开版）。
- `audit/CHANGELOG-AUDIT.md`：本文件。
- `audit/FULL-DIFF.patch`：基线 `5f20d2a...` 到公开审查快照的完整补丁，共 12774 行、812440 字节；已验证应用到干净基线后 `git apply --check` 退出码 0、`git apply` 退出码 0，应用后 187 个文件树与公开审查快照逐文件一致（差异 0）。为避免删除行回显基线旧敏感值，11 个脱敏相关文件以单向 Git binary literal 块编码（仅含公开脱敏后的完整内容，两段 literal 均为同一公开内容），其余 20 个文件为常规文本 diff；补丁用于正向应用，不支持 `-R` 还原旧基线。
- `audit/TEST-REPORT.md`：上一轮实测结果与原始输出记录，以及公开镜像复核补充校验。
- `audit/FILE-MANIFEST.md`：31 个代码文件（公开补丁应用后快照）与公开审查材料的大小、行数、SHA-256 清单。
- `SHA256SUMS`（根目录）：公开仓库全部文件（除自身）的 SHA-256 校验清单。
- `audit/UNVERIFIED.md`：未验证事项、公开脱敏扫描边界与残余风险。
- `audit/new-files/`：`lib/extract-tasks.ts`、`scripts/extract-sweep.mjs`、`scripts/qa-golden.mjs`、`scripts/qa-s01-s05.mjs` 的完整源码副本（与私有审查版本及公开快照同字节）。

## 6. 明确不包含的内容

审查工作区不包含也不得复制以下运行态/敏感内容：`.env` 及环境变量文件（仅保留 `*.example` 模板）、真实 `data/`、`data-qa*`、`backups/`、`backups-qa/`、`uploads/`、SQLite 数据库文件、日志、`.tmp-*`、`node_modules/`、`.next/`、证书/密钥文件及其他被 `.gitignore` 忽略的内容。当前隔离工作区已确认不存在 `.env` 或真实运行数据。

## 7. 建议独立审查重点

1. `lib/extract-tasks.ts` 的任务状态机、错误分类、重试/租约 token 语义与 payload 清理边界；
2. `lib/models.ts` 的 `insertMemory` 事务化与嵌套 `tx()` 行为；
3. 删除路径（空会话、通话临时会话、账号注销、保留期清理）是否完整清 payload 且不误删无关任务；
4. `scripts/extract-sweep.mjs`、`deploy/crontab`、`instrumentation.ts` 的启动/定时恢复入口与构建期守卫；
5. `lib/db.ts` 的 `m2-16` 迁移回填规则（缺失/冲突映射 fail-closed）及旧库幂等升级；
6. `lib/chat.ts` 的 SSE 失败重放与客户端 `notice` 消费是否一致。
