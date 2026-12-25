# 忆伴（micro-chat）公开代码审查镜像

本仓库是「忆伴 / micro-chat」整改代码的公开只读审查镜像，供 ChatGPT、Gemini 等独立审查方直接打开文件、核对完整 Diff 与测试证据。

本仓库只包含必要的审查材料，不包含业务仓库全量源码、Git 历史、`.env`、真实 `data/`、`backups/`、`uploads/`、日志、聊天记录、数据库、证书或隐私数据；也不包含任何可直接用于生产环境的凭据。

## 1. 两个审查方请基于同一版本

| 项目 | 值 |
| --- | --- |
| 公开镜像仓库 | `Rian06101/yiban-code-audit-public`（Public，无需登录只读） |
| 项目基线 commit | `5f20d2a4b78bf311be3892c6f1b2d933083cd577` |
| 项目基线标签 | `pre-rectify-20261225`（annotated tag 对象 `894a0418c35ee9c95322aac71f67eb02003a679a`，剥离后指向上述基线提交） |
| 私有审查分支 commit | `4d080b18531dd0c3df1028e8fce9af70d49d79e4`（私有审查分支 `review/yiban-code-audit`；私有仓库不对外提供链接） |
| 私有代码快照提交 | `e869ef69caf1ed4d8c6164af59b61af835805fb9`（私有审查分支的脱敏代码根提交） |
| 公开镜像根提交 | 本仓库唯一根提交（无 parent）；精确 40 位 hash 请以本仓库提交页或交付报告为准，克隆后 `git rev-parse HEAD` 即得到该值 |

**关于公开镜像 commit hash 的说明**：Git 提交的 SHA-1 由提交内容（含文件树）计算得出，因此任何 commit 都无法在自身文件内容中写入自身的完整 hash（自引用）。本仓库严格保持“单一根提交、无历史祖先”，所以 README 以唯一根提交标识公开镜像；精确 hash 在仓库提交页、`git rev-parse HEAD` 与交付报告中给出。两位审查方请以同一个公开根提交为准。

**公开镜像与私有审查版本的对应关系**：

- 公开镜像由私有审查分支 commit `4d080b18…` 的审查材料复制而来，**没有复制私有仓库的 Git 历史**；
- 公开镜像使用全新的单一根提交，无 parent，不含原基线祖先或私有仓库任何提交；
- 业务代码变更范围、4 个新增源文件与私有审查版本一致；
- 为满足公开仓库的脱敏标准，公开版在私有审查材料基础上额外替换了 3 个文档中的部署域名与服务器路径占位（`deploy/admin-totp-onboard.md`、`deploy/crontab`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt`：域名替换为 `example.com`，服务器路径前缀替换为 `/srv`），未改动任何业务逻辑；因此 `audit/FULL-DIFF.patch`、`audit/FILE-MANIFEST.md` 以及引用了旧统计/旧占位的说明文档与私有版相比有受控差异，详见 `audit/FILE-MANIFEST.md` 与 `audit/UNVERIFIED.md`。

## 2. 审查范围

相对基线提交 `5f20d2a…`，待审代码快照共有 **31 个代码/文档文件变化**：

- 修改的已跟踪文件：27 个
- 新增文件：4 个（`lib/extract-tasks.ts`、`scripts/extract-sweep.mjs`、`scripts/qa-golden.mjs`、`scripts/qa-s01-s05.mjs`）
- 代码差异：基线到公开补丁应用后快照共 31 个文件变化（含完整新增文件全文）

分组说明（详见 `audit/CHANGELOG-AUDIT.md`）：

- **A 组（12 个文件）**：阶段 3 的 S-01 / S-02 / S-05 / S-03 最小修复及测试适配；
- **B 组（10 个文件）**：前序阶段已存在于工作区的契约、API、聊天、记忆和前端改动，其中 `docs/M1-契约.md` 同时包含邮箱占位脱敏；
- **D 组（9 个额外相对基线修改的文档/脚本，加上 B 组中的 `docs/M1-契约.md`）**：上传前脱敏改动；
- 本次公开镜像额外对 3 个文档做部署域名/路径占位替换（不新增代码文件、不改业务逻辑）。

## 3. 文件索引与建议阅读顺序

| 路径 | 内容 | 建议 |
| --- | --- | --- |
| `README.md` | 本文件：版本映射、审查范围、文件索引、虚构夹具说明 | 先读 |
| `audit/CHANGELOG-AUDIT.md` | 31 个变更文件的逐个说明、A/B/D 分组、审查重点 | 第二读 |
| `audit/FULL-DIFF.patch` | 基线到公开审查快照的完整 Diff（含 4 个新增文件全文，约 812 KB / 12774 行） | 核心审查对象 |
| `audit/new-files/lib/extract-tasks.ts` | 新增：任务状态机、错误分类、有限重试/死信、租约代际、恢复与 payload 清理 | 重点精读 |
| `audit/new-files/scripts/extract-sweep.mjs` | 新增：独立定时恢复脚本 | 重点精读 |
| `audit/new-files/scripts/qa-golden.mjs` | 新增：黄金链路测试（含 GT-E-09 临时故障重试） | 测试核对 |
| `audit/new-files/scripts/qa-s01-s05.mjs` | 新增：S-01/S-02/S-05/S-03 共 11 条专项验收 | 测试核对 |
| `audit/TEST-REPORT.md` | 上一轮业务测试结果与原始输出记录，以及公开镜像复核补充 | 验证证据 |
| `audit/FILE-MANIFEST.md` | 31 个代码文件与公开审查材料的大小、行数、SHA-256 清单 | 校验用 |
| `SHA256SUMS` | 公开仓库全部文件（除本文件自身）的 SHA-256 清单 | 下载后校验用 |
| `audit/UNVERIFIED.md` | 未验证事项、审查边界、脱敏扫描结论与残余风险 | 必读边界 |
| `audit/README-AUDIT.md` | 公开审查镜像的通道说明、复现方式与脱敏结论（公开版） | 背景说明 |

**直接打开即可读**：完整 Diff、4 个新增源文件全文、测试报告、文件清单、未验证事项与审查说明全部在本仓库内，无摘要替代、无外链私有附件、无需登录。

## 4. 如何复现与验证

本仓库不包含基线源码树；如已有项目基线 `5f20d2a4b78bf311be3892c6f1b2d933083cd577`（标签 `pre-rectify-20261225`），可在该基线的干净副本中验证补丁：

```bash
git clone https://github.com/Rian06101/yiban-code-audit-public.git
cd yiban-code-audit-public
sha256sum -c SHA256SUMS

# 在项目基线 5f20d2a4b78bf311be3892c6f1b2d933083cd577 的干净工作树中：
git apply --check <public-mirror-dir>/audit/FULL-DIFF.patch
git apply <public-mirror-dir>/audit/FULL-DIFF.patch
```

仓库根目录的 `.gitattributes` 设置了 `* -text`，禁用 Git 行尾转换，避免 Windows 默认 `core.autocrlf=true` 检出时将 LF 改为 CRLF 而导致 `sha256sum -c SHA256SUMS` 失败。

公开镜像的 `audit/FULL-DIFF.patch` 已重新验证：

- 基线提交：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`（标签 `pre-rectify-20261225`）
- `git apply --check`：退出码 `0`
- `git apply`：退出码 `0`
- 应用后工作树与公开审查快照逐文件一致（187 个文件，差异 0）

**补丁结构**：为满足“可干净应用到未脱敏基线，同时不在补丁中回显基线旧敏感值”，11 个脱敏相关文件使用单向 Git binary literal 块（仅编码公开脱敏后的最终完整内容，两段 literal 均为同一公开内容，不可反推旧值），其余 20 个文件为常规文本 diff。补丁只用于正向应用，不支持 `-R` 还原旧基线。`docs/M1-契约.md` 等二进制块文件的逐行业务差异请结合 `audit/CHANGELOG-AUDIT.md` 与公开快照应用后的最终全文核对。

## 5. 虚构夹具与测试数据说明

公开材料中出现的以下值均为虚构测试数据、保留文档地址或占位符，不是真实账号、真实运营信息或生产凭据：

- **运营邮箱占位**：`operator@example.com`（`docs/M1-契约.md` 2 处、用户协议 3 处、隐私政策 3 处、`lib/legal.ts` 1 处；全部为 `example.com` 保留示例域）。
- **保留文档 IP**：`198.51.100.99`、`198.51.100.7`、`198.51.100.8`、`198.51.100.9`、`198.51.100.51`、`203.0.113.25`、`203.0.113.9`（RFC 5737 文档地址，仅出现在 `scripts/qa-hardening.mjs` 测试夹具中）。
- **回环测试地址**：`127.0.0.1` / `localhost` 测试 URL，仅用于本机隔离测试。
- **虚构凭据夹具**：`scripts/qa-hardening.mjs` 中的 `TopSecret99@example.com`（URL 凭据解析夹具）、`sk-qa-fake-*`、`sk-qa-lib-*`、`sk-abcdef1234567890`、`sk-leak1234567890`、`sk-leak99999999`；`scripts/qa-memory.mjs` 的 `sk-qa-memory-fake-*`；`scripts/qa-step3.mjs` 的 `sk-qa-step3-fake-*`；`scripts/qa-yiban.mjs` 的 `sk-qa-yiban-fake-*`；以及各 QA 脚本中用于隔离临时实例的测试 `SESSION_SECRET`、`BAILIAN_API_KEY=''` 和 mock provider 配置。以上均为虚构测试夹具或运行时随机值。
- **测试口令**：`GoldenPass123`、`S01S05Pass123`、`x-test-hash` 仅用于隔离临时 SQLite 数据库中临时测试账号的断言，不是真实账号或生产凭据。
- **模拟手机号**：私有代码快照的 `scripts/qa-yiban.mjs` 中有一处顺序数字虚构手机号 `138*******78`，仅用于断言手机号不会进入记忆提取结果；该行未出现在公开补丁的变更行中，属于测试快照夹具而非真实用户数据。
- **占位路径/主机**：`<SERVER_IP>`、`<SSH_KEY_FILE>`、`<LOCAL_REPO_DIR>`、`<TEMP_DIR>`、`<EXTERNAL_REPORT_DIR>`、`example.com`、`/srv` 均为脱敏占位符。

## 6. 脱敏与公开边界结论

- 真实密钥、Token、Cookie、私钥、生产凭据：未在公开材料中发现；
- 服务器公网 IP、个人 SSH 密钥文件名、真实运营邮箱、带个人用户名的 Windows 本机路径：公开材料中命中 0；
- 部署域名、服务器用户名路径：公开版已替换为 `example.com` / `/srv` 占位，不再包含实际部署域名或实际云服务器用户目录路径；
- 真实用户数据、数据库文件、备份、上传文件、日志、聊天记录：未包含；
- 公开仓库仅包含上述审查文件，不包含业务仓库全量 197 个文件，也不包含私有仓库 Git 历史；
- 私有仓库 `Rian06101/yiban-code-audit` 保持 Private 不变，本次公开镜像未修改其可见性。

详细边界与残余风险见 `audit/UNVERIFIED.md`。
