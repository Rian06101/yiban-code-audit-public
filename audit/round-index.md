# 忆伴代码审查 · 历史轮次索引（ROUND INDEX）

本文件是公开审查仓库 `Rian06101/yiban-code-audit-public` 的历次审查轮次索引。历史材料只增不删、不改、不覆盖；最新轮次入口见 [`LATEST.md`](LATEST.md)。

## 1. 轮次总览

| 轮次 | 交付日期 | 待审代码（业务仓库） | 代码基线 commit | 材料位置 | 本轮测试 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| 第一轮 `2026-12-25-stage3-s01-s05`（round1；公开镜像首版 + `audit/latest` 覆盖层） | 2026-12-25 | 私有审查分支 `review/yiban-code-audit` 的固定代码快照（审查 commit `4d080b18531dd0c3df1028e8fce9af70d49d79e4`；脱敏快照根提交 `e869ef69caf1ed4d8c6164af59b61af835805fb9`） | `5f20d2a4b78bf311be3892c6f1b2d933083cd577` | `audit/`、`audit/latest/` | 有；业务测试实测记录见 `audit/TEST-REPORT.md`（属第一轮，不是本轮） | 已公开；材料保留原样 |
| 第二轮 `2026-12-25-stage3-s01-s05`（round2） | 2026-12-26 | 业务仓库工作区当前内容：分支 `feat/voice-call`，HEAD 仍为基线 + 22 项未提交改动（18 个 `M` + 4 个 `??`） | `5f20d2a4b78bf311be3892c6f1b2d933083cd577` | `audit/rounds/2026-12-25-stage3-s01-s05-round2/`；入口 `audit/LATEST.md` | **未执行任何测试**（本轮为只读代码导出） | 已公开；等待 ChatGPT 与 Gemini 独立审查；是否进入下一阶段：否 |

## 2. 第一轮（round1）材料与对应提交

对应提交：

- `8db50a57a18e27f6fb22fc54bbce0b1831d5c152` — `docs: initialize public audit mirror`（2026-12-25，公开镜像根提交，无 parent）
- `9fcf1ec4909471ca6d8efccc5243a44e85e265be` — `docs: add audit/latest review overlay`（2026-12-25，第一轮快速复核覆盖层）

`audit/`（第一轮主材料，保持原样）：

| 路径 | 内容 |
| --- | --- |
| `audit/FULL-DIFF.patch` | 基线 → 公开审查快照的完整补丁（含 4 个新增文件全文） |
| `audit/TEST-REPORT.md` | 第一轮实测结果与原始输出记录（**第一轮测试，非第二轮**） |
| `audit/CHANGELOG-AUDIT.md` | 31 个变更文件说明与分组 |
| `audit/FILE-MANIFEST.md` | 代码文件与审查材料的大小、行数、SHA-256 清单 |
| `audit/README-AUDIT.md` | 公开审查镜像说明 |
| `audit/UNVERIFIED.md` | 未验证事项、审查边界与残余风险 |
| `audit/new-files/` | 4 个新增源文件完整副本（`lib/extract-tasks.ts`、`scripts/extract-sweep.mjs`、`scripts/qa-golden.mjs`、`scripts/qa-s01-s05.mjs`） |

`audit/latest/`（第一轮快速复核覆盖层，保持原样）：

| 路径 | 内容 |
| --- | --- |
| `audit/latest/SUMMARY.md` | 第一轮快速复核摘要 |
| `audit/latest/CORE-DIFF.patch` | 核心业务改动补丁（A 组 12 个文件） |
| `audit/latest/index.json` | 覆盖层元数据 |
| `audit/latest/SHA256SUMS` | 覆盖层文件校验和 |

根目录（保持原样）：`README.md`、`SHA256SUMS`（第一轮公开文件清单）、`.gitattributes`（`* -text`，禁用行尾转换）。

## 3. 第二轮（round2）材料与对应提交

- 交付 commit：第二轮交付提交（新增 `audit/rounds/2026-12-25-stage3-s01-s05-round2/` 三个文件、`audit/LATEST.md`、`audit/round-index.md`）。提交 hash 因自引用不能写入自身内容，精确 40 位 hash 以 `main` 提交历史与交付报告为准。
- 材料位置 `audit/rounds/2026-12-25-stage3-s01-s05-round2/`：

| 路径 | 内容 |
| --- | --- |
| `audit/rounds/2026-12-25-stage3-s01-s05-round2/CODE-CONTEXT.md` | 第二轮审查代码上下文（A–E 五个文件完整上下文 + 四道交叉核对 + 第五节 9 条待核查事项） |
| `audit/rounds/2026-12-25-stage3-s01-s05-round2/OPEN-ISSUES.md` | 第五节 9 条「需要进一步核查」原样照抄 + 正文行内标注位置索引 |
| `audit/rounds/2026-12-25-stage3-s01-s05-round2/SHA256SUMS.txt` | 本轮交付文件 SHA-256 清单（含桌面导出原件哈希与 1 处占位替换说明） |

- 本轮入口：`audit/LATEST.md`（当前状态、文件清单、直达链接、SHA-256 校验信息、测试情况、未解决问题、脱敏结论、是否允许进入下一阶段）。
- 待审代码：业务仓库 `micro-chat` 工作区当前内容（分支 `feat/voice-call`；HEAD 仍为基线 `5f20d2a4…`；另有 22 项未提交改动：18 个 `M` + 4 个 `??`）。本轮未修改任何业务代码。
- 本轮测试：未执行任何测试。
- 脱敏说明：公开副本 `CODE-CONTEXT.md` 仅第 4 行本机路径替换为 `<LOCAL_REPO_DIR>`，其余字节与导出原件一致，详见 `audit/LATEST.md` 第 5 节与本轮 `SHA256SUMS.txt`。

## 4. 版本口径提醒

- 代码基线 commit 两轮相同：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`（业务仓库标签 `pre-rectify-20261225`）。
- 第一轮待审对象是脱敏后的固定代码快照（私有审查分支 commit）；第二轮待审对象是业务仓库工作区当前内容（HEAD + 未提交改动）。两者版本口径不同，行号不可混用。
- `audit/TEST-REPORT.md` 与 `audit/FULL-DIFF.patch` 仅描述第一轮；第二轮未重跑测试，也未重新生成补丁。
