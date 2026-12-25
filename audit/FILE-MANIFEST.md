# 文件清单与校验和（FILE-MANIFEST）

## 1. 版本信息

- 公开镜像仓库：`Rian06101/yiban-code-audit-public`（Public）
- 公开镜像根提交：本仓库唯一根提交（无 parent）；精确 hash 见仓库提交页与 `git rev-parse HEAD`（Git 提交无法在自身内容中写入自身 SHA-1）
- 补丁应用基线提交：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`（标签 `pre-rectify-20261225`）
- 私有审查分支 commit：`4d080b18531dd0c3df1028e8fce9af70d49d79e4`；私有代码快照 commit：`e869ef69caf1ed4d8c6164af59b61af835805fb9`
- 说明：第 2 节 31 个代码文件的字节数/行数/SHA-256 对应“基线 + 公开版 `audit/FULL-DIFF.patch`”应用后的公开快照；相对私有代码快照仅额外替换了 3 个文档中的部署域名/服务器用户名路径占位，其余 28 个文件与私有快照一致。
- 公开版 `audit/FULL-DIFF.patch`：812440 字节、12774 行，SHA-256 `bf754d1c94b2df86d82f763293ffceca2b99f833e0a0cb04f92f511f22c1fa0d`；11 个脱敏相关文件以单向 binary literal 块编码，其余 20 个文件为常规文本 diff。
- 根目录 `SHA256SUMS` 覆盖本仓库除其自身外的全部文件（包括本清单）；为避免自引用，本清单自身与 `SHA256SUMS` 不列入下表。

## 2. 公开补丁应用后代码文件清单（31 个：27 修改 + 4 新增）

| 文件 | 状态 | 组 | 字节 | 行数 | SHA-256 | 作用 |
| --- | --- | --- | ---: | ---: | --- | --- |
| `README.md` | 修改 | D | 52453 | 343 | `89e420fbd318d08ed0bc5e3831b30a8a87abeb3082beb1ae63b3fee1fc6946ef` | 脱敏：本地 Windows 示例路径替换为 /path/to/micro-chat |
| `app/api/v1/tts/synthesize/route.ts` | 修改 | B | 8753 | 204 | `59caf8459536aac26d18de067aa533c615d28d82e61f49dd30203a0340b16977` | 更新同消息并发闸门与默认 request_id 轮换的注释说明 |
| `components/ChatPanel.tsx` | 修改 | B | 77357 | 1630 | `f7165652359589838ed1b41b03a8d3397602aa5a3099f82b8d1f7cfe5d14a0fb` | 失败气泡优先使用服务端 notice，缺省回退 message |
| `deploy/admin-totp-onboard.md` | 修改 | D | 3409 | 57 | `5e272d40e095879e1f8b40dd81704a2dd4a3db25bee2ec10a760f3126bd82737` | 脱敏：公网 IP 替换为 <SERVER_IP>，个人 SSH 密钥文件名与本地路径替换为 <SSH_KEY_FILE>；公开版额外把部署域名与服务器用户名路径替换为 example.com / /srv 占位 |
| `deploy/crontab` | 修改 | A | 4258 | 48 | `5c5295507826a6db909a85ab5f11d16d02930dfb2656421904ec0265c0b524d8` | S-03：追加每 10 分钟 extract-sweep 定时项与说明；公开版额外把服务器用户名路径替换为 /srv 占位 |
| `docs/M1-契约.md` | 修改 | B+脱敏 | 165001 | 1119 | `475604371ebdc825fbcb9d93e1699c087337fd8f5a08732228cdc4c88d3ef709` | 同步契约口径；脱敏复查将 2 处运营邮箱替换为 operator@example.com；公开版补丁中为二进制块 |
| `docs/openapi.yaml` | 修改 | B | 48675 | 868 | `2e2f4fa3a230f4ad81e71f4c69fb089fdd57a967b906ceeb358f80acf7cd2c59` | 同步 OpenAPI：MemoryItem.source、Idempotency-Key、chat/call SSE、TTS 409 等 |
| `docs/微极简聊天_M1.1修复与接入报告.txt` | 修改 | D | 55735 | 740 | `29320d847941003df7247e6bd14863f439205af4d30677f1fa353e933db5a944` | 脱敏：4 处本机路径替换为 <LOCAL_REPO_DIR>/<LOCAL_REF_DIR>/<LOCAL_BACKUP_DIR> |
| `docs/微极简聊天_M1项目详细报告.txt` | 修改 | D | 103542 | 1346 | `a42cd46fd59c6ad135085c5f60df103c49d5410e3f55e005737e32d0ec55efd1` | 脱敏：2 处本机路径替换为 <LOCAL_REPO_DIR> |
| `docs/微极简聊天_M2交付汇报_2026-12-14.txt` | 修改 | D | 32549 | 380 | `86ca3bfdab369260e426d7685f6ad7e1e2b62858597fd34ed7230515803c358f` | 脱敏：1 处本机路径替换为 <LOCAL_REPO_DIR>；公开版额外把部署域名替换为 example.com 占位 |
| `docs/微极简聊天_用户协议_2026-12-14.txt` | 修改 | D | 7501 | 58 | `21b76b5d10798561d2742a38c12535e46348062c12305fb41b176c2cec6b53c2` | 脱敏：3 处运营邮箱替换为 operator@example.com |
| `docs/微极简聊天_隐私政策_2026-12-14.txt` | 修改 | D | 6803 | 53 | `d3d65133ae082b624013981e3dd6d380934a5c0fd92a4b279948f7af63bb3527` | 脱敏：3 处运营邮箱替换为 operator@example.com |
| `instrumentation.ts` | 修改 | A | 3602 | 52 | `235fc7b47c0bbf3b64ce626d0dcda066a6b030abffef8b19eaa3ab793cbda0b1` | S-03：ensureSeed 后调用启动小批恢复（limit=10），含构建期/禁用守卫 |
| `lib/account.ts` | 修改 | B | 16167 | 301 | `d2a8b42c4d8a14269ff76d6df665a2b806202af21bb4c0f5a891dee6ba0c87e2` | 注销账号显式删除 memory_mapping 与 memory_extract_task |
| `lib/call-summary.ts` | 修改 | A | 20145 | 416 | `43f9d72c8713123abfb6bf4bd6d3c85075e8f66b20c5c386e955c72a3cd5fe94` | S-05：purgeCallConversation 删除通话临时会话前清关联任务 payload（含前序内容） |
| `lib/chat.ts` | 修改 | B | 84308 | 1697 | `844f4b24fbe139926d662173b91564a203a5faffdfaf89dec8cc4ae8920d8d61` | 前序阶段改动：SSE 失败重放/notice/安全改写提示/记忆来源/提取任务入队 |
| `lib/client.ts` | 修改 | B | 30897 | 664 | `2b0ccda64cd70cf9836d7f549189e1a0d603781c6b8956b7d702a8e313c61444` | MemoryItem.source 增加 ai_extract 并更新注释 |
| `lib/db.ts` | 修改 | B | 64770 | 1298 | `95f3579b1aae19aec88ac6a2b71c3bc5dc6cdec4b45629c04c3e4628b3aea1f9` | m2-16 迁移：memory_mapping/memory_extract_task/scope 字段/回填/建任务 |
| `lib/extract-tasks.ts` | 新增 | A-新增 | 20861 | 488 | `1857747e1d3b98eb586acfb8a41378b04c6d3f55e8e97793cd3a1792db289783` | S-01/S-03/S-05：任务错误分类、有限重试/死信、租约、恢复入口、payload 清理 |
| `lib/legal.ts` | 修改 | D | 318 | 7 | `9fdf9a7a6ef7d89e3821821c152923f22a25b64d952a4b32c2541386e417fc7f` | 脱敏：1 处运营邮箱替换为 operator@example.com |
| `lib/models.ts` | 修改 | A | 62182 | 1416 | `21326d4949980faf3f376179b24e206238a8e4b77fec9582bda95abadd051abe` | S-02：insertMemory 校验+额度+写入+映射同一事务；S-05：空会话清 payload（含前序映射/来源适配） |
| `lib/retention.ts` | 修改 | A | 21254 | 440 | `08a9db96b3ef81c694b076b6711cae632651396c992038cc52ec948c4dff09e5` | S-05：保留期删除消息/旧空会话同步清关联 payload，保留无关任务 |
| `package.json` | 修改 | A | 2941 | 69 | `3c9290b3a7ff64a8271492e3a1bc48d3715b8b98ab79bbf99c3bd0af1c68d5e3` | S-03：新增 sweep:extract 脚本入口 |
| `scripts/extract-sweep.mjs` | 新增 | A-新增 | 3672 | 74 | `10e44a0cd1a9e0621f75d28a7b19f7bd04d866e87b29a2081f80fc5ee721595e` | S-03：独立定时恢复脚本（迁移检查/批次/租约/重试上限/死信） |
| `scripts/qa-call.mjs` | 修改 | B | 96558 | 1603 | `5e0067d007e684e5abcc0ed1bedb3f5f3d46d48034a6d9d67d32d475071df012` | 新增 TTS 默认 request_id 轮换、显式号 409 冲突与恢复、streaming 状态边界断言 |
| `scripts/qa-golden.mjs` | 新增 | A-新增 | 68499 | 1170 | `389f09d0156615fca0e56745696a6d813d81733893ee717dc08c32389eec011b` | 黄金链路测试；GT-E-09 适配临时故障有限重试与死信 payload 清理 |
| `scripts/qa-hardening.mjs` | 修改 | D | 56382 | 1109 | `e53ac2b1649f3b018f7a5ecb8c97966b90842f573810b0a753aa646ab54a37f9` | 脱敏：测试夹具公网 IP 替换为保留文档地址 198.51.100.99（断言语义不变） |
| `scripts/qa-memory.mjs` | 修改 | A | 43551 | 678 | `dc77571d4cdbb53235a34a61b73203a6bf6e9be58cd0f676e8d186eb3ecaac51` | 迁移 fixture 补 DROP INDEX IF EXISTS ix_memory_scope |
| `scripts/qa-s01-s05.mjs` | 新增 | A-新增 | 36056 | 627 | `b9216639d5a4b9c4fa444a3aa4dfa2566c4c8a52384fa90835cb2fa08cb7c62f` | S-01/S-02/S-05/S-03 共 11 条专项验收 |
| `scripts/qa-step3.mjs` | 修改 | B | 68249 | 1070 | `2f702d61af728896dca703bf631af42396edb934dd19442e7cd5aa49ae257668` | 新增失败回合幂等重放 error+done 断言与静态契约钉 |
| `scripts/qa-yiban.mjs` | 修改 | A | 89592 | 989 | `1873343ab5e1a879c4648eff7261916fc7a78082a2442aeb8c3c95938faafbf5` | 源码钉适配聊天入队与 extract-tasks 新架构 |

## 3. 公开仓库文件清单（审查材料与仓库配置，不含本清单自身与 SHA256SUMS，避免自引用）

| 路径 | 字节 | 行数 | SHA-256 | 说明 |
| --- | ---: | ---: | --- | --- |
| `.gitattributes` | 8 | 1 | `705fd4d6451a31d36b3df7de96f83f30ac976c9b4a6d1e51671d8e2f33e2d0da` | Git 行尾属性（* -text）：禁用换行转换，保证跨平台克隆后文件字节与 SHA-256 清单一致 |
| `README.md` | 9849 | 107 | `6e7e2fafb17b91f7cd1de2f8092caf0a31e532d18159c7ed149f66f367058208` | 公开镜像总说明：版本对应、审查范围、文件索引、虚构夹具与验证方式 |
| `audit/README-AUDIT.md` | 8364 | 103 | `f1205fc249842d60a3d1cb6bb3dfdc921e69fbe4511a1c83eefc20dfdbfca08f` | 公开审查镜像说明、范围、复现方式、脱敏结论与复用步骤（公开版） |
| `audit/CHANGELOG-AUDIT.md` | 11529 | 103 | `806a5afa6d405763c7eacc21d83213241019314ec57fc8a171511e2f30f7c834` | 31 个文件变更说明（A/B/D 分组、公开版脱敏补充） |
| `audit/FULL-DIFF.patch` | 812440 | 12774 | `bf754d1c94b2df86d82f763293ffceca2b99f833e0a0cb04f92f511f22c1fa0d` | 基线 → 公开审查快照完整补丁（11 个单向 literal 块 + 20 个文本 diff，含 4 个新增文件全文） |
| `audit/TEST-REPORT.md` | 65768 | 628 | `dfc9246cf754741bc3c3290fff77e84426107bac4969461fb164e921b7032c2f` | 上一轮测试结果与原始输出记录、公开镜像复核补充 |
| `audit/UNVERIFIED.md` | 9161 | 60 | `948ea14f62a3b3ac383f07d0fa2c34831d9854e9dc1e7a982700a9b7b11e6f41` | 未验证事项、公开脱敏扫描边界与残余风险 |
| `audit/new-files/lib/extract-tasks.ts` | 20861 | 488 | `1857747e1d3b98eb586acfb8a41378b04c6d3f55e8e97793cd3a1792db289783` | 新增文件完整源码副本（与公开快照同字节） |
| `audit/new-files/scripts/extract-sweep.mjs` | 3672 | 74 | `10e44a0cd1a9e0621f75d28a7b19f7bd04d866e87b29a2081f80fc5ee721595e` | 新增文件完整源码副本（与公开快照同字节） |
| `audit/new-files/scripts/qa-golden.mjs` | 68499 | 1170 | `389f09d0156615fca0e56745696a6d813d81733893ee717dc08c32389eec011b` | 新增文件完整源码副本（与公开快照同字节） |
| `audit/new-files/scripts/qa-s01-s05.mjs` | 36056 | 627 | `b9216639d5a4b9c4fa444a3aa4dfa2566c4c8a52384fa90835cb2fa08cb7c62f` | 新增文件完整源码副本（与公开快照同字节） |

## 4. 新增文件源码副本一致性

`audit/new-files/` 下 4 个文件是 `FULL-DIFF.patch` 中新增文件全文的独立可见副本，字节与公开快照（及私有审查版本）中的对应文件一致（SHA-256 相同）；公开脱敏未修改这 4 个文件。

## 5. 未包含内容确认

公开仓库不包含 `.env`、真实 `data/`、`backups/`、`uploads/`、SQLite 数据库、日志、`.tmp-*`、`node_modules/`、`.next/`、真实证书/密钥文件、真实用户数据或私有仓库 Git 历史。
