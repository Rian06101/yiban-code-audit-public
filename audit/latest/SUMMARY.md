# audit/latest 快速复核摘要（SUMMARY）

## 1. 轮次与版本映射
- round：`2026-12-25-stage3-s01-s05`（生成时间：`2026-12-25T20:12:08+08:00`）
- 项目基线：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`（标签 `pre-rectify-20261225`，annotated tag 对象 `894a0418c35ee9c95322aac71f67eb02003a679a`）
- 本轮待审代码快照 / 私有审查 commit：`4d080b18531dd0c3df1028e8fce9af70d49d79e4`（私有分支 `review/yiban-code-audit`；快照根提交 `e869ef69caf1ed4d8c6164af59b61af835805fb9`，私有仓库保持 Private）
- 公开审查镜像对应版本：初始单一根提交 `8db50a57a18e27f6fb22fc54bbce0b1831d5c152`（无 parent，不含私有历史）；`audit/latest/` 为固定覆盖层，随 `main` 后续提交更新。
- 对应关系：`4d080b18…` 是待审材料/代码快照版本；`8db50a57…` 是公开镜像的初始根提交（除 3 个文档额外占位脱敏外与私有审查版一致）；本覆盖层只新增 4 个文件，不改变原有 13 个文件。本次提交自身 hash 因自引用不写入本目录，以仓库 HEAD 与交付报告为准；`index.json.audit_commit` 置 `null` 并注明。

## 2. 改动范围（基线 → 公开审查快照）
- 总量：31 个业务文件（27 修改 + 4 新增）= A 组 12 + B 组 10 + D 组额外 9（`docs/M1-契约.md` 同时属 B+D）。
- `CORE-DIFF.patch` 仅收 A 组“本轮核心业务改动”：12 个文件，173886 字节、3147 行，纯文本、0 个 binary literal。
- CORE-DIFF 包含：`deploy/crontab`（仅 S-03 新增定时项 hunk）、`instrumentation.ts`、`lib/call-summary.ts`、`lib/extract-tasks.ts`、`lib/models.ts`、`lib/retention.ts`、`package.json`、`scripts/extract-sweep.mjs`、`scripts/qa-golden.mjs`、`scripts/qa-memory.mjs`、`scripts/qa-s01-s05.mjs`、`scripts/qa-yiban.mjs`。
- CORE-DIFF 剔除（完整内容仍在 `audit/FULL-DIFF.patch`）：
  - B 组前序阶段已有改动 10 个：`app/api/v1/tts/synthesize/route.ts`、`components/ChatPanel.tsx`、`docs/M1-契约.md`、`docs/openapi.yaml`、`lib/account.ts`、`lib/chat.ts`、`lib/client.ts`、`lib/db.ts`、`scripts/qa-call.mjs`、`scripts/qa-step3.mjs`；
  - D 组额外脱敏文件 9 个：`README.md`、`deploy/admin-totp-onboard.md`、`docs/微极简聊天_用户协议_2026-12-14.txt`、`docs/微极简聊天_隐私政策_2026-12-14.txt`、`lib/legal.ts`、`docs/微极简聊天_M1.1修复与接入报告.txt`、`docs/微极简聊天_M1项目详细报告.txt`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt`、`scripts/qa-hardening.mjs`；
  - C 组审查材料（根 `README.md`、`audit/*`、`SHA256SUMS`、`audit/new-files/*`）及所有二进制 literal 块；
  - `deploy/crontab` 的首个脱敏 hunk 与 hunk 头中的旧路径上下文（避免补丁回显基线服务器路径），仅保留不含旧值的 S-03 hunk；因此 CORE-DIFF 用于核心代码复核，不能替代 FULL-DIFF 还原公开完整快照。

## 3. 红线核对
- 真实 `data/`、`backups/`、`uploads/`、`.env`、SQLite 数据库、日志、聊天记录：未修改、未读取、未复制、未包含。
- 未 deploy、未操作 PM2、未做真实数据库迁移、未执行备份恢复；未改任何业务代码。
- 原工作区 `feat/voice-call`：HEAD 仍为 `5f20d2a…`，22 条未提交改动未动（提交前只读复核 22/22 状态与 SHA-256 一致）。
- 本次仅新增 `audit/latest/` 下 4 个文件；原公开仓库 13 个文件（含 `.gitattributes`）未改动，原根 `SHA256SUMS`、`audit/FILE-MANIFEST.md` 未改；未触碰私有库 `Rian06101/yiban-code-audit`。
- 脱敏扫描：4 个新文件及 `CORE-DIFF.patch` 原文严重敏感命中 0；CORE-DIFF 新增/修改行 0 命中；应用后仅有与基线逐行一致的既有内容（`deploy/crontab` 基线旧路径等），非本补丁引入、未写入公开仓库。仅保留 `example.com`/`operator@example.com`、RFC 5737 文档 IP、回环地址、`/srv`、`<LOCAL_REPO_DIR>` 等占位与既有虚构测试夹具。

## 4. 测试与验证结果（原始记录）
> 下列 8 项业务测试取自 `audit/TEST-REPORT.md` §2 的上一轮实测记录（同一阶段 3 内容；本轮未重跑业务测试、构建或真实部署）。

| 检查 / 测试 | 结果 | 退出码 |
| --- | --- | ---: |
| `npx tsc --noEmit` | 0 错误；stdout/stderr 均为空 | 0 |
| `node scripts/ut-call-billing.mjs` | 55 通过 / 0 失败 | 0 |
| `node scripts/qa-golden.mjs` | 33 通过 / 0 失败 | 0 |
| `node scripts/qa-s01-s05.mjs` | 11 通过 / 0 失败 | 0 |
| `node scripts/qa-memory.mjs` | 66 通过 / 0 失败（首次 fixture 兼容失败后适配复跑） | 0 |
| `node scripts/qa-yiban.mjs` | 185 通过 / 0 失败（首次源码钉失败后适配复跑） | 0 |
| `node scripts/qa-retention.mjs` | 51 通过 / 0 失败 | 0 |
| `node scripts/qa-rights.mjs` | 56 通过 / 0 失败 | 0 |

- 公开版 `FULL-DIFF.patch`（TEST-REPORT §6 原始记录）：干净基线 `git apply --check` 退出码 0、`git apply` 退出码 0；应用后 187 个文件树与公开快照逐文件一致（差异 0）。
- 本目录构建校验（本轮实测）：`CORE-DIFF.patch` 在干净基线临时副本 `git apply --check` 退出码 0、`git apply` 退出码 0（其余 11 个文件与公开快照逐字节一致；`deploy/crontab` 仅应用 S-03 hunk）；`sha256sum -c audit/latest/SHA256SUMS` 3/3 OK（退出码 0）。

## 5. 未验证事项与残余风险（取自 UNVERIFIED.md）
- 本轮未重跑业务测试、`next build`、真实 Linux cron 或部署；前序阶段 10 个文件脱敏后未完整重测；公开脱敏文档渲染与外部审查方环境未验证。
- 未在真实 `next start` / 生产构建观察 `instrumentation.ts` 启动恢复日志；仅通过函数/import/NEXT_PHASE 守卫验证。
- 未在真实 Linux cron 验证 `deploy/crontab` 安装、变量展开与日志权限/轮转；仅本机真实子进程验证 `extract-sweep.mjs`。
- 未执行真实数据库迁移与上线；全部数据库测试在隔离临时 SQLite；未做真实外部 LLM/TTS provider 端到端（提取使用本地规则 `extractChatNotes`）。
- 未做生产部署、PM2 重启、真实备份恢复或跨机共享 SQLite；S-02 并发证明仅同主机 8 子进程真实文件库。
- 未新增 payload 清理路由层 HTTP E2E（由真实函数调用与既有集成套件覆盖）；未对“删除时恰有 leased 任务执行”做专项压测，更强取消语义未验证。
- 上轮 `qa-retention` 隔离临时目录因 Windows 句柄未自动删净（git 忽略的测试目录，非真实数据）；本轮未搬运、读取或清理。
- 公开边界：模式扫描不能形式化证明无业务敏感信息；公开镜像不含私有历史、`.env`/真实数据/数据库/备份/日志/聊天记录；未配置 GitHub Actions/PR/Webhook/分支保护；私有仓库保持 Private；本镜像不代表上线授权。
