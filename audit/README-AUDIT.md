# 忆伴（micro-chat）公开代码审查镜像说明

## 1. 通道定位

本目录属于公开审查仓库 `Rian06101/yiban-code-audit-public`，用于 ChatGPT、Gemini 等独立审查方无需登录直接读取忆伴整改代码的完整 Diff、新增源文件与测试证据。

本仓库只承载“基线 → 公开审查快照 → 审查材料”，不包含业务仓库全量源码、运行数据或私有仓库 Git 历史，也不替代正式业务分支。私有审查仓库保持 Private，本公开镜像不修改其可见性或内容。

## 2. 仓库与版本信息

- GitHub 公开仓库：<https://github.com/Rian06101/yiban-code-audit-public>
- 仓库可见性：Public（公开，只读）
- 项目基线 commit：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`
  - 基线标签：`pre-rectify-20261225`（annotated tag 对象 `894a0418c35ee9c95322aac71f67eb02003a679a`，剥离后指向上述基线提交）
- 私有审查分支 commit：`4d080b18531dd0c3df1028e8fce9af70d49d79e4`（私有审查分支 `review/yiban-code-audit`；私有仓库不对外提供链接）
- 私有代码快照提交：`e869ef69caf1ed4d8c6164af59b61af835805fb9`
- 公开镜像根提交：本仓库唯一根提交（无 parent）；由于 Git commit 不能在自身内容中写入自身 SHA-1，精确 hash 见仓库提交页、`git rev-parse HEAD` 与交付报告。
- 公开镜像历史：全新的单一根提交，无 parent，不复制私有仓库历史，不含原基线 24 条祖先提交。
- 公开版额外脱敏：在私有审查材料基础上，对 `deploy/admin-totp-onboard.md`、`deploy/crontab`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt` 中的部署域名与服务器路径占位做公开标准替换（`example.com` / `/srv`），不改变业务逻辑；公开版 `FULL-DIFF.patch` 已重新验证可干净应用到基线。

## 3. 审查范围

相对基线提交，待审代码快照共有 **31 个代码/文档文件变化**：

- 修改的已跟踪文件：27 个
- 新增文件：4 个（`lib/extract-tasks.ts`、`scripts/extract-sweep.mjs`、`scripts/qa-golden.mjs`、`scripts/qa-s01-s05.mjs`）
- 合计：3319+ 行业务新增/调整（公开版因 3 个文档占位替换，Diff 行数统计略高于私有版；具体以 `FULL-DIFF.patch` 和 `FILE-MANIFEST.md` 为准）

分组：

- **A 组（12 个文件）**：阶段 3 的 S-01 / S-02 / S-05 / S-03 最小修复及测试适配；
- **B 组（10 个文件）**：前序阶段已存在于工作区的契约、API、聊天、记忆与前端改动，其中 `docs/M1-契约.md` 同时包含运营邮箱占位脱敏；
- **D 组（9 个额外相对基线修改的文档/脚本，加上 B 组中的 `docs/M1-契约.md`）**：GitHub 私有审查阶段的上传前脱敏改动；
- **公开版额外脱敏（3 个文档）**：`deploy/admin-totp-onboard.md`、`deploy/crontab`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt`，不新增文件，不改变业务代码。

## 4. 审查材料目录

| 路径 | 内容 |
| --- | --- |
| `README.md` | 公开镜像总说明：版本对应、范围、文件索引、虚构夹具、验证方式 |
| `audit/README-AUDIT.md` | 本文件：公开镜像说明、范围、复现方式与脱敏结论 |
| `audit/CHANGELOG-AUDIT.md` | 31 个文件变更说明：阶段 3 修复、前序工作区改动、脱敏改动分组 |
| `audit/FULL-DIFF.patch` | 基线到公开审查快照的完整补丁（含 4 个新增文件全文），约 812 KB / 12774 行 |
| `audit/TEST-REPORT.md` | 上一轮测试结果与原始输出记录，以及公开镜像复核补充 |
| `audit/FILE-MANIFEST.md` | 31 个代码文件与公开审查材料的大小、行数、SHA-256 清单 |
| `audit/UNVERIFIED.md` | 未验证事项、脱敏扫描边界与残余风险 |
| `audit/new-files/` | 4 个新增文件完整源码副本（按原路径镜像） |
| `SHA256SUMS` | 公开仓库全部文件（除自身）的 SHA-256 校验清单 |

## 5. 如何复现与审查

公开仓库无需登录即可直接读取全部文件。克隆到本地后：

```bash
git clone https://github.com/Rian06101/yiban-code-audit-public.git
cd yiban-code-audit-public

# 查看公开仓库的唯一根提交
git log --oneline --decorate

# 校验下载文件
sha256sum -c SHA256SUMS

# 在项目基线 5f20d2a4b78bf311be3892c6f1b2d933083cd577 的干净副本中验证补丁
git apply --check <public-mirror-dir>/audit/FULL-DIFF.patch
git apply <public-mirror-dir>/audit/FULL-DIFF.patch
```

公开版已实测：将 `FULL-DIFF.patch` 应用到干净基线 `5f20d2a4b78bf311be3892c6f1b2d933083cd577` 后，`git apply --check` 退出码 0、`git apply` 退出码 0，应用后的 187 个文件树与公开审查快照逐文件一致（差异 0）。

补丁结构：11 个脱敏相关文件（`README.md`、`deploy/admin-totp-onboard.md`、`deploy/crontab`、`docs/M1-契约.md`、3 份中文报告、用户协议、隐私政策、`lib/legal.ts`、`scripts/qa-hardening.mjs`）使用单向 Git binary literal 块，仅编码公开脱敏后的最终完整内容，不包含基线旧值，也无法反推旧基线；其余 20 个文件为常规文本 diff。补丁仅用于正向应用，不支持 `-R` 还原旧基线。

建议审查顺序：

1. 先读根 `README.md`、`CHANGELOG-AUDIT.md` 和 `UNVERIFIED.md`，了解分组、脱敏与未验证边界；
2. 按 `FULL-DIFF.patch` 检查 S-01 任务状态机、S-02 事务边界、S-05 原文生命周期、S-03 恢复入口，以及前序契约/迁移改动；
3. 对照 `audit/new-files/` 阅读 4 个新增文件完整源码；
4. 核对 `TEST-REPORT.md` 与 `FILE-MANIFEST.md` 的测试记录和哈希，使用 `SHA256SUMS` 校验全部公开文件。

## 6. 公开脱敏复查结论

1. **公网 IP**：已无真实服务器公网 IP；仅保留回环地址与 RFC 5737 文档地址（如 `198.51.100.99`），均属于测试夹具/回环测试。
2. **SSH 密钥文件名**：个人 SSH 密钥文件名已替换为 `<SSH_KEY_FILE>`；公开材料中仅可能出现通用 TLS 证书名/占位符（如 `fullchain.pem`、`privkey.pem`、`KEY.pem`），不含私钥内容。
3. **运营邮箱**：已无真实运营邮箱；公开材料中仅为 `operator@example.com` 等 `example.com` 占位地址，以及虚构测试夹具 `TopSecret99@example.com`。
4. **本机路径**：已无带个人用户名的 Windows 本机路径；公开材料中的 `<LOCAL_REPO_DIR>` / `<TEMP_DIR>` / `<EXTERNAL_REPORT_DIR>` 等为占位符。
5. **部署信息**：公开版已把部署域名与服务器用户名路径替换为 `example.com` / `/srv` 占位；公开审查材料不再包含实际部署域名或实际云服务器用户目录路径。
6. **虚构测试数据**：`scripts/qa-yiban.mjs` 的唯一手机号为顺序数字虚构夹具（仅用于断言手机号不进入记忆提取结果）；各 QA 脚本的 `SESSION_SECRET`、假 `sk-` Key、测试密码与演示口令均为虚构夹具或运行时随机值；未发现真实生产凭据、真实用户数据、数据库、备份、日志或聊天记录。
7. **文件范围**：公开仓库仅包含审查材料与新增源文件副本，不包含业务仓库全量 197 个文件，不包含 `.env`（仅无）、`data/`、`backups/`、`uploads/`、数据库、日志或私有 Git 历史。

## 7. 后续复用方式

1. 后续审查继续在独立目录/临时目录操作，不修改业务工作区分支与未提交改动；
2. 只复制显式列出的必要审查文件，禁止复制 `.env`、`data/`、`backups/`、`uploads/`、数据库文件、日志、临时目录或真实证书/密钥；
3. 每次形成新的公开快照提交时，重新生成补丁、`FILE-MANIFEST.md`、`SHA256SUMS` 与 `UNVERIFIED.md`，并对公开内容及历史做敏感信息扫描；
4. 公开仓库保持只读审查用途，不接受真实凭据、部署配置或用户数据进入。

## 8. 本轮安全与操作边界

- 未修改原业务工作区 `feat/voice-call` 及其 22 条未提交改动；
- 未修改私有仓库 `Rian06101/yiban-code-audit` 的可见性（保持 Private）或其分支/内容；
- 未复制私有仓库 Git 历史；公开仓库使用全新单一根提交；
- 未执行 deploy、PM2、真实数据库操作，未访问或复制真实 `data/`、`backups/`、`uploads/`、`.env`；
- 公开范围严格限定为上述审查材料，未扩大公开内容。
