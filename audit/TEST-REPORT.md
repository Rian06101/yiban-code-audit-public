# 测试执行结果与原始输出（TEST-REPORT）

## 1. 范围与证据来源

- 下述测试结果来自上一轮对相同目标代码内容完成的实测记录，原始报告位于仓库外：`<EXTERNAL_REPORT_DIR>/阶段3_S01-S03四项最小修复报告.txt`（SHA-256：`99603faeb981e6a66a64c7514dc223d80dd28100f963e3dd54b2fb37819fc6a1`）。
- 已核对：本审查快照中阶段 3 的 12 个文件 SHA-256 与上一轮报告/完整证据清单一致，说明测试所对应的目标文件内容未变化；脱敏复查未改动这 12 个文件。
- 原始输出转录时仅将本机路径做了脱敏占位替换（`<LOCAL_REPO_DIR>` / `<TEMP_DIR>` / `<EXTERNAL_REPORT_DIR>`），未改动测试断言、通过/失败结论或退出码。
- 本轮为 GitHub 上传前脱敏复查，未重跑上述业务测试或 `next build`；脱敏只替换运营邮箱、本机路径、服务器 IP/SSH 密钥文件名占位及 `scripts/qa-hardening.mjs` 中一个测试夹具 IP 常量（改为 RFC 保留文档地址），未改变业务逻辑与断言语义。
- 公开镜像复核（见第 6 节）在私有审查材料基础上，额外对 3 个文档中的部署域名/服务器用户名路径做公开脱敏占位替换，并重新生成、重新验证了公开版 `FULL-DIFF.patch`；未改动业务逻辑，也未重跑业务测试。

## 2. 结果汇总

| 检查/测试命令 | 结果 | 退出码 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0 错误；stdout/stderr 均为空 | 0 |
| `node scripts/ut-call-billing.mjs` | 55 项通过 / 0 失败 | 0 |
| `node scripts/qa-golden.mjs` | 33 项通过 / 0 失败 | 0 |
| `node scripts/qa-s01-s05.mjs` | 11 项通过 / 0 失败 | 0 |
| `node scripts/qa-memory.mjs` | 66 项通过 / 0 失败（首次 fixture 兼容失败后适配复跑） | 0 |
| `node scripts/qa-yiban.mjs` | 185 项通过 / 0 失败（首次源码钉失败后适配复跑） | 0 |
| `node scripts/qa-retention.mjs` | 51 项通过 / 0 失败 | 0 |
| `node scripts/qa-rights.mjs` | 56 项通过 / 0 失败 | 0 |

测试均使用隔离临时 SQLite/临时 `DATA_DIR` 与 mock provider；未触碰真实 `data/`、`backups/`、`uploads/`、`.env` 或真实数据库。上一轮详细首次失败原因与 tsconfig 恢复说明见第 4 节 G.7；未通过修改业务断言掩盖缺陷。

## 3. 专项测试原始输出（scripts/qa-s01-s05.mjs，11/11）

```text
B.3 新增专项测试原始输出（node scripts/qa-s01-s05.mjs，11/11）

PASS | S01-01 业务冲突显式分支与计数：NOT_FOUND/重复/档满均不把任务打失败 | not_found=1 duplicate=1 limit=1，全部 done 且计数明确
PASS | S01-02 临时故障记 last_error、保留 payload、有限重试后成功 | 第1次临时故障 pending+last_error+payload 保留；第2次成功 done+payload 清空
PASS | S01-03 永久性错误直接死信（坏 payload / 非法 payload 不重试） | 坏 JSON 与非法 payload 首轮即 dead(attempts=1)、payload_json=null，不再重试
PASS | S01-04 租约过期接管与旧进程迟到返回 lost，不覆写新结果 | 新进程 token2 done；旧进程 token1 commit 抛 LeaseLostError、fail 返回 lost，状态/token 不回退
PASS | S02-01 额度检查与写入同事务：嵌套 tx 内不越界且外层回滚干净 | 外层 tx 内 5 条成功、第6条 memory_limit；外层抛错后 5 条全部回滚为 0
PASS | S02-02 多进程并发 insertMemory 不突破额度上限 | 8 进程同时起跑：5 成功 + 3 memory_limit，库内恰好 5 条
PASS | S05-01 payload 生命周期：pending/leased 保留，done/dead 真正清空 | pending/leased/重试 pending 保留 payload；done 与 dead 的 payload_json 实测均为 null
PASS | S05-02 用户删除会话/消息/账号时同步清关联 payload，保留其他任务原文 | 空会话/通话临时对话/注销/保留期消息与会话删除均清 payload；未到期及无关 pending 任务原文保留
PASS | S03-01 导入 extract-tasks 不触发恢复；构建期/禁用开关跳过恢复 | 仅导入模块 0 副作用；NEXT_PHASE=phase-production-build 与 EXTRACT_STARTUP_RECOVERY=0 均直接跳过
PASS | S03-02 启动恢复小批量：批次上限、过期租约接管、耗尽死信 | 批次上限 limit=1 生效（1 done + 1 pending）；过期租约 attempts=2/token=2；attempts=max 的 pending 被 reap 为 dead 且 payload=null
PASS | S03-03 独立定时脚本 scripts/extract-sweep.mjs：批次限制/租约/死信真实子进程 | 子进程 limit=1 首轮 scanned=1/done=1 留下 1 pending；第二轮补齐；过期租约 token2 attempts2 done；耗尽任务 dead+payload=null
SUMMARY total=11 pass=11 fail=0 dataDir=<TEMP_DIR>\mc-s01s05-Z2H4o4
S01_EXIT=0
```

## 4. 上一轮报告 G 节回归与检查原始记录

以下为上一轮报告 G.1–G.7 的原样转录（仅脱敏本机用户名路径）：

```text
七、G. 回归与检查原始输出

G.1 TypeScript 检查
命令：npx tsc --noEmit
结果：EXIT=0；stdout/stderr 均为空（原始输出文件 0 字节）。
（执行前后均核对 tsconfig.json 与 HEAD 一致；本次检查未产生输出，故此处仅记录退出码与 0 字节事实。）

G.2 ut-call-billing 单测原始输出（node scripts/ut-call-billing.mjs，55 项失败 0，EXIT=0）


── U1 计费口径 callCharge（T_bill = max(60, T_active)，按秒不按整分钟）
✓ callCharge(0)　刚进来就结束也收最低 60 秒
✓ callCharge(59.999)　差 1 毫秒仍然按最低 60 秒
✓ callCharge(60)　正好 60 秒 = 6 点
✓ callCharge(60.001)　超过最低线 1 毫秒就进入下一格（6 点/分钟＝0.1 点/秒）
✓ callCharge(61)　61 秒按 61 秒计，不上取整到整分钟（整分钟口径会收 12）
✓ callCharge(119)　119 秒 = ceil(11.9) = 12
✓ callCharge(120)　120 秒 = 12
✓ callCharge(600)　打满 CALL_MAX_SEC=600 → 60 点（就是漏洞封顶前能看到的最坏数字）
✓ callCharge(-5)　负数不会倒扣
✓ callCharge(NaN)　NaN 落回最低计费，不产生 NaN 积分
✓ callCharge(Infinity)　Infinity 同样落回最低计费
✓ 小数秒按毫秒参与运算，不出现 NaN/负数　6 点/分钟 → 123.456s = ceil(12.3456) = 13
✓ callCharge(0).points 就是 startCall 的预扣额（最低计费 6 点）　callCharge(0)={"activeSec":0,"tBillSec":60,"points":6}

── U2 时间锚点与租约（parseMs 兜底 / 严格 `>` / 时钟回拨）
✓ parseMs(null) 用兜底值
✓ parseMs("不是时间") 用兜底值
✓ parseMs(合法 ISO) 解析成功
✓ activeStartMsOf 优先取 active_started_at
✓ activeStartMsOf 在 active_started_at 为空时回落 started_at
✓ lastHeartbeatMsOf 在无心跳时回落 active 起点　没有心跳不能当成"刚刚还在活动"
✓ maxEndMsOf = active 起点 + CALL_MAX_SEC
✓ leaseExpired：最后心跳恰好 = 超时阈值 → 未过期（严格 `>`）
✓ leaseExpired：超阈值 1ms → 过期
✓ leaseExpired：心跳在"未来"（客户端时钟快了）→ 未过期
✓ 时钟回拨：nowMs < 起点时计费秒数不为负（callCharge 兜底最低计费）

── U3 无首帧兜底判定 callConnectGuard（默认：封顶 90s / 强制 120s / ai_busy 上限 90000ms）
✓ 配置读取：cap=90 / deadline=120 / aiBusyMaxMs=90000
✓ 有 first_audio_at：即使已通话 300s，续扣照旧、不强制结束、不封顶计费　首帧距 ACTIVE 2 秒
✓ 有首帧时 firstAudioMs 给出真实首帧延迟
✓ 旧行兼容：first_audio_at 为空但 turns>0 → 视为有首帧
✓ 旧行兼容：first_audio_at 为空但 tts_chars>0 → 视为有首帧
✓ turns=0 且 tts_chars=0 且无首帧 → 判定为"没声音"
✓ 脏数据兼容：first_audio_at 解析不出时间 → 不算有首帧，但也不崩
✓ 脏数据兼容：写成毫秒时间戳字符串（Date.parse 不认）→ 同样不算有首帧
✓ 无首帧 elapsed=89.999s → 仍允许续扣（封顶线之前）
✓ 无首帧 elapsed=90s → 拒绝继续续扣（封顶线本身不再放行）
✓ 无首帧 elapsed=119.999s → 已封顶但还没到强制结束线
✓ 无首帧 elapsed=120s → 强制结束 not_connected + 计费封顶 60 秒
✓ 强制结束后续扣自然也被拒（封顶 < 强制线）
✓ 无首帧 elapsed=600s（打满最长时长）→ 同一条兜底，口径不随时间漂移
✓ 封顶后的计费确实只有最低计费（60 秒 → 6 点，而不是 120 秒 → 12 点）　漏洞修前：这一通能一路续扣到 600 秒＝60 点
✓ ai_busy=1 且持续 90s → busyStale（沉默计时该恢复）
✓ ai_busy=1 且持续 89.999s → 仍在宽限内，不打断正常回合
✓ ai_busy_since 丢失时回落 last_user_voice_at 估忙碌时长
✓ ai_busy=0 → 不产生 busyStale，也不记 busyMs（哪怕残留了 ai_busy_since）
✓ 有首帧 + ai_busy 泄漏 → busyStale 仍然要复位（两件事正交）
✓ 时钟回拨（now 早于 active 起点）→ elapsed 归零、不误结束
✓ active_started_at 为空 → 回落 started_at，判定照旧可用

── U3b 配置夹紧（值超出合理区间时不能把兜底关掉，也不能超过最长时长）
✓ CALL_MAX_SEC=70 < 兜底值 → cap/deadline 都夹到 70（不会永远够不到）
✓ 夹紧后 elapsed=70s 无首帧仍能强制结束
✓ 有首帧时夹紧后的 deadline 也不会误结束
✓ cap 小于最低计费 → 夹到 60（不能比最低计费还早，否则等于没给一个时间窗）
✓ deadline 小于 cap → 抬到 cap，且不低于最低计费　deadline 绝不能早于封顶线，否则续扣封顶形同虚设
✓ aiBusyMaxMs 小于 3000 下限 → 夹到 3000（不能一个心跳周期就把忙态判死）
✓ QA 档：cap=70 / deadline=75 落在 maxSec=90 之内（能被集成测试真打到）
✓ QA 档：既有的 [R/心跳超时>60] 场景（66s 无首帧）仍允许续扣 → 不会被新兜底改写成失败
✓ QA 档：66s 时租约仍在（心跳新鲜），归因优先给 heartbeat_timeout 的判定不受影响
────────────────────────────────────────────────────────────────────────
ut:call-billing 合计 55 项，失败 0 项
全部通过：计费边界、租约边界、无首帧/ai_busy 兜底判定与配置夹紧都按 docs/M1-契约.md §3.30 的口径成立。
UT_EXIT=0

G.3 qa-golden 原始输出（node scripts/qa-golden.mjs，33/33，GOLDEN_EXIT=0；含 GT-E-05/06/07/09 与数据隔离）

PASS | GT-M-01 用户级全局记忆注入 | A1/A2 均含 G，B 不含；列表可见
PASS | GT-M-02 数字人专属隔离 | A1/A2 提示词互斥，用户级检索可见两条
PASS | GT-M-03 unresolved 不进入高置信注入 | 提示词/items 不含；列表状态=待确认
PASS | GT-M-04 quarantined 完全阻断 | 隔离项 0 注入，正常记忆仍可用
PASS | GT-M-05 映射冲突不猜测归属 | 冲突仍隔离；回填插入=1
PASS | GT-M-06 冲突与过期记忆 | expired 不入注入；新优先于旧；行仍可审计
PASS | GT-M-07 关闭跟进不注入但保留计数 | closed=2，列表按状态可筛
PASS | GT-M-08 删除单条记忆级联映射 | 目标/映射同步消失，重复删 NOT_FOUND
PASS | GT-M-09 删除数字人级联 | A1 记忆/映射清零，G/A2 保留
PASS | GT-M-10 注销账号彻底清理 | A 全表清零，B 一行不少；导出 source_label 正确
PASS | GT-M-11 低余额保留清理 | dry/real 计数一致；记忆+映射清零、账本保留；重复 0
PASS | GT-E-01 聊天每完成轮次恰好一次任务 | normal→1 done 任务+记忆；failed/call→0 任务
PASS | GT-E-02 同轮重复触发/重复抽取幂等 | 唯一键 1 行；重放 skipped；记忆不增
PASS | GT-E-03 同一句话跨数字人独立去重 | A1/A2 各 1 条；同档重复不增
PASS | GT-E-04 并发认领唯一赢家 | 两进程恰好 1 个 claim 成功(token=1)，另一 0 行；最终 1 记忆 1 done
PASS | GT-E-05 租约过期接管与迟到覆写阻断 | B(token2) done；A(token1) 迟到 commit/fail 均 lost，零写入
PASS | GT-E-06 模型调用中崩溃恢复 | 租约过期重领 attempts=2/token=2，done，记忆 1 条
PASS | GT-E-07 模型成功但提交前崩溃 | 提交事务回滚 0 记忆；过期重领后 1 记忆 done
PASS | GT-E-08 提交后崩溃不重复 | done 后重放/重入队均 no-op，记忆 1
PASS | GT-E-09 失败重试有限且死信可见 | 临时故障 attempts 1→2→3 pending 保留 payload；dead 清 payload；后续不再扫描
[micro-chat] 通话摘要生成失败 call=callbad-39-e359dc：empty transcript
[micro-chat] 通话摘要生成失败 call=callbad-39-e359dc：empty transcript
[micro-chat] 通话摘要生成失败 call=callbad-39-e359dc：empty transcript
PASS | GT-E-10 通话摘要提交与清理宽限 | 成功 done+1 记忆+purge done；失败重试 3 次 deferred→abandoned，不写记忆
PASS | GT-E-11 无转写/空摘要不写记忆 | 空 memories → 0 新记忆、无空行、摘要/清理推进 done
PASS | GT-B-01 预扣并发与余额不足 | 仅 1 笔预扣成功；余额不为负；不足无流水；对账一致
PASS | GT-B-02 结算+退未用幂等 | 净扣 2，refund 1 条 dedup=refund:<rid>，二次 settle 0 变更
PASS | GT-B-03 失败全额回退幂等 | held→refunded，余额回 10，重复 release 无新流水
PASS | GT-B-04 同 requestId 已结算冲突 | 抛 IDEMPOTENCY_CONFLICT，余额/流水不变
PASS | GT-B-05 过期挂账清扫与对账 | 过期 held→refunded 一次；活跃通话 hold 保持 held；重复 sweep=0
PASS | GT-B-06 记忆维修不触碰账务 | 余额/账本/对账逐项一致；仅记忆/映射/任务表变化
PASS | GT-F-01 映射回填幂等 | 首次插入 4(auto2/unresolved1/quarantined1)，二次插入 0 且逐行哈希一致
PASS | GT-F-02 缺失/冲突映射默认拒绝注入 | 回填前 5 类全 0 注入；回填后仅显式证据 mA1 可注入，其余 4 类仍 0；缺失/冲突列表可见
PASS | GT-F-03 原记忆删除级联与回填互斥 | 删记忆/删数字人映射级联清零；回填不重建；孤立映射=0
PASS | GT-R-01 先过滤后排序/预算 | 预算 200 仅留 1 条，只可能来自 A1+G；omitted=1 不泄露 A2/B1
提示：mc-golden-up-ibo4EJ 没能删干净（<TEMP_DIR>\mc-golden-up-ibo4EJ），Windows 上常见于进程句柄未释放，可稍后手动删
提示：mc-golden-fail-HU8V9L 没能删干净（<TEMP_DIR>\mc-golden-fail-HU8V9L），Windows 上常见于进程句柄未释放，可稍后手动删
PASS | GT-DB-01 m2-14/15/16 旧库升级幂等 | 旧库 4 行升级成功（列/CHECK/6 索引/回填=3 auto+1 unresolved）；二次 migrate 逐字段一致；失败分支整步回滚

SUMMARY total=33 pass=33 fail=0 dataDir=<TEMP_DIR>\mc-golden-A6wNlh
GOLDEN_EXIT=0

G.4 qa-memory 原始输出（node scripts/qa-memory.mjs；首次失败见 G.7 说明，以下为适配后最终运行，66/66，QA_MEMORY_EXIT=0）

=== qa-memory 2026-12-25T18:29:32+08:00 ===
PASS | [mem/迁移] 已把临时库退回升级前的形状（四列都没了） | id,user_id,avatar_id,content,source,occurred_at,origin,dedup_key,conversation_id,created_at,updated_at,scope_status,importance
PASS | [mem/迁移] 线上 migrate() 把四个分层列补齐 | id,user_id,avatar_id,content,source,occurred_at,origin,dedup_key,conversation_id,created_at,updated_at,scope_status,importance,category,tags,follow_status,follow_updated_at
PASS | [mem/迁移] 检索用的两个索引也建好了（分层检索不靠全表扫） | sqlite_autoindex_memory_item_1,ix_memory_user,ix_memory_avatar,ux_memory_dedup,ix_memory_user_conv,ix_memory_user_status,ix_memory_user_category
PASS | [mem/迁移] 迁移版本只登记一条 | n=1
PASS | [mem/迁移] 老数据一行没丢，且按"待跟进 + 未分类"回落（向后兼容） | "pending"
PASS | [mem/迁移] 升级后老回忆照常可列出来（标签空数组而不是报错） | []
PASS | [mem/迁移] 老库里的行也能改跟进状态，改完立刻不进上下文但仍在库里 | items=0 closed=1
PASS | [mem/迁移] 改回待跟进后重新进入上下文（用户说了算，可逆） | items=1
PASS | [mem/迁移] 重复跑一次迁移既不报错也不重复建列 | dup=1
提示：迁移临时库 没能删干净（<TEMP_DIR>\mc-m2-06-Z3LiQD），Windows 上常见于进程句柄未释放，可稍后手动删
PASS | [mem/基线] 隔离实例就绪，回忆上限按本套配置收紧 | migrations=16 memLimit=12/200
PASS | [mem/基线] 新建库直接带分层列（与老库升级后的形状一致） | id,user_id,avatar_id,content,source,occurred_at,category,tags,follow_status,follow_updated_at,origin,dedup_key,conversation_id,created_at,updated_at,scope_status,importance
PASS | [mem/基线] 测试账号注册成功 | status=201
PASS | [mem/字段] 标签规范化：去重、去逗号、截断长度、最多 8 个 | tags=["报刊亭","省钱 计划","一张很长很长很长很长很长很长很长很长很长的标签","杂志","零钱","雨天","旧书","第十条"]
PASS | [mem/字段] 分类原样入库并回显中文跟进状态 | 生活
PASS | [mem/字段] 不填分类/标签时回落为空，服务端不替用户编一个
PASS | [mem/字段] source 仍不允许客户端指定（既有规则没被放宽） | status=400
PASS | [mem/字段] 非法跟进状态 → 400 VALIDATION_FAILED，不落库 | status=400
PASS | [mem/档案] 身份与关系偏好各写满 1000 字都能保存（前端 1000 与服务端一致，不会被输入框截短） | status=200 identity=1000 relation=1000
PASS | [mem/档案] 1001 字仍被服务端 400 拒绝、原值没被部分写入（放宽只发生在前端输入框，校验没放松） | status=400 stored=1000
PASS | [mem/检索] 按关键词命中正文 | n=1
PASS | [mem/检索] 关键词也能命中分类字段，且精确分类筛选生效 | n=1
PASS | [mem/检索] 按标签整词命中 | n=1
PASS | [mem/检索] 标签按整词匹配：只写半个词不会误命中 | n=0
PASS | [mem/检索] 关键词里的 % 按字面匹配，没退化成全表命中 | n=0
PASS | [mem/检索] 下划线同样按字面匹配（LIKE 元字符已转义） | n=0
PASS | [mem/检索] 时间窗生效：宽窗全出、未来窗全空 | wide=2 future=0
PASS | [mem/上下文] 待跟进的回忆会进系统提示词，并带来源与添加时间 | llm=1
PASS | [mem/上下文] 没有"已解决"计数行、也没有"暂无回忆"占位
PASS | [mem/跨天] 三天前记下的回忆仍在上下文里，且发生时间照原样带出
PASS | [mem/跨天] "换工作"这条待跟进回忆进入上下文
PASS | [mem/状态] 待跟进 → 已解决：标签变"已解决"，状态变更时间被写下 | at=2026-12-25
PASS | [mem/状态] 重复提交同一状态不会刷新状态变更时间（只记真正变化的那一次）
PASS | [mem/状态] 标记已解决后不再进入上下文，也不会被反复提起
PASS | [mem/状态] 数据行没有被删（只是不再主动提），库里仍能按状态筛出它
PASS | [mem/状态] 之后几轮也一直不复述已解决的话题
PASS | [mem/状态] 已解决 → 待跟进可逆（用户改主意就重新可用，时间戳跟着这次真实变更走） | ts=2026-12-25T10:29:41.188Z
PASS | [mem/状态] 改回待跟进后这条回忆重新进入上下文
PASS | [mem/状态] 非法状态改不动，正文与状态都原样 | status=400
PASS | [mem/编辑] 用户改了正文后，上下文只用新内容，不再沿用旧状态/旧说法
PASS | [mem/删除] 用户主动删除后彻底不再引用（区别于标记已解决：这里连"已关闭"计数都不算它） | status=204
PASS | [mem/隔离] 挂在甲数字人名下的回忆不会串到另一个数字人
PASS | [mem/预算] 存储条数上限仍然拦住（超限报错而不是静默丢弃） | status=400 本轮写入=12条
PASS | [mem/预算] 上限按档计：写满的是 avOther 这一档，正好 MEM_LIMIT 条 | rows=12/12
PASS | [mem/预算] 账号总条数已超过 MEM_LIMIT（额度不再跨数字人共享） | total=17
PASS | [mem/预算] 超预算时只保留最近几条（不是无限拼接历史） | listed=5/12
PASS | [mem/预算] 未列出的条数写进提示词，并明确要求不要替用户编造 | omitted=7
PASS | [mem/预算] 丢的是最早的、留的是最近的（最近优先）
PASS | [mem/预算] 截断只发生在提示词侧，库里的行一条没少 | rows=12
PASS | [mem/分档] 写满 avOther 后，甲数字人档与未关联档仍可继续新增（额度按档独立，不跨数字人共享） | ctx=6 null=1
PASS | [mem/分档] 同一个数字人再写第 MEM_LIMIT+1 条仍被拒（memory_limit），且文案点名是哪一档 | status=400 msg=「另一个爷爷」的回忆最多保存 12 条，请先删除不用的
PASS | [mem/分档] 被拒那轮一条也没落库（不静默覆盖别的档、也不越档写） | other=12 ctx=6 null=1
PASS | [mem/分档] 删掉该数字人一条回忆后，同档能再写进第 MEM_LIMIT 条（额度释放回到原档） | del=204 ref=201 other=12
PASS | [mem/分档] GET 的 quota 回显"上限真正生效的那一档"（跟随 avatar_id 筛选），count 仍是账号跨数字人总数 | quotaAv=12 quotaNull=1 total=19
PASS | [mem/分档] 乙往甲的数字人档写回忆 → 404，甲的每一档行数都没变（分档没有开新的越权口子） | status=404 code=NOT_FOUND
PASS | [mem/分档] 乙自己的数字人同样能写满一整档、第 MEM_LIMIT+1 条才被拦（甲占的额度不会漏到乙） | 乙=12/12 下一条=400
PASS | [mem/分档] 乙写满之后甲的各档不受影响（跨账号也各自独立） | ctx=6 other=12 null=1
PASS | [mem/分档] 删掉写满的数字人 → 该档随级联清空，另两档一条不少 | del=204 rows=0
PASS | [mem/成本] 一轮对话恰好 1 次模型调用 + 1 次裁判调用（没有额外的自动归类调用） | llm=+1 judge=+1
PASS | [mem/成本] 没有引入向量库或嵌入依赖（分层检索就是 SQL 条件） | 依赖 9 个，全部是运行时既有的
PASS | [mem/历史上限] 送进模型的消息有条数上限（system + 最近 20 轮 + 本轮输入） | messages=42
PASS | [mem/历史上限] 最早那句话已被挤出上下文，本轮那句仍在 | messages=42 sys=3791字
PASS | [mem/历史上限] 长对话下数字人档案仍完整（截的是历史，不是人设）
PASS | [mem/数据] 真实 data/ 与本轮开始前完全一致 | cdb297d2e00518c7#122 -> cdb297d2e00518c7#122
PASS | [mem/数据] 真实 backups/ 未被改动 | 5cefd4fb996434e7#121 -> 5cefd4fb996434e7#121
PASS | [mem/数据] .env 未被读写（只比指纹，不打印内容） | ccbde8baf16a040a -> ccbde8baf16a040a
PASS | [mem/数据] 本轮回忆只落在隔离库（库内只有本轮注册的甲乙两个测试账号） | memories=19 users=2

qa:memory 合计 66 条断言，失败 0 条
QA_MEMORY_EXIT=0

G.5 qa-yiban 原始输出（node scripts/qa-yiban.mjs；首次失败见 G.7 说明，以下为适配后最终运行，185/185，QA_YIBAN_EXIT=0）

=== qa-yiban 2026-12-25T18:29:44+08:00 ===
PASS | [P/枚举] 称谓九个且都有中文标签（骨架的 RelationshipType 原样落地） | father,mother,grandfather,grandmother,maternal_grandfather,maternal_grandmother,spouse,sibling,other
PASS | [P/枚举] 意图覆盖骨架那 12 类，且每类都给了提示语 | n=13
PASS | [P/枚举] 性格选项正好骨架要求的那 8 个固定项 | 温柔善良、开朗幽默、比较严肃、脾气直爽、不爱说话、爱唠叨、疼爱家人、勤劳朴实
PASS | [P/模态] 回合模态只映射到仓库既有的三种 reply_mode，不新增第四种
PASS | [P/模态] follow 档按本轮输入方式回落（语音进→语音回，文字进→文字回）
PASS | [P/步骤] 向导九步、顺序与骨架一致（称谓→名字→年纪→性子→说话→习惯→相处→怎么叫你→补充） | relationship,display_name,person_age,personality_traits,speech_style,life_habits,care_style,user_nickname,additional_description
PASS | [P/步骤] 必填只有三项（称谓/名字/性子），其余六步可跳过 | 110100000
PASS | [P/步骤] 单选步都标了答完自动进下一步，文本/多选取舍步不自动跳
PASS | [P/步骤] 生前习惯那步写明"只代表生前"，不让用户误以为 AI 还在过日子 | 这些只代表生前。AI 不会说自己今天做了这些事。
PASS | [P/步骤] 补充回忆那步提醒只记真实内容、AI 不会替他编 | 只记你确实经历过、确实听过的内容。没写下的 AI 会说"资料里没有"，不会替他编。
PASS | [P/校验] 空草稿被拒且逐项点名（称谓/名字/性子三个必填） | [{"field":"relationship","issue":"required"},{"field":"display_name","issue":"required"},{"field":"personality_traits","issue":"required"}]
PASS | [P/校验] 报错文案是人话，带上中文字段名而不是英文 key | 称谓、称呼/名字、性子（至少选一个）还没填好
PASS | [P/校验] 完整草稿通过，且称谓支持标签/码两种写法收进来 | []
PASS | [P/校验] 中文标签写进来也翻成码存（库里存稳定英文码）
PASS | [P/校验] 超长直接拒而不是偷偷截断（名字 30 字口径）
PASS | [P/校验] 枚举外的性格项被丢掉，只留八个固定项（自定义走 custom 文本）
PASS | [P/回忆] 第 9 步按行拆条：空行丢掉、条数与每条字数都封顶 | 春天在河边放纸船 | 话不多，晚饭后爱在巷口站一会儿 | 答应过要带他去看的戏
PASS | [P/回忆] 超过上限只留最前面的若干条（不报错也不静默多塞） | cap=10
PASS | [P/档案] 编译出的档案把已填项都收进对应分区 | ["identity","personality","speech_profile","life_profile","relationship_profile","memories","unknown_fields","profile_summary","source_facts","inferred_notes"]
PASS | [P/档案] 答满的草稿没有"资料里没有"这一项（填了就登记成已确认）
PASS | [P/档案] 只答必填三项时，跳过的六项全部落进 unknown_fields | 年纪、说话方式、生活习惯、希望怎么被对待、对你的称呼、具体回忆与口头禅
PASS | [P/档案] 习惯分区带"仅代表生前"的口径说明 | 仅代表生前登记，不是当下的真实状态
PASS | [P/档案] 不会替亲人编造事实：档案里没有一条凭空的经历
PASS | [P/镜像] 档案能镜像回四个老列（提示词/导出/通讯录卡都不用改） | {"name":"秀国的父亲","age_gender":"六十岁以后","habits":"早起；腌雪里蕻；（仅代表生前）","speaking_style":"说话直接；嘴上硬，心里软；相处上希望多倾听"}
PASS | [P/镜像] 只有老四列的数据也能反推回向导草稿（编辑时不丢名字）
PASS | [P/落库] 序列化→解析回来是同一份档案（round-trip 无损） | len=1371
PASS | [P/落库] NULL / 坏 JSON / 非对象一律当"没有档案"，不会把建人这件事打断
PASS | [P/偏好] 空偏好判定为"未填"，填过才算有内容
PASS | [P/偏好] 用户偏好里的未知键丢掉、超长截到上限（不给注入留口子）
PASS | [F/契约] 骨架六个英文类别码都能翻成仓库那六个中文值
PASS | [F/契约] 中文原值与认不出的值都原样交给下游枚举校验（翻不出就不硬翻，垃圾值由接口拒） | ["随便乱写",""]
PASS | [P/意图] 意图分类只回枚举内的值，乱输入也有兜底
PASS | [P/意图] 明显诉求能被分对（气到骂人→anger，问该怎么办→advice，被领导说→grievance） | anger/grievance
PASS | [Q/质检] 空回复判不合格（宁可重说也不要一条空气泡）
PASS | [Q/质检] 说自己刚下班/刚吃完饭这类"还活着过日子"的话被抓出来
PASS | [Q/质检] 不冤枉正常句子：问用户吃饭、讲生前的事都不算违规
PASS | [Q/质检] 与最近一条助手回复重复被抓（同一句话不说第二遍）
PASS | [Q/质检] 连着两句机械收尾被抓，单句收尾不抓（不是禁用词表）
PASS | [Q/质检] endsMechanically 只看句尾十几个字，正文里出现不算
PASS | [P/提示词] 每一行都不会被 mock 供应商当成「键：值」抓走（仓库既有的防线）
PASS | [P/提示词] 最高红线在最前面：不说还在生活、不编造、不制造愧疚、危机让位安全
PASS | [P/提示词] 明确写了高风险时收起人设腔、回到平台危机流程（不追问细节、不承诺保密）
PASS | [P/提示词] 反机械化：默认 1～3 句口语、不每轮用问句收尾、不客服腔、每个亲人都有自己的性子 | 1～3=true 问句收尾=true 客服=true 性子=true
PASS | [P/提示词] 本轮意图与回复方式都写进去了（骨架的 intent/replyMode 真正生效） | 进资料的别说成记得。
- （口径）这条只出文字，不用为朗读改写标点。

【可以自然问起的一条线索】
- （线索）用户之前提过「答应过要带他去看的戏」，这轮顺口确认一次就行
- （用法）整轮最多提其中一句，用户不接就顺着往下聊，别追问第二遍。
PASS | [P/提示词] 档案里没填的项进「资料里没有」，模型被要求说不确定
PASS | [P/提示词] 没有档案时不产出任何增强块（老数字人一个字节都没多）
PASS | [P/提示词] 待跟进线索只认用户自己标过约定/挂念/跟进/提醒的那几条
PASS | [P/提示词] 历史取最近两条且顺序是新→旧（重复判断比对的是刚说过的那两句）
PASS | [P/提示词] 违禁句式是一条正则而不是清单：换个说法也兜得住，但讲生前的事不误伤
PASS | [Q/形状] 分行写与句子太多算软伤，攒够两个才重说（内容没违规） | {"pass":false,"reasons":["fragmented_lines","overlong"],"hard":[],"soft":["fragmented_lines","overlong"],"retry":true}
PASS | [Q/形状] 关掉形状规则只剩内容探针（mock 供应商走这条，免得每轮白多打一次上游） | [[],["prompt_leak"]]
PASS | [Q/形状] 念后台词与客服腔是硬伤，讲从前的同一批词不误伤
PASS | [Q/重说] 重说只补三条针对命中项的提醒（不把整段规则再念一遍），没命中一个字都不加 |  ⏎ 【上一条不合格，重说时注意】 ⏎ - 不要出现"资料里没有"这类后台词，用家里人会说的话含过去。 ⏎ - 写成一段，一到三句，不要按行拆开。 ⏎ - 压到两句以内。
PASS | [P/示范] 不同人设给不同例子（话少的人与爱唠叨的人不能念同一句），没登记时也有兜底 | - （示范）用户说"在干嘛"，你回：没事儿，你忙你的。
PASS | [P/示范] 每条例子都以（示范）开头，不会被 mock 当成"键：值"抓走
PASS | [P/示范] 例子本身过得了自己的质检：提示词不会一边禁"装活着"一边演示装活着 | n=3
PASS | [P/老档案] 没走过向导的数字人也能从老四列现推一份只读档案（不落库、updated_via 记 legacy） | ["爱喝两口"]
PASS | [P/老档案] 现推的档案照样登记"哪些没确认"，不许模型替死人编 | 与用户的关系称谓、性格标签（没走引导，只有自由文本）、平时怎么称呼用户、相处时的期望
PASS | [P/老档案] 现推档案喂进提示词能出完整增强块（红线/反机械化/示范/本轮语境都在） | 1179
PASS | [P/老档案] 只有名字的极端老档案也不报错（不硬编习惯、不假装登记过）
PASS | [P/上限] 性格与习惯各最多选五个（超出的丢掉，不是报错） | trait=5
PASS | [X/整理] 约定类原话整句搬进待跟进（标签带「约定」，下一轮能被当成线索问起） | [{"content":"我下周要去医院复查，说好了你等我好消息","category":"待跟进","tags":["忆伴","自动","约定"],"kind":"lead"}]
PASS | [X/整理] 只搬原话一个字不改（AI 推测不能当事实入库）
PASS | [X/整理] 疑问句不入库：提旧事不是登记新事实
PASS | [X/整理] 手机号/卡号/密码这类不自动进回忆库
PASS | [X/整理] 太短的话（"嗯""好"）没登记价值，别的一句话也不硬凑 | min=6
PASS | [X/整理] 每轮最多两条（宁少不多，攒一堆自动回忆比漏一条更烦人） | cap=2
PASS | [X/整理] 库里已有同形句子就不再返回（重复说不等于重复存）
PASS | [X/整理] 幂等键只认"同一句话"，与标点和数字人档无关；换个人另算 | chatx:a1:1id06ic
PASS | [X/整理] 开关口径：用户显式关掉或服务端关掉就一条都不写（没登记过=默认开）
PASS | [P/偏好] 自动整理默认开、显式 false 才关；空偏好仍算"未填"
PASS | [P/偏好] 建人与改人时把用户已关的开关留着（不因一次建人就把它偷偷打开）
PASS | [P/线索] 只在适合闲聊的意图上顺口问起（骂人、要建议、告别时不插线索） | daily_chat,greeting,comfort,miss_person,share_life,memories
PASS | [P/线索] 多条线索轮着提，不会每轮都问同一件（第 2、3 条也轮得到） | 用户之前提过「第二条线索」，这轮顺口确认一次就行
PASS | [P/线索] 上限为 0 就一条都不提（关得掉）
PASS | [P/源码钉] memory_item 全仓库仍只有一处写入点（忆伴没有另开一条写记忆的路）
PASS | [P/源码钉] 忆伴三个模块都不 import 服务端依赖（前端能用同一份定义校验）
PASS | [P/源码钉] 聊天里的自动整理走 models.insertMemory 那一处写入点，且带 origin 与幂等键
PASS | [P/源码钉] 建人与改档案都过一遍 keepAutoMemorySwitch（账号级开关不会被向导草稿悄悄带回默认）
PASS | [P/源码钉] 自动整理出来的条目在界面上说清是系统整理的、能删（不是悄悄存）
PASS | [M/新建] 全新库直接带这三个新列（新部署与老库升级形状一致） | true/true/true
PASS | [M/回退] 临时库已退回升级前的形状（三列都没了） | 15
PASS | [M/升级] 线上 migrate() 自己把三列补齐（不是手抄一遍建表）
PASS | [M/升级] 会话层检索用的索引建好了（不靠全表扫） | sqlite_autoindex_memory_item_1,ix_memory_user,ix_memory_avatar,ix_memory_user_status,ix_memory_user_category,ux_memory_dedup,ix_memory_scope,ix_memory_user_conv
PASS | [M/升级] 迁移版本只登记一条 | n=1
PASS | [M/兼容] 老行一个没丢，新列对老数据就是 NULL（等同"没走过向导"） | {"name":"老陈","habits":"爱喝浓茶","companion_profile":null}
PASS | [M/边界] 没有新建任何表（忆伴落在既有四张表上） | same
PASS | [M/幂等] 重复执行迁移不报错、列不重复、登记不重复 | n=1
PASS | [M/兼容] 升级后老数字人照常列出，companion 为 null 而不是报错 | null
PASS | [M/兼容] 老回忆的对外形状多了 conversation_id=null，其余字段口径不变 | null
PASS | [M/同步] 向导同步回忆与已有条目按正文去重（同一条不说两遍，也不生成两条） | {"added":1,"skipped":1,"limited":false}
PASS | [M/同步] 同一份档案再同步一次是幂等的（编辑不会越改越多） | {"added":0,"skipped":2,"limited":false}
PASS | [M/同步] 向导带出来的回忆分类是「生前回忆」、带忆伴标签、来源仍记成用户本人提供 | {"category":"生前回忆","tags":"忆伴,挂念","source":"user"}
PASS | [M/同步] 用户偏好落在 customer_profile，老用户的 identity/reply_mode 一字未动
提示：迁移临时库 没能删干净（<TEMP_DIR>\mc-m2-13-2umlow），Windows 上常见于进程句柄未释放，可稍后手动删
PASS | [M4/回退] 临时库确实退回旧形状：device 无 expires_at、旧 CHECK 仍拒绝 ai_extract | reject=true dev=7
PASS | [M4/升级] m2-14 自己补上 device.expires_at 与到期索引（老设备行不丢，值为 NULL 由服务端懒补） | sqlite_autoindex_device_1,sqlite_autoindex_device_2,ix_device_user,ix_device_expires
PASS | [M4/升级] m2-15 重建后来源约束允许 ai_extract，并补回 origin/conversation_id | origin=true conv=true
PASS | [M4/归位] 用户确认过的行仍是 user；通话摘要自动提取的行改判 ai_extract，正文与来源通道一字未动 | {"mm1":["user","manual"],"mm2":["ai_extract","call_summary"]}
PASS | [M4/兼容] 重建把会话列的值带回来了（老行不会因换表丢 conversation_id） | cv9
PASS | [M4/升级] 换表后回忆索引齐了（列表/检索不全表扫） | sqlite_autoindex_memory_item_1,ix_memory_user,ix_memory_avatar,ix_memory_user_status,ix_memory_user_category,ux_memory_dedup,ix_memory_user_conv
PASS | [M4/升级] 升级后自动提取通道能正常落库（旧库会在这里整条撞约束）
PASS | [M4/幂等] 两步迁移各只登记一条 | m2-14-session-expiry,m2-15-memory-source-provenance
PASS | [M4/幂等] 同一份库再 migrate 一次：行数与来源判定不变、列不重复 | rows=3
PASS | [M4/口径] 来源标签不再谎称"用户本人提供"：自动提取的行自己说清未经逐字确认 | 用户本人提供 / 通话摘要自动提取（可查看与删除） / 聊天自动整理，是用户说过的原话但没有单独确认
PASS | [M4/口径] 服务端按 origin 推导 source，不给调用方留口子
提示：m2-14/15 迁移临时库 没能删干净（<TEMP_DIR>\mc-m2-14-15-2umoni），Windows 上常见于进程句柄未释放，可稍后手动删
PASS | [基线] 隔离实例就绪（迁移已跑到 m2-13） | migrations=16
PASS | [基线] 新建库直接带 companion_profile（与老库升级后的形状一致） | 16
PASS | [基线] 反馈表一列没加（复用既有 14 列，没有为忆伴另开表） | id,user_id,avatar_id,conversation_id,message_id,input_mode,reply_mode,kind,note,context_json,state,handled_note,handled_at,created_at
PASS | [基线] 反馈 state 的 CHECK 取值原样保留（后台队列口径没被改动）
PASS | [基线] 两个测试账号注册成功（甲建档案、乙负责越权） | 201/201
PASS | [A/校验] 空向导草稿报 400 且逐项点名（前端让过的这里必须拦住） | 400 [{"field":"relationship","issue":"required"},{"field":"display_name","issue":"required"},{"field":"p
PASS | [A/安全] 档案里塞凭据类内容被拒（整份草稿扫一遍，不是逐栏漏检） | 400 VALIDATION_FAILED
PASS | [A/建人] 带 companion 的 POST 返回 201，档案与镜像列一起给出 | 201 
PASS | [A/建人] 四个老列由档案镜像写出（老代码一行不改也能读到内容） | ["秀国的父亲","六十岁以后","早起；腌雪里蕻；（仅代表生前）"]
PASS | [A/建人] 返回的档案视图带向导草稿（编辑时不用重新填一遍） | ["春天在河边放纸船","话不多，晚饭后爱在巷口站一会儿","答应过要带他去看的戏"]
PASS | [A/建人] 第 9 步那三句落进「我的回忆」，条数如实回（写满了也说得清） | {"added":3,"skipped":0,"limited":false}
PASS | [A/回忆] 列表里能看到向导带出来的回忆，来源记成用户本人提供 | n=3
PASS | [A/兼容] 不带 companion 的老路径行为不变：201 且 companion=null（升级前后同形） | 201
PASS | [A/兼容] 老路径仍然把 body 里那四列原样存，不会被档案镜像改写 | 爱下棋
PASS | [A/改人] PATCH 走向导时整份覆盖档案并重新镜像四列 | 200 秀国他爸
PASS | [A/改人] 重复同步只补新增的两条，已存在的不复制 | {"added":2,"skipped":2,"limited":false}
PASS | [A/改人] 回忆总数没有膨胀（同一条不会因编辑出现两次） | n=5
PASS | [A/退回] companion:null 退回手填模式，四个老列仍是有效值 | 200
PASS | [A/退回] 退回手填后还能再走一次向导（档案可逆，不会一次性写死） | 200
PASS | [A/越权] 乙改甲的档案一律 404，不用 204/403 泄露资源是否存在 | 404 NOT_FOUND
PASS | [A/校验] 向导之外改老列仍走原字数口径（超长照旧拒） | 400
PASS | [A/偏好] PATCH /me/profile 收 companion_prefs 并回显（同值提交仍幂等） | 200
PASS | [A/偏好] GET /me 的 customer_profile 里带着这份偏好，没填过的账号拿到空对象（自动整理默认开） | {"preferred_nickname":"小国","user_traits":"上班族，晚上十一点睡","communication_preference":"别劝，多听","
PASS | [A/偏好] 没填过的账号拿到的是"四栏全空"那一份（界面按未填处理，不是 null 让页面崩一次） | {"preferred_nickname":"","user_traits":"","communication_preference":"","companion_needs":
PASS | [A/偏好] 同值重复提交 unchanged=true（不刷 updated_at 骗用户"存过了"） | true
PASS | [A/安全] 偏好栏里写口令同样被拒（这条会进系统提示词） | 400 VALIDATION_FAILED
PASS | [A/校验] 未知键直接丢掉，不入库也不报错（白名单形状收） | {"preferred_nickname":"小国","user_traits":"","communication_preference":"","companion_needs":[],"auto_memory":true}
PASS | [C/会话] 与带档案的数字人聊完一轮，拿到会话 id | 200
PASS | [C/会话] 新增回忆可以绑到这次会话（骨架的 session_id 层） | 201 undefined
PASS | [C/会话] 按会话筛选只出这一条，并把生效条件回显（前端不必自己再拼语义） | n=1
PASS | [C/会话] 不带会话条件时仍按原来的档来（会话层是叠加，不是替换） | n=6
PASS | [C/越权] 绑一个不存在的会话 id 一律 404（不猜、不静默忽略） | 404 NOT_FOUND
PASS | [C/越权] 乙拿甲的会话 id 查回忆 → 404，一条都数不到 | 404 NOT_FOUND
PASS | [C/越权] 乙往甲的会话里写回忆同样被 404 拦住（不落到甲的档） | 404
PASS | [C/越权] 老的 avatar_id 越权口径不变（404，不受本次改动影响） | 404
PASS | [E/编辑] 第 9 步带出来的回忆有独立 id，可以单条改（不是一坨字符串） | "巷口有人唱戏"
PASS | [E/编辑] 改正文 + 标"别再提"都落得住（AI 之后不会主动提起，但记录还在） | 200
PASS | [E/编辑] 删掉就是真删（骨架承诺"回忆可删"，库里不留软删行） | 204 rows=0
PASS | [E/越权] 乙删甲的数字人 id 当回忆删 → 404，甲的档案一条没少 | 404
PASS | [E/编辑] 重复删除同一条回到 404（与"删别人的"同形，不说出这行曾经存在） | 404
PASS | [F/反馈] 骨架的英文类别码 persona_drift 提得进来 | 201 undefined
PASS | [F/反馈] 库里落的仍是中文六类之一（后台与既有 QA 口径不变） | 口吻跑偏
PASS | [F/反馈] 中文原值照常通过（老客户端不用改） | 201
PASS | [F/反馈] 认不出的类别直接 400 退回（不静默翻成「其他」收下垃圾值） | 400 VALIDATION_FAILED 请从列表里选择反馈类型
PASS | [F/反馈] other + 说明能提交（翻成「其他」后仍走原校验） | 201
PASS | [F/反馈] 反馈总条数只有本轮这几条，没多出忆伴专用行 | n=3
PASS | [R/提示词] 带档案的数字人：本轮真的把红线块送进了模型 | sys=3631字
PASS | [R/提示词] 红线块插在人格之后、记忆分层之前（既有合规段一条不少）
PASS | [R/提示词] 用户那三份档案与回忆正文照常在场（忆伴没有挤掉原有上下文）
PASS | [R/提示词] 增强块里每一行都以全角括号开头，mock 供应商不会把它当「键：值」抓走（不污染取数口径） | region=1229字
PASS | [R/质检] 第一句说"刚下班"被抓，服务端自己重说了一次（restyle 事件） | {"text":"我记得你小时候一放学就把书包扔在门槛上。","reason":"live_act_claim","retried":true}
PASS | [R/质检] 重说后的正文替换掉气泡内容，且不是"已改写/拦截"那种语义 | deltas=我刚下班回来，你呢我记得你小时候一放学就把书包扔在门槛上。
PASS | [R/质检] 扣费口径不变：这一轮仍只扣一个文字轮的钱（重说的成本记在平台侧） | cost=2 798 -> 796
PASS | [R/质检] 落库那条仍是 completed + 正常计费标记（重说不改变回合结论） | {"status":"completed","billed":1}
PASS | [R/成本] 重说确实多打了一次上游调用（成本记在平台侧，如实可见） | llm+2 usage=1
PASS | [R/隔离] 没走过向导的老数字人照样拿到增强块（线上「大舅」就是这个形状；第一轮这条一次都没触发过） | sys=3343字
PASS | [R/隔离] 老数字人这轮的"刚下班"也被抓去重说了（质检不再只跟着向导走） | {"text":"嗯，你说。","reason":"live_act_claim","retried":true}
PASS | [R/人设] 两个人物拿到的示范确实不同（多人物性格独立：不是全平台一套例句） | 就这个腔】
- （示范）用户说"在干嘛"，你回：没事儿， / 就这个腔】
- （示范）用户说"在干嘛"，你回：没忙什么
PASS | [R/采样] 每趟请求都带上了温度与 top_p（线上跑的是 qwen-flash 默认参数，太稳就是"机械"的一半来源） | {"temperature":0.95,"top_p":0.9}
PASS | [R/采样] 重说那一趟温度调高，且只补针对命中项的纠正话（同参重念大概率还是同一句） | {"first":0.95,"retry":1.15}
PASS | [R/采样] 纠正话只念命中那几条，不把整段规则重贴一遍 | 上一条不合格，重说时注意】 ⏎ - 把上一版里"今天正在做生活里的事"那部分整个去掉，改成接住用户那句话本身；没有"今天"就别说今天。
PASS | [X/整理] 聊天里说过的约定整句进了待跟进（原话一字不改、来源标 chat_extract、带去重键） | [{"content":"我下周要去医院复查，说好了你等我消息","category":"待跟进","tags":"忆伴,自动,约定","origin":"chat_extract","follow_status":"pending","dedup_key":"chatx:46bfb6eb-2cab-49ae-a4e5-0bd79b976964:s9agqk","conversation_id":
PASS | [X/整理] 「我的回忆」列表里这条明说是聊天自动整理的、且能看见原文（可查看可删） | {"status":200,"origin":"chat_extract","label":"聊天自动整理（记的是你的原话，可查看与删除）"}
PASS | [X/整理] 下一轮这条约定真的被当成"可以自然问起的线索"送进模型（长期记忆接回了对话） | 可以自然问起的一条线索】 ⏎ - （线索）用户之前提过「新想起来的一条：他修过一台蝴蝶牌缝纫机」，这轮顺口确认一次就行 ⏎ - （用法）整轮最多提其中一句，用户不接就顺着往下聊，别追问第二遍。 ⏎  ⏎ 【记忆分层与事实边界】 ⏎ - 真实资料：只有上面的数字
PASS | [X/整理] 用户在气头上这一轮不插线索（只在适合闲聊的意图上顺口问起，不催问） | sys=3737字
PASS | [X/整理] 「我的」里能关掉自动整理（写进 companion_prefs，读回来是 false） | 200 {"preferred_nickname":"小国","user_traits":"上班族，晚上十一点睡","communication_preference"
PASS | [X/整理] 关掉之后一条都不再写（已经记下的留着，用户自己删） | 1 -> 1
PASS | [X/整理] 重新打开就恢复登记（同句话这次进得来） | n=2
PASS | [X/整理] 同一句话再说一遍不会存成两条（去重键 + 唯一索引兜住） | n=2
PASS | [X/红线] 三个通话开关在 lib/config.ts 里默认 false，本次一行没碰
PASS | [X/红线] 本地 .env 没有把三个开关打开（VOICE_CALL_ENABLED/CALL_ASR_STREAM/CALL_TTS_STREAM） | absent/absent/absent
PASS | [X/红线] 关掉通话开关时 /me 连 call 段与 call_enabled 都不回显（Flag 行为没被改坏） | ["user","customer_profile","quota","billing","limits","agreement_version","crisis_hotline","crisis_human_enabled","providers","server_time"]
PASS | [X/红线] m2-13 迁移里没有 CREATE TABLE，也没有 DROP/ALTER 掉既有列（只加不加删） | len=1218 alter=3
PASS | [X/红线] 客户端与服务端那六个反馈类型字符串仍逐字相同（QA 钉的那条）
PASS | [X/红线] 计费结算没有因为质检改口径（settleTurn 仍只看 status/spokenChars/ttsCharged）
PASS | [X/红线] 通话回合被显式排除在质检之外
PASS | [D/数据] 真实 data/ 与本轮开始前完全一致 | cdb297d2e00518c7#122 -> cdb297d2e00518c7#122
PASS | [D/数据] 真实 backups/ 未被改动 | 5cefd4fb996434e7#121 -> 5cefd4fb996434e7#121
PASS | [D/数据] .env 未被读写（只比指纹，不打印内容） | ccbde8baf16a040a -> ccbde8baf16a040a
PASS | [D/数据] 忆伴数据只落在隔离库（库内只有本轮注册的甲乙两个账号） | users=2 avatars=2

qa:yiban 合计 185 条断言，失败 0 条
QA_YIBAN_EXIT=0

G.6 qa-retention、qa-rights 原始输出（各自隔离测试 DATA_DIR：data-qa-retention / 套件自建目录，不触碰真实 data/；51/51、56/56，均 EXIT=0）

=== qa-retention 2026-12-25T18:28:39+08:00 ===
PASS | 自起 mock 实例就绪，且确认是本项目的服务 | app=微极简网页聊天 data_dir=data-qa-retention
PASS | 注册拿到账号 | status=201 code=undefined
PASS | 建两个数字人（甲留声音在用，乙整体过期）
PASS | 上传两段音色样本 | 91e2c4 / 6244d3
PASS | 甲用「live」样本复刻（这把声音在用，不该被回收） | status=201 code=undefined
PASS | 语音轮跑完（用户录音 + 合成音频各一条消息） | err=
PASS | 甲的会话里留一条未到期消息
PASS | 乙的会话只有过期内容
PASS | 提交一条举报（后面验"已闭环且过期"会被归档清走） | status=201 code=undefined
PASS | 提交两条聊天反馈（一条后面标闭环调老、一条保持 open 调老） | closed=201 open=201
PASS | 额外建好低余额对照账号（low / boundary / rich） | 44084d / 782e10 / ab62e1
PASS | 插入一笔三小时未结算的挂账
PASS | 造好孤儿文件（其中一个在空目录里）
PASS | 数据已按口径调老 | chat=100d timbre=400d audit=200d
PASS | 造数据后库里确有内容 | {"msgs":12,"freshMsg":1,"assets":7,"consent":12,"convos":6,"bConvos":1,"freshConvId":true}
PASS | 待删与待留的文件都在盘上 | uploads/09707d61-aa28-4fb8-a71d-4abd594bd376/01e21f52-ee9c-4931-8b33-c0b8f9f35e52.wav / uploads/09707d61-aa28-4fb8-a71d-4abd594bd376/234e7b01-7fef-474f-827f-fbedee5fb5ae.wav / uploads/09707d61-aa28-4fb8-a71d-4abd594bd376/6f02a070-9000-4166-aa12-be7ea753853a.wav
PASS | dry-run 报出待删数量 | {"m":4,"ca":1,"ta":1,"fb":1,"f":2}
PASS | dry-run 不落一刀 | msgs=12
PASS | cutoff 与三档配置同源 | chat=2026-09-26 log=2026-11-25 audit=2026-06-28 timbre=2025-12-25
PASS | 真跑一轮没有文件错误
PASS | 到期消息删掉、未到期消息一条不少 | 删 4 条，剩 8 条
PASS | 到期素材行已摘掉
PASS | 在用的音色样本行保留
PASS | 在用的音色样本文件保留 | uploads/09707d61-aa28-4fb8-a71d-4abd594bd376/234e7b01-7fef-474f-827f-fbedee5fb5ae.wav
PASS | 到期素材的文件真从盘上没了 | uploads/09707d61-aa28-4fb8-a71d-4abd594bd376/01e21f52-ee9c-4931-8b33-c0b8f9f35e52.wav / uploads/09707d61-aa28-4fb8-a71d-4abd594bd376/6f02a070-9000-4166-aa12-be7ea753853a.wav
PASS | 文件删除数与素材行数对得上（没留下"行说文件在"的脏数据） | files=2 rows=2
PASS | 整会话过期才删会话；还有未到期消息的会话保留 | conversations=1 乙原有=1
PASS | 同意留痕一行不少（它是凭据，不按期删） | 12 → 12
PASS | 已闭环且过期的举报被归档清走 | reports=1
PASS | 已闭环且过期的聊天反馈走同一条审计档（不额外留一份个人数据） | feedback=1
PASS | 未处理（open）的反馈调老也不误删：反馈没人闭环就不会自己消失
PASS | 下线很久的设备记录被清 | stale_devices=1
PASS | 孤儿文件被扫掉（含空目录里那个） | orphan_files=2
PASS | 被清空的目录顺手删掉，素材目录还在
PASS | 近期的文件不误伤
PASS | 超期挂账退还并留下退款流水 | holds_swept=1
PASS | 清理之后账本仍然平
PASS | 连跑第二轮幂等（不重复删、不报错） | {"m":0,"f":0,"e":0}
PASS | 挂在鉴权请求上的惰性小批跑得起、不抛异常
PASS | 积分不足对照数据就绪（low 资产/消息齐全，boundary 与 rich 有消息与摘要） | {"lowMsgs":2,"lowAssets":2,"boundaryMsgs":2,"richMsgs":2}
PASS | 积分不足 dry-run 报出待清理账号与数量，且一行不删、文件不动 | {"users":1,"m":2,"a":2,"f":2}
PASS | 积分不足口径 cutoff 与默认 7 天同源 | low_balance=2026-12-18
PASS | 积分不足清理执行无文件错误
PASS | 仅命中积分不足满 7 天的 low 账号（boundary 未满 7 天、rich 余额足够均不清） | {"users":1,"m":2,"c":1,"a":2,"mem":1}
PASS | low 账号聊天消息、会话与聊天语音（行+文件）全部清理 | msgs=0 convs=0 assets=0
PASS | low 账号回忆摘要清空，数字人档案与音色样本（行+文件）保留 | avatar=1 timbre=1
PASS | low 账号积分账户与账本保留且不变式成立（余额 0 === 流水合计 0） | balance=0 ledgerSum=0
PASS | boundary 账号（不足仅 3 天）消息、会话与回忆摘要原样保留 | msgs=2 convs=1
PASS | rich 账号（余额足够正常聊天）即使 points.updated_at 很旧也原样保留 | msgs=2 balance=258
PASS | 积分不足清理不删同意留痕，也不影响主账号未到期消息 | consent=2 fresh=1
PASS | 积分不足清理再跑一轮幂等（已清空账号不再命中、不重复删） | {"users":0,"m":0,"a":0}

合计 51 项，失败 0 项
提示：本轮 DATA_DIR 没能删干净（<LOCAL_REPO_DIR>\data-qa-retention），Windows 上常见于进程句柄未释放，可稍后手动删
QA_RETENTION_EXIT=0
=== qa-rights 2026-12-25T18:29:06+08:00 ===
PASS | 自起 mock 实例就绪，且确认是本项目的服务 | app=微极简网页聊天
PASS | 账号 A 注册成功 | status=201
PASS | 档案写入成功（导出要能带回这两个字段） | status=200 identity=老周，夜班司机
PASS | 上传聊天语音素材 | status=201 code=undefined
PASS | 语音往返一轮完成 | err=
PASS | 文字一轮完成
PASS | 账号 B 注册成功（越权用例要用它的消息）
PASS | B 也聊了一轮
PASS | B 也提交了一条举报（注销 A 后应原样保留） | status=201
PASS | A 提交一条聊天反馈（导出与注销都要覆盖它） | status=201 code=undefined
PASS | 导出接口返回 200 与包格式 | status=200 format=micro-chat.export.v1
PASS | 导出带说明文字（告诉你包里没有什么） | notes=5
PASS | 导出含账号与档案原文
PASS | 导出含会话与消息正文 | 会话 2 个 / 合计 4 条
PASS | 导出按会话带上数字人名字 | avatar_name=权利自检
PASS | 导出含素材清单与下载路径 | assets=2
PASS | 导出里的素材路径能真的下载到文件 | path=/api/v1/assets/c644bfec-3fbb-4a64-a56e-4cedec252554/file status=200 bytes=112044 mime=audio/wav
PASS | 导出含同意留痕并带可读标签 | consent=3
PASS | 导出含聊天反馈（只有类型与本人写的说明，没有对话原文副本） | feedback=1
PASS | 导出含额度流水且与余额对得上 | balance=2 rows=3
PASS | 导出含保留期与协议版本口径 | {"chat_days":90,"log_days":30,"timbre_days":365,"low_balance_days":7,"call_days":90}
PASS | 导出不含口令哈希/会话哈希/密钥/双因子密钥
PASS | 导出里没有别人的内容
PASS | 重复导出不会重复记同意留痕（当日去重） | data_exported=1
PASS | 举报自己的一条 AI 回复成功 | status=201 code=undefined
PASS | 理由不在枚举内被拒 | code=VALIDATION_FAILED
PASS | 举报对象类型不在范围被拒 | code=VALIDATION_FAILED
PASS | 不能拿别人的消息来举报（越权指向查得到才报） | status=404 code=NOT_FOUND
PASS | 不能举报别人的数字人 | status=404 code=NOT_FOUND
PASS | 每日举报条数有上限（超出后拒收） | 已收 10 条后第 11 条 code=RATE_LIMITED
PASS | 我的举报列表只含自己的、字段完整 | items=10
PASS | 未处理的举报不透出结论字段
PASS | 后台举报接口对客户会话一律拒绝 | status=401 code=ADMIN_AUTH_REQUIRED
PASS | 注销缺打字确认时先拒（CONSENT_REQUIRED） | status=400 code=CONSENT_REQUIRED
PASS | 口令不对不许注销 | status=400 code=VALIDATION_FAILED
PASS | 注销前账号有内容可删 | consent=14 ledger=3 points=1 files=2
PASS | 打字「注销」+ 口令后可注销 | status=200 files=2 msgs=4
PASS | 注销返回匿名化后的用户名 | username=deleted-d16932a3
PASS | 注销说明保留了什么（不是静默处理） | retained=3
PASS | 注销响应里不带金额与支付话术
PASS | 注销后原会话立刻失效 | status=401 code=UNAUTHORIZED
PASS | 注销后用旧口令登不回来 | status=401 code=LOGIN_FAILED
PASS | 注销回执里的标识也登不进来 | status=401 code=LOGIN_FAILED
PASS | 注销把聊天内容全删了（消息、会话、数字人、素材行、档案、设备） | {"userRows":0,"userByName":0,"msgs":0,"convos":0,"avatars":0,"assets":0,"devices":0,"profile":0,"consent":0,"consentRaw":0,"ledger":0,"points":0,"orders":0,"reports":0,"feedback":0,"auditScrubbed":1,"auditLinked":0,"cleanupLinked":0,"cleanupUnlinked":1}
PASS | 账号行本身从数据库删除，旧用户名不复存在 | userRows=0
PASS | 积分账户与流水清零并从数据库删除（不保留账务凭据） | points 1 → 0 / ledger 3 → 0
PASS | 线下登记记录随账号删除 | orders=0
PASS | 同意留痕随账号一并删除（不再保留可识别或关联记录） | consent 14 → 0
PASS | 后台审计仅去标识化保留动作，不再关联账号标识 | scrubbed=1 linked=0
PASS | 未完成的清理任务解除账号关联后继续留在队列，已不关联已注销用户 | unlinked=1 linked=0
PASS | 本人提交的举报随注销一并清掉（正文是客户写的，指向的内容也没了） | 10 → 0
PASS | 本人提交的聊天反馈也随注销硬删（与举报同一条权利口径，不留悬挂记录） | 1 → 0
PASS | 素材文件从盘上删除、目录收尾干净 | 剩余文件=0
PASS | 注销 A 不影响 B 的登录态 | status=200
PASS | B 的数据完整，也读不到 A 的任何内容 | bytes=4731
PASS | 注销 A 不动 B 的举报（那挂在 B 名下） | reports=1

合计 56 项，失败 0 项
QA_RIGHTS_EXIT=0

G.7 首次运行失败说明、tsconfig 恢复与最终状态说明
- 首次运行 qa-memory 原始失败行：
  FAIL | [mem/迁移] 迁移自检没有异常中断 | Error: error in index ix_memory_scope after drop column: no such column: follow_status
  （QA_MEMORY_EXIT=1；仅 1/58 失败，其余通过。原因是测试 fixture 回退旧表结构时未删除上一轮 m2-16 新索引，属于测试夹具兼容问题；补 DROP INDEX 后最终 66/66 通过，业务代码未改。）
- 首次运行 qa-yiban 原始失败行：
  FAIL | [P/源码钉] 聊天里的自动整理走 models.insertMemory 那一处写入点，且带 origin 与幂等键
  （QA_YIBAN_EXIT=1；仅 1/185 失败。原因是源码钉仍要求前一轮已迁移掉的旧架构；按新架构更新钉后 185/185 通过，业务断言未放松。）
- qa-retention 原始输出末尾出现“本轮 DATA_DIR 没能删干净（...data-qa-retention）...可稍后手动删”，这是 Windows 进程句柄未释放导致的测试目录清理提示，不影响断言与退出码（EXIT=0）；该目录是套件自用的隔离目录，不是真实 data/。本次未删除真实任何目录，保留该提示原样。
- 隔离数据：qa-golden、qa-s01-s05、qa-memory、qa-yiban、qa-retention、qa-rights 均使用各自隔离 DATA_DIR；真实 data/、backups/、uploads/、.env 未被读写或修改（本轮仅对这些隔离临时库执行迁移/写入）。
- tsconfig.json：运行 next dev 系列集成回归后曾被自动追加 .next-qramem/.next-qayiban includes；已按限制仅恢复该文件：git show HEAD:tsconfig.json > tsconfig.json。恢复后 git status --short tsconfig.json 无输出，并再次运行 npx tsc --noEmit 得 EXIT=0（0 字节）。
- 最终 git status --short（保留前序与本轮工作区改动；未 commit/tag/push）：
  M app/api/v1/tts/synthesize/route.ts
  M components/ChatPanel.tsx
  M deploy/crontab
  M docs/M1-契约.md
  M docs/openapi.yaml
  M instrumentation.ts
  M lib/account.ts
  M lib/call-summary.ts
  M lib/chat.ts
  M lib/client.ts
  M lib/db.ts
  M lib/models.ts
  M lib/retention.ts
  M package.json
  M scripts/qa-call.mjs
  M scripts/qa-memory.mjs
  M scripts/qa-step3.mjs
  M scripts/qa-yiban.mjs
  ?? lib/extract-tasks.ts
  ?? scripts/extract-sweep.mjs
  ?? scripts/qa-golden.mjs
  ?? scripts/qa-s01-s05.mjs
  其中本轮修改/新增的是 H 节清单；其余 M 文件（app/api/v1/tts/synthesize/route.ts、components/ChatPanel.tsx、docs/M1-契约.md、docs/openapi.yaml、lib/account.ts、lib/chat.ts、lib/client.ts、lib/db.ts、scripts/qa-call.mjs、scripts/qa-step3.mjs）均为前序阶段已有工作区改动，本轮未触碰。
```

## 5. 审查通道侧核验与脱敏复核实测（私有审查阶段记录）

注：以下保留私有审查阶段的实测记录；公开镜像在此基础上另有第 6 节的额外部署信息脱敏与公开版补丁复核。私有阶段的 `FULL-DIFF.patch` 为 12665 行、806954 字节（10 个 binary literal + 21 个文本 diff）；当前公开仓库中的 `audit/FULL-DIFF.patch` 为公开版 12774 行、812440 字节（11 个 binary literal + 20 个文本 diff），具体见第 6 节。

- 基线提交：`5f20d2a4b78bf311be3892c6f1b2d933083cd577`；标签 `pre-rectify-20261225` 剥离后一致。
- 待审代码快照提交（脱敏后 orphan 根提交）：`e869ef69caf1ed4d8c6164af59b61af835805fb9`。
- 审查分支历史：`review/yiban-code-audit` 仅 2 个提交（代码快照 + 审查材料），不含原 24 条基线祖先提交。
- 代码差异规模（基线 → 脱敏后快照）：31 个文件变化（27 修改 + 4 新增），3319 insertions / 287 deletions。
- `FULL-DIFF.patch`：12665 行、806954 字节；在干净基线 worktree 上 `git apply --check` 退出码 0、`git apply` 退出码 0，应用后索引树与快照提交比较退出码 0（完全一致）。
- 补丁脱敏处理：10 个含脱敏改动的文件以单向 Git binary literal 块编码，仅含脱敏后完整内容，不含基线旧敏感值；其余 21 个文件为常规文本 diff；补丁仅用于正向应用到基线，不支持 `-R` 还原旧基线。
- 阶段 3 的 12 个文件 SHA-256 与上一轮报告一致（已逐一校验）。
- 脱敏复查仅修改独立审查工作区：`deploy/admin-totp-onboard.md`、`docs/M1-契约.md`、`docs/微极简聊天_用户协议_2026-12-14.txt`、`docs/微极简聊天_隐私政策_2026-12-14.txt`、`lib/legal.ts`、`README.md`、`docs/微极简聊天_M1.1修复与接入报告.txt`、`docs/微极简聊天_M1项目详细报告.txt`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt`、`scripts/qa-hardening.mjs`，及审查材料 `audit/*.md` 与 `audit/FULL-DIFF.patch`；业务原工作区 22 条未提交改动无变化。
- 脱敏后全树扫描（197 个文件）：带个人用户名的 Windows 本机路径命中 0、个人 SSH 密钥文件名命中 0、非占位运营邮箱命中 0、未脱敏公网 IP 命中 0；剩余 IP 均为回环/私网/RFC 保留文档地址，邮箱均为 `example.com` 占位地址。
- 模拟手机号仅 `scripts/qa-yiban.mjs` 一处顺序数字虚构号；各 QA 脚本中的测试 `SESSION_SECRET`、假 `sk-` Key、测试密码与演示口令均为虚构测试夹具；未发现真实生产凭据。
- 语法检查：`node --check scripts/qa-hardening.mjs` EXIT=0；`node --check scripts/qa-yiban.mjs` EXIT=0。

## 6. 公开镜像复核补充（2026-12-25）

- 公开镜像仓库：`Rian06101/yiban-code-audit-public`（Public）；全新单一根提交，无 parent，不复制私有仓库历史。
- 对应私有审查分支 commit：`4d080b18531dd0c3df1028e8fce9af70d49d79e4`；私有代码快照 commit：`e869ef69caf1ed4d8c6164af59b61af835805fb9`。
- 公开版额外脱敏：仅修改 `deploy/admin-totp-onboard.md`、`deploy/crontab`、`docs/微极简聊天_M2交付汇报_2026-12-14.txt` 三个文档中的部署域名和服务器用户名路径为 `example.com` / `/srv` 占位，不改变业务代码或 4 个新增源文件。
- 公开版 `FULL-DIFF.patch`：12774 行、812440 字节；11 个脱敏相关文件以单向 Git binary literal 块编码（两段 literal 均为同一公开脱敏后内容，不回显基线旧值），其余 20 个文件为常规文本 diff。
- 公开版补丁验证：在干净基线 `5f20d2a4b78bf311be3892c6f1b2d933083cd577` 上，`git apply --check` 退出码 0、`git apply` 退出码 0；应用后的 187 个文件树与公开审查快照逐文件一致（差异 0）。
- 公开材料扫描：真实密钥/Token/Cookie/私钥 0；服务器公网 IP 0；个人 SSH 密钥文件名 0；非占位运营邮箱 0；带个人用户名的 Windows 本机路径 0；实际部署域名/服务器用户名路径 0；真实用户数据、数据库、备份、日志、聊天记录 0。
- 公开材料中保留的仅为虚构/保留值：`operator@example.com`、`TopSecret99@example.com`、RFC 5737 文档 IP（如 `198.51.100.99`）、回环地址 `127.0.0.1`/`localhost`、通用证书文件名占位 `KEY.pem`/`fullchain.pem`/`privkey.pem`、以及测试脚本中的虚构 `SESSION_SECRET`/假 `sk-` Key/临时测试口令。
- 模拟手机号：私有快照 `scripts/qa-yiban.mjs` 中顺序虚构号 `138*******78` 仅用于断言手机号不进入记忆提取；公开补丁变更行不含该手机号，属于虚构测试夹具。
- 本轮未修改原业务工作区、未访问真实 `data/`/`backups/`/`uploads/`/`.env`、未执行 deploy/PM2/真实数据库操作。
