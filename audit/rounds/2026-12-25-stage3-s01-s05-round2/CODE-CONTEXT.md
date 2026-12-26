# STAGE3-ROUND2-CODE-CONTEXT —— 第三阶段维修 · 第二轮审查代码上下文（只读导出）

导出时间：2026-12-26（本机 Windows）
代码位置：<LOCAL_REPO_DIR>
分支：feat/voice-call　　HEAD：5f20d2a4b78bf311be3892c6f1b2d933083cd577
版本口径：**工作区当前内容（HEAD + 未提交改动）**。所有行号均以工作区磁盘文件为准，不是 HEAD 提交版本的行号。
性质：只读导出。未修改任何业务代码，未执行格式化/修复/重构/迁移，未做数据库写入，未 commit / tag / push，未分支切换。
本文件不含任何密钥、Token、Cookie、口令或环境变量取值；出现的环境变量只以"名字"形式作为代码字面量存在。

---

## 0. 导出说明、源文件指纹与导出范围索引

导出方式：脚本按行段从工作区磁盘文件逐字切片（不重排、不改写、不省略），每个代码块标题给出「文件路径 · 起止行号 · 行数」，并附首行/末行锚点用于抽查对齐。
行号口径：全部为**工作区当前内容**的行号（HEAD 5f20d2a + 未提交改动）。lib/models.ts 与 lib/extract-tasks.ts 的磁盘版本与 HEAD 提交版本不同，请勿用 HEAD 版本对行号。

| 文件 | 工作区总行数 | 工作区字节数 | SHA-256（导出时） | 本次导出的行段（相邻区间已合并） |
| --- | --- | --- | --- | --- |
| lib/chat.ts | 1697 | 84308 | 844f4b24fbe139926d662173b91564a203a5faffdfaf89dec8cc4ae8920d8d61 | L586-600, L655-681, L684-730, L765-768, L1018-1029, L1336-1350, L1415-1441, L1461-1478 |
| lib/db.ts | 1298 | 64770 | 95f3579b1aae19aec88ac6a2b71c3bc5dc6cdec4b45629c04c3e4628b3aea1f9 | L99-131, L307-332, L358-402, L440-471, L670-680, L855-903, L905-1018, L1021-1101, L1103-1136, L1138-1158, L1160-1220 |
| lib/account.ts | 301 | 16167 | d2a8b42c4d8a14269ff76d6df665a2b806202af21bb4c0f5a891dee6ba0c87e2 | L1-9, L200-300 |
| lib/models.ts | 1416 | 62182 | 21326d4949980faf3f376179b24e206238a8e4b77fec9582bda95abadd051abe | L303-320, L466-486, L557-611, L645-668, L862-870, L896-902, L961-1028, L1041-1064, L1066-1082, L1084-1158, L1160-1211, L1213-1253, L1255-1390 |
| lib/call-summary.ts | 416 | 20145 | 43f9d72c8713123abfb6bf4bd6d3c85075e8f66b20c5c386e955c72a3cd5fe94 | L1-416 |
| lib/extract-tasks.ts | 488 | 20861 | 1857747e1d3b98eb586acfb8a41378b04c6d3f55e8e97793cd3a1792db289783 | L1-488 |
| lib/yiban-memory.ts | 116 | 6272 | fb86bc4d56fb87479e44d1055772a74c131251fb7c2f7d583cdf5ffa8bc447d1 | L19-116 |
| lib/call-purge.ts | 108 | 5397 | 743a69bf417e6545f30ced91ea52ea3ae763996e870fef5c2125414f1a4e4460 | L1-108 |
| lib/retention.ts | 440 | 21254 | 08a9db96b3ef81c694b076b6711cae632651396c992038cc52ec948c4dff09e5 | L245-320, L340-350 |
| lib/call-billing.ts | 375 | 16032 | f40a54fb9462b759e1689c809294ecb0e4c21ecef5de0d2e961918c2cb9a0cac | L248-278 |
| instrumentation.ts | 52 | 3602 | 235fc7b47c0bbf3b64ce626d0dcda066a6b030abffef8b19eaa3ab793cbda0b1 | L28-52 |
| scripts/extract-sweep.mjs | 74 | 3672 | 10e44a0cd1a9e0621f75d28a7b19f7bd04d866e87b29a2081f80fc5ee721595e | L1-74 |

---

## A. lib/chat.ts —— 聊天保存、提取入队、字段来源与删除竞态

A 段回答的四个重点问题（先给结论，证据在下方行段与"四、额外交叉核对"）：

**A-Q1 入队时是否验证原始消息真实存在？——否。** `enqueueChatExtractTask`（lib/extract-tasks.ts L281-300）与它调用的 `enqueueExtractTask`（L118-159）只做 `INSERT OR IGNORE INTO memory_extract_task`，全程没有任何 `SELECT ... FROM message`。source_ref 直接取 `assistant.id`，不校验该行是否落库成功、是否属于本人。

**A-Q2 入队文本是否可能与数据库原始消息不一致？——入队瞬间一致，持久化后可能不一致。** 写消息行与入队用的是同一个 JS 变量 `userText`（lib/chat.ts L689-700 写库、L1434 入队），值同源于同一次执行；但入队后 `payload_json` 会被 `JSON.stringify(...).slice(0, 16_000)` 截断（lib/extract-tasks.ts L135），截断后的字符串可能与消息原文不同、甚至不是合法 JSON（详见问题 1）。

**A-Q3 Worker 执行时是否重新验证原始消息？——否。** `processChatExtractTaskDetailed`（lib/extract-tasks.ts L303-371）从认领结果行取 `payload_json` 解析，既不按 `source_ref` 回查 message，也不按 `conversation_id` 回查 conversation，更不检查消息的 `status`（completed/rejected/failed 都一视同仁）。

**A-Q4 用户删除消息后旧任务是否仍可能生成记忆？——分三种情形，其中一种会。** ①任务行被删（注销 lib/account.ts L259、低余额清理 lib/retention.ts L286、删数字人靠 FK 级联 lib/db.ts L953）→ 提交守卫命中 0 行 → `LeaseLostError` 整笔回滚，不写记忆；②任务行还在但 `payload_json` 已被清空（保留期删除 lib/retention.ts L270、删空会话 lib/models.ts L482、通话清理 lib/call-summary.ts L323）→ 之后执行时 `userText` 为空 → notes 为空 → 任务被标记 done，不写记忆；③**任务已被认领、payload 已读进 JS 内存，删除动作发生在这个窗口内 → 提交照常写入记忆**，因为 `commitExtractTask` 的守卫只校验 `status/lease_token/lease_expires_at`（L205），不校验来源数据是否还存在。该窗口长度 = 认领到提交之间（默认租约 `leaseTtlMs()` = 120_000ms，L88-92）。

**A-Q5 任务完成提交时是否有来源有效性检查？——没有来源校验，只有租约校验。** 对照：通话摘要那条链路在提交函数体内是有来源检查的（lib/call-summary.ts L157-166 要求 call_session 行存在且 `summary_status IN (pending,failed)`、avatar_profile 属于本人），聊天那条没有。

### A1. 聊天消息保存相关函数

链路：`runTurn()`（lib/chat.ts L472 起）在落库阶段先写 user 行、再写 assistant 行（assistant 初始 `content=''`、`status='streaming'`），流式结束后由 `updateMessage` 一次性写回正文与终态。

##### A1-1 落库 user + assistant 两行 ｜ lib/chat.ts · L684-L713（30 行，逐字复制）

> 起行 684 锚点：`// ---- 5. 危机分级 ----`
> 末行 713 锚点：`});`

```ts
    // ---- 5. 危机分级 ----
    const crisis = classifyCrisis(userText);
    const level = crisis.level;

    // ---- 6. 落库：user 行 + assistant 行（streaming） ----
    const userMsg = insertMessage({
      conversationId,
      role: 'user',
      content: userText,
      inputMode: input.inputMode,
      replyMode: mode,
      requestId: rid,
      status: 'completed',
      asrAssetId,
      crisisLevel: level,
      billed: false,
    });
    const assistant = insertMessage({
      conversationId,
      role: 'assistant',
      content: '',
      inputMode: input.inputMode,
      replyMode: mode,
      requestId: rid,
      status: 'streaming',
      rolePairId: userMsg.id,
      crisisLevel: level,
      // 比 user 行晚 1ms：同一毫秒内 ORDER BY created_at 的并列会退化成随机 UUID 序
      createdAt: new Date(new Date(userMsg.created_at).getTime() + 1).toISOString(),
    });
```

##### A1-2 输出侧终态变量 status 的确定 ｜ lib/chat.ts · L1018-L1029（12 行，逐字复制）

> 起行 1018 锚点：（空行）
> 末行 1029 锚点：`status = 'rejected';`

```ts

    // ---- 9. 输出侧命中禁止清单 → 按类别改写为简短安全回复（非危机不再套用心理危机热线模板） ----
    let finalText = emitted.join('');
    let status: MessageRow['status'] = 'completed';
    if (gate.blocked) {
      const category = gate.blockedCategory ?? 'policy_violation';
      finalText = formatSafeReply(category);
      emitted.length = 0;
      emitted.push(finalText);
      // 违规原文一句都不该到浏览器：扣住的尾句直接丢弃，rewrite 事件负责整条替换
      pendingDelta = [];
      status = 'rejected';
```

##### A1-3 回合收尾：updateMessage 写回正文/状态 + touchConversation ｜ lib/chat.ts · L1336-L1350（15 行，逐字复制）

> 起行 1336 锚点：`}`
> 末行 1350 锚点：`touchConversation(userId, conversationId);`

```ts
    }
    uPointsCharged = pointsCharged;
    uPointsRefunded = isCall ? 0 : billed ? unusedTts : hold ? hold.amount : 0;
    uBillingKind = isCall ? 'call_window' : 'chat_turn';
    uLlmCompletionChars = finalText.length;
    uLlmMs = Date.now() - started;
    updateMessage(userId, assistant.id, {
      content: finalText,
      status,
      billed,
      spoken_chars: spokenChars,
      seq: next(),
      crisis_level: level,
    });
    touchConversation(userId, conversationId);
```

##### A1-4 被依赖：insertMessage 与不导出的回读 messageByIdUnscoped ｜ lib/models.ts · L557-L611（55 行，逐字复制）

> 起行 557 锚点：`` export const userRequestId = (requestId: string) => `${requestId}#u`; ``
> 末行 611 锚点：`}`

```ts
export const userRequestId = (requestId: string) => `${requestId}#u`;

export function insertMessage(input: {
  conversationId: string;
  role: 'user' | 'assistant';
  content: string | null;
  inputMode: 'text' | 'voice';
  replyMode: 'follow' | 'text_only' | 'always_voice';
  requestId: string;
  status: MessageRow['status'];
  rolePairId?: string | null;
  asrAssetId?: string | null;
  audioAssetId?: string | null;
  crisisLevel?: string | null;
  billed?: boolean;
  /** 同一轮的两行落在同一毫秒时，UUID 次序是随机的；显式传 created_at 保证 user 行早于 assistant 行 */
  createdAt?: string;
}): MessageRow {
  const id = newId();
  const ts = input.createdAt ?? nowIso();
  run(
    `INSERT INTO message (
        id, conversation_id, role, content, input_mode, reply_mode, request_id, status,
        role_pair_id, audio_asset_id, asr_asset_id, billed, error_code, crisis_level,
        spoken_chars, seq, resumed_from_seq, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?)`,
    id,
    input.conversationId,
    input.role,
    input.content,
    input.inputMode,
    input.replyMode,
    input.role === 'user' ? userRequestId(input.requestId) : input.requestId,
    input.status,
    input.rolePairId ?? null,
    input.audioAssetId ?? null,
    input.asrAssetId ?? null,
    input.billed ? 1 : 0,
    null,
    input.crisisLevel ?? null,
    null,
    ts,
  );
  return messageByIdUnscoped(id)!;
}

/**
 * 只给"刚写完这一行、马上要把它读回来"的内部路径用（insertMessage 的回读）。
 * 任何请求侧读取都必须走带归属的查询（getMessageByRequestId / listMessages / historyForPrompt）：
 * 单按 message.id 放行等于把消息表变成全局可查的键，P0-01 的口径就是这么破的。
 * 所以这里刻意不导出——新增调用点会直接编译不过，逼调用方带上 user_id。
 */
function messageByIdUnscoped(id: string): MessageRow | undefined {
  return get(`SELECT * FROM message WHERE id=?`, id) as unknown as MessageRow | undefined;
}
```

##### A1-5 被依赖：updateMessage（带归属校验的 UPDATE message） ｜ lib/models.ts · L645-L668（24 行，逐字复制）

> 起行 645 锚点：`export function updateMessage(`
> 末行 668 锚点：`}`

```ts
export function updateMessage(
  userId: string,
  id: string,
  patch: Partial<Pick<MessageRow, 'content' | 'status' | 'audio_asset_id' | 'error_code' | 'spoken_chars' | 'seq' | 'crisis_level' | 'resumed_from_seq'>> & { billed?: boolean | number },
): void {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    sets.push(`${k}=?`);
    params.push(k === 'billed' ? (v ? 1 : 0) : v);
  }
  if (!sets.length) return;
  const owned = get(
    `SELECT 1 AS x FROM message m JOIN conversation c ON c.id = m.conversation_id WHERE m.id=? AND c.user_id=?`,
    id,
    userId,
  );
  if (!owned) {
    console.warn(`[micro-chat] 拒绝更新不属于当前用户的消息 message=${String(id).slice(0, 8)}`);
    return;
  }
  params.push(id);
  run(`UPDATE message SET ${sets.join(', ')} WHERE id=?`, ...params);
}
```

要点：`insertMessage` 给 user 行的 `request_id` 加 `#u` 后缀（lib/models.ts L589 + L557），`message.request_id` 在表上是 `NOT NULL UNIQUE`（lib/db.ts L118），所以"一轮两行"共用一个 request_id 不冲突；`messageByIdUnscoped`（L609-611）刻意不导出，防止出现只按 message.id 的越权读取。

### A2. 消息保存后触发记忆提取任务的完整调用链

完整链（行号即调用点）：

1. lib/chat.ts L1427 门控：`!isCall && status === 'completed' && extractionAllowed(...)`（通话回合走 lib/call-summary.ts 那条，不双写）。
2. lib/chat.ts L1429 调 `enqueueChatExtractTask({userId, avatarId, conversationId, assistantMessageId: assistant.id, userText, known: memories.map(m => m.content)})`。
3. lib/extract-tasks.ts L281-300 `enqueueChatExtractTask` → L290 `enqueueExtractTask`：`task_type='chat_extract'`、`source_ref=assistantMessageId`、`origin=EXTRACT_ORIGIN`（常量值 'chat_extract'），payload 为 `{ userText, known: known.slice(0, 200) }`，`maxAttempts` 默认 2。
4. lib/extract-tasks.ts L136-155 `INSERT OR IGNORE`（唯一键 `UNIQUE(task_type, source_ref)`，建表见 lib/db.ts L971）→ changes=1 才算新建；L156-158 未新建时按 `task_type+source_ref` 回读已有 id。
5. lib/chat.ts L1437 `if (queued.created) scheduleChatExtractTask(queued.id)` → lib/extract-tasks.ts L379-387 `setTimeout(..., 0)` 里调 `processChatExtractTask`。
6. lib/extract-tasks.ts L303-371 `processChatExtractTaskDetailed`：L305 `claimExtractTask` → L310 解析 payload → L314 `extractChatNotes`（纯规则，事务外）→ L315 `commitExtractTask` → 事务内逐条 `countMemories` 额度检查（L317）+ `insertMemory`（L322）→ 守卫 UPDATE 置 done（L201-211）。
7. 异常分类与回写：L354-370 → `classifyExtractError`（L61-76）→ `failExtractTask`（L221-259）退避重试或置 dead。

三条兜底唤醒路径（不依赖本轮请求进程活着）：instrumentation.ts L42-43 启动小批恢复；scripts/extract-sweep.mjs（deploy/crontab L48 每 10 分钟）；lib/call-summary.ts L360 通话清理队列扫描时顺带 `sweepExtractTasks({limit: 5})`。

整链代码见 A3（lib/extract-tasks.ts 全文）与下方 chat.ts 调用点原文。

##### A2-1 唯一生产调用点（含设计注释） ｜ lib/chat.ts · L1415-L1441（27 行，逐字复制）

> 起行 1415 锚点：`/* ---- 11b. 回合收尾后自动整理回忆（item 6 的"长期记忆"沉淀，异步、不阻塞 done） ----`
> 末行 1441 锚点：`}`

```ts
    /* ---- 11b. 回合收尾后自动整理回忆（item 6 的"长期记忆"沉淀，异步、不阻塞 done） ----
     * 三条硬约束：
     *   1) 只搬用户自己这轮的**原话**，不改写、不归纳——"AI 推测不得自动入库"是这条链路的红线。
     *   2) 写入仍走 models.insertMemory 那唯一一处 INSERT：origin='chat_extract' + dedup_key，
     *      同一句在同一个人的档下最多一条（唯一索引兜底）。
     *   3) 先落持久化任务 memory_extract_task（唯一键 chat_extract + assistant message id），
     *      setTimeout(…, 0) 只在 done 之后唤醒 worker；崩溃/失败由任务表租约与扫描器恢复，
     *      重复触发/重放由唯一键与 dedup_key 双保险，绝不重复写记忆、不把回复或计费带崩。
     * 开关：账号偏好 companion_prefs.auto_memory=false 或环境变量 YIBAN_EXTRACT_ENABLED=false 都不写；
     *      写进去的条目在「我的回忆」里看得见、能改能删（source_label 明说是系统自动整理）。
     * 通话回合不做：通话那条已有 lib/call-summary.ts 从摘要提取，两条路同时写同一批事实只会存出两份。
     */
    if (!isCall && status === 'completed' && extractionAllowed({ envEnabled: config.companion.extractEnabled, prefsAutoMemory: companionPrefs?.auto_memory })) {
      try {
        const queued = enqueueChatExtractTask({
          userId,
          avatarId: avatar.id,
          conversationId,
          assistantMessageId: assistant.id,
          userText,
          known: memories.map((m) => m.content),
        });
        if (queued.created) scheduleChatExtractTask(queued.id);
      } catch (e) {
        console.warn(`[micro-chat] yiban auto-memory enqueue failed rid=${rid}`, redactSecretText(e instanceof Error ? e.message : String(e)));
      }
    }
```

##### A2-2 finally：断流兜底 UPDATE + 空会话清理（与 A10 竞态相关） ｜ lib/chat.ts · L1461-L1478（18 行，逐字复制）

> 起行 1461 锚点：`} finally {`
> 末行 1478 锚点：`}`

```ts
  } finally {
    if (activeTurns.get(turnKey) === turnReg) activeTurns.delete(turnKey);
    unlinkReq();
    // 走到这里还没结算的预扣，就是"这一轮没成"：L3 拦截、失败、超时、以及客户端断流
    // （toSSEStream 在 done 之后与 cancel() 都会显式 iterator.return()，所以 finally 一定被执行）
    if (hold && !settled) releaseTurn(hold, userId, '本轮未成交，额度已退回');
    // 断流留下的 streaming 行：历史页会一直显示"正在回复"，重放也拿不到结论。
    // 只改仍是 streaming 的（正常结束的回合已在上面写过 completed/rejected/failed），不动 billed。
    run(`UPDATE message SET status='failed', error_code='STREAM_ABORTED' WHERE role='assistant' AND request_id=? AND status='streaming'`, rid);
    // 上面那条 UPDATE 之后再来判空：正常结束/失败结束的回合都已经落了 user+assistant 两行，
    // 只有"预扣后、落库前"就抛错的回合才会留下空会话（例如 audio_asset_id 指向不存在的素材）。
    if (openedConversation) {
      try {
        deleteEmptyConversation(userId, openedConversation);
      } catch (e) {
        console.warn(`[micro-chat] 清理空会话失败 rid=${rid}`, redactSecretText((e as Error).message));
      }
    }
```

##### A2-3 启动期恢复入口（S-03） ｜ instrumentation.ts · L28-L52（25 行，逐字复制）

> 起行 28 锚点：`// ASR 走百炼时提前探一次 ffmpeg（结果按进程缓存），把"转码到底用哪个二进制"写在启动日志里`
> 末行 52 锚点：`}`

```ts
      // ASR 走百炼时提前探一次 ffmpeg（结果按进程缓存），把"转码到底用哪个二进制"写在启动日志里
      if (config.providers.asr === 'bailian') {
        const { ffmpegStatus } = await import('@/lib/ffmpeg');
        await ffmpegStatus();
      }
      // 静态加密用的是哪条密钥路线（只报模式，不报任何密钥值）。生产期望看到 enc-key
      const { secretKeyMode } = await import('@/lib/crypto');
      console.log(`[micro-chat] TOTP 静态加密密钥来源：${secretKeyMode()}（生产应为 enc-key）`);
      const { ensureSeed } = await import('@/lib/seed');
      const r = await ensureSeed();
      // 日志里不写演示口令明文（P1-05）：账号名可公开，口令只留在开发文档里
      if (r.seeded) console.log('[micro-chat] 已灌入演示数据（开发/显式开启环境，账号 demo）');
      else if (r.reason) console.log(`[micro-chat] 演示数据未灌入：${r.reason}`);
      // S-03：启动时小批量恢复提取任务（构建期/单测导入不会走到这里；函数内部还会再校验 NEXT_PHASE）
      const { startupExtractRecovery } = await import('@/lib/extract-tasks');
      const rec = startupExtractRecovery({ limit: 10 });
      if (rec.ran && (rec.scanned || rec.dead)) {
        console.log(`[micro-chat] 启动恢复提取任务：scanned=${rec.scanned} done=${rec.done} pending=${rec.pending} dead=${rec.dead} skipped=${rec.skipped}`);
      }
    } catch (e) {
      const { redactSecretText } = await import('@/lib/errors');
      console.error('[micro-chat] 启动初始化失败', redactSecretText(e instanceof Error ? (e.stack ?? e.message) : String(e)).slice(0, 800));
    }
  }
}
```

##### A2-4 crontab 恢复扫描脚本（整文件） ｜ scripts/extract-sweep.mjs · L1-L74（74 行，逐字复制）

> 起行 1 锚点：`#!/usr/bin/env node`
> 末行 74 锚点：`}`

```js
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
```

### A3. enqueueChatExtractTask 完整实现（连同其依赖的整套任务原语）

本文件是本轮维修的核心，一次性整文件导出（L1-488），后续 A/B/C/D/E 与"四、额外交叉核对"引用的行号都落在这段里，避免同一代码重复出现导致版本混淆。

##### A3-1 lib/extract-tasks.ts 全文 ｜ lib/extract-tasks.ts · L1-L488（488 行，逐字复制）

> 起行 1 锚点：`/**`
> 末行 488 锚点：`}`

```ts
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
```

##### A3-2 被依赖：提取规则纯函数（extractChatNotes / noteDedupKey / extractionAllowed / EXTRACT_ORIGIN） ｜ lib/yiban-memory.ts · L19-L116（98 行，逐字复制）

> 起行 19 锚点：`export type ExtractedNote = {`
> 末行 116 锚点：`}`

```ts
export type ExtractedNote = {
  /** 用户原话（只在两端去空白、限长），不改写、不归纳 */
  content: string;
  /** 入库分类：待跟进 / 近况 */
  category: string;
  /** 入库标签（含"自动"，界面上据此说明这条是系统整理的） */
  tags: string[];
  kind: 'lead' | 'recent';
};

/** 标签里的「约定」是给 lib/yiban-prompt 的 FOLLOW_UP_MARKERS 认的，别改成别的词 */
export const EXTRACT_CATEGORY = { lead: '待跟进', recent: '近况' } as const;
export const EXTRACT_TAGS = { lead: ['忆伴', '自动', '约定'], recent: ['忆伴', '自动', '近况'] } as const;
export const EXTRACT_ORIGIN = 'chat_extract';

/** 一句太短（"嗯""好"）没登记价值；太长的一条会把回忆预算吃光 */
export const EXTRACT_MIN_CHARS = 6;
export const EXTRACT_MAX_CHARS = 120;
/** 每轮最多自动整理几条：宁少不多，攒一堆"自动回忆"比漏一条更让人反感 */
export const EXTRACT_PER_TURN = 2;

/** 约定/要去做的事——这些是"下次还能问"的形状词 */
export const LEAD_RE =
  /(说好了|约定|约定好|答应我|答应|改天|下次|下回|等我|记得|别忘了|别忘|提醒|复查|体检|去做|去医院|回来看|来看我|带他去|周末|下周|下个月|月底|过两天|年前)/;

/** 用户近况——只认具体事件词，不认"刚/最近"这种到处都有的虚词，否则一句话就能骗进库 */
export const RECENT_RE =
  /(住院|出院|做手术|动了手术|复查|体检|毕业|考上|录取|保研|换工作|新工作|入职|辞职|离职|升职|涨薪|搬家|买房|卖房|买车|考试|拿到证|结婚|离婚|怀孕|生了|出差|项目上线|签了合同|拿offer|拿到offer|转正|开学)/i;

/** 疑问句不入库：用户问"你还记得我上次体检那事吗"是在提旧事，不是登记新事实 */
const QUESTION_RE = /[？?]\s*$|吗[？?]?\s*$|呢[？?]?\s*$|是不是|有没有|能不能/;

/** 手机号/卡号/身份证号这类长数字串、以及明显的口令，一律不自动进回忆库 */
const UNSAFE_RE = /(密码|口令|passw|token|secret|\d{11,}|[-–]\d{12,})/i;

/** 比对用的归一化：只留汉字与字母数字，标点与空白全去掉 */
export function normalizeNote(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9]/gu, '');
}

/**
 * 按句切。分隔符只认"句子结束"的标点与换行，逗号不动——
 * 按逗号切会把"我下周去复查，你等着"劈成两半，两半都不再是能看懂的一条事实。
 */
export function splitSentences(text: string): string[] {
  return String(text ?? '')
    .split(/[\n。！？!?；;]+/)
    .map((s) => s.replace(/^[\s、，,·—-]+/, '').trim())
    .filter(Boolean);
}

/**
 * 从用户这一句里挑值得登记的条目。
 * `existing` 传库里已有的回忆正文（也可以是 dedup_key 集合，比对都在 normalizeNote 之后做）。
 * 已存在的不重复返回；同一轮里同形的也只留一条。
 */
export function extractChatNotes(userText: string, existing?: (string | null | undefined)[] | Set<string> | null, limit = EXTRACT_PER_TURN): ExtractedNote[] {
  const seen = new Set<string>();
  for (const e of existing ?? []) {
    const k = normalizeNote(typeof e === 'string' ? e : '');
    if (k) seen.add(k);
  }
  const out: ExtractedNote[] = [];
  for (const s of splitSentences(userText)) {
    if (out.length >= Math.max(0, Math.trunc(limit))) break;
    const norm = normalizeNote(s);
    if (!norm) continue;
    if (s.length < EXTRACT_MIN_CHARS) continue;
    if (QUESTION_RE.test(s)) continue;
    if (UNSAFE_RE.test(s)) continue;
    if (seen.has(norm)) continue;
    const lead = LEAD_RE.test(s);
    const recent = !lead && RECENT_RE.test(s);
    if (!lead && !recent) continue;
    const kind = lead ? 'lead' : 'recent';
    seen.add(norm);
    out.push({ content: s.slice(0, EXTRACT_MAX_CHARS), category: EXTRACT_CATEGORY[kind], tags: [...EXTRACT_TAGS[kind]], kind });
  }
  return out;
}

/**
 * 幂等键：同一个用户、同一个数字人档下，同一句话只可能有一条。
 * 不带 conversationId 是有意的——用户在两个会话里说同一件事，那是同一条事实，不该存两遍。
 */
export function noteDedupKey(avatarId: string | null, content: string): string {
  const n = normalizeNote(content);
  let h = 5381;
  for (let i = 0; i < n.length; i++) h = ((h << 5) + h + n.charCodeAt(i)) >>> 0;
  return `chatx:${avatarId ?? 'g'}:${h.toString(36)}`;
}

/** 自动整理这一路的开关：账号偏好显式关掉、或服务端关掉了，就一条都不写 */
export function extractionAllowed(opts: { envEnabled: boolean; prefsAutoMemory: boolean | undefined }): boolean {
  return !!opts.envEnabled && opts.prefsAutoMemory !== false;
}
```

### A4. 所有调用 enqueueChatExtractTask 的位置

检索方式：`grep -rn --include=*.ts --include=*.tsx --include=*.mjs enqueueChatExtractTask`（排除 node_modules / .next）。全仓库命中如下：

**生产代码（1 处）**
- lib/chat.ts:1429 —— `runTurn()` 回合收尾后入队（A2-1 原文）。
- lib/extract-tasks.ts:281 —— 函数定义本身。

**测试/自检脚本（不参与线上运行）**
- scripts/qa-golden.mjs：419、506、523、540、579、609、627、653、657、875 行。
- scripts/qa-s01-s05.mjs：136、148、155、169、183、219、233、247、373、394、432、447、455、467、472、476、493、494、517、518、534、569、570、586 行。
- scripts/qa-yiban.mjs:253 —— 不真正调用，只做源码文本断言（`has(chatSrc, 'enqueueChatExtractTask(')` 且断言 chat.ts / extract-tasks.ts 里不出现 `INSERT INTO memory_item`）。

**编译产物（非源码，gitignored）**
- .tmp-lib-load-golden/models/{chat,extract-tasks,call-summary}.mjs 与 .tmp-lib-load-smoke/models/*.mjs 是 ts→mjs 的临时转译副本，由 `.gitignore:35` 的 `.tmp-*` 规则忽略。注意 .tmp-lib-load-smoke 那份是较早版本（其 call-summary.mjs 未包含 `clearExtractTaskPayloadForConversation`），核对时不要以它为准。

### A5. assistantMessageId 的生成、传递和校验

生成：`insertMessage` 内 `const id = newId()`（lib/models.ts L575），回读整行后返回（L600）。
传递：lib/chat.ts L701 `const assistant = insertMessage({...})` → L724 `meta` 事件 `message_id: assistant.id` → L1433 `assistantMessageId: assistant.id` → lib/extract-tasks.ts L285 形参 → L295 `sourceRef: input.assistantMessageId` → 落库 `memory_extract_task.source_ref`。
校验：**没有任何一处校验这条 assistant 消息是否真实存在**。入队不查 message 表；执行不查；提交不查。唯一的约束是 `UNIQUE(task_type, source_ref)`（lib/db.ts L971）带来的幂等，以及 `source_ref TEXT NOT NULL`（L957）。
附带事实：`message.request_id` 是 UNIQUE（lib/db.ts L118），而 `assistantMessageId` 是主键 id，两者不是同一维度；`updateMessage`（lib/models.ts L645-668）与断流兜底 UPDATE（lib/chat.ts L1469）都只改 `status/content`，不会改 id，因此 source_ref 不会因为消息被改写而漂移。

##### A5-1 assistant.id 的产生与 meta 事件传递 ｜ lib/chat.ts · L684-L730（47 行，逐字复制）

> 起行 684 锚点：`// ---- 5. 危机分级 ----`
> 末行 730 锚点：`asr_warning: asrWarning,`

```ts
    // ---- 5. 危机分级 ----
    const crisis = classifyCrisis(userText);
    const level = crisis.level;

    // ---- 6. 落库：user 行 + assistant 行（streaming） ----
    const userMsg = insertMessage({
      conversationId,
      role: 'user',
      content: userText,
      inputMode: input.inputMode,
      replyMode: mode,
      requestId: rid,
      status: 'completed',
      asrAssetId,
      crisisLevel: level,
      billed: false,
    });
    const assistant = insertMessage({
      conversationId,
      role: 'assistant',
      content: '',
      inputMode: input.inputMode,
      replyMode: mode,
      requestId: rid,
      status: 'streaming',
      rolePairId: userMsg.id,
      crisisLevel: level,
      // 比 user 行晚 1ms：同一毫秒内 ORDER BY created_at 的并列会退化成随机 UUID 序
      createdAt: new Date(new Date(userMsg.created_at).getTime() + 1).toISOString(),
    });

    // 契约 §4.12：v1.8 起这个标记只表示"本轮要在界面上展示身份提示"（前端据此渲染不可关闭的首轮横幅），
    // 不再决定正文是否前置那句统一声明——日常回复的正文与语音都是模型原话。
    const disclose = isFirstAssistantMessage(userId, conversationId) || conversationJustCreated(userId, conversationId);
    uTurnStarted = true;

    yield {
      seq: next(),
      event: 'meta',
      data: {
        message_id: assistant.id,
        conversation_id: conversationId,
        user_message_id: userMsg.id,
        reply_mode: mode,
        crisis_level: level,
        ai_disclosure: disclose,
        asr_warning: asrWarning,
```

### A6. payload.userText 的来源、传递和校验

来源分两支，最终都是同一个 `let userText: string`（lib/chat.ts L593）：
- 语音支：ASR 结果 `r.text`（L657），空文本视为识别失败并抛 `ASR_FAILED`（L663），此时不落消息、不入队。
- 文字支：`(input.content ?? '').trim()`（L678），空值抛 `MESSAGE_EMPTY`（L679），超长抛 `VALIDATION_FAILED`（L680，上限 `config.limits.textChars`，代码默认 200，可配 40..8000）。
传递：L692 写进 user 消息行的 `content` → L1434 作为 `userText` 入队 → lib/extract-tasks.ts L297 `payload: {userText, known}` → L135 `JSON.stringify(...).slice(0, 16_000)` 落 `payload_json` → L310-312 解析回 `userText` → L314 交给 `extractChatNotes`。
校验：入队侧没有额外校验（不再检查长度/敏感词，因为消息本身在 L678-680 已过一遍）；执行侧只做 `String(payload.userText ?? '')`（L312），无长度、无 schema 校验。
**注意**：入队用的是"用户原话"，而 `extractChatNotes`（lib/yiban-memory.ts L77-100）是纯规则筛选（问号句、含 11 位以上数字/口令词的句子、过短句子都不入库，每轮最多 `EXTRACT_PER_TURN=2` 条，单条截 `EXTRACT_MAX_CHARS=120`），不做改写归纳——这条与注释承诺一致。

##### A6-1 userText 声明与语音/文字分支入口 ｜ lib/chat.ts · L586-L600（15 行，逐字复制）

> 起行 586 锚点：`conversationId = conv.id;`
> 末行 600 锚点：`if (!input.audioAssetId) throw new AppError('MESSAGE_EMPTY', '语音消息缺少 audio_asset_id');`

```ts
      conversationId = conv.id;
      openedConversation = conv.id;
    }
    uConvId = conversationId;
    uAvatarId = avatar.id;

    // ---- 4. 输入侧内容 ----
    let userText: string;
    let asrAssetId: string | null = null;
    let asrWarning: string | null = null;
    let asrSec = 0;
    let asrMeta: AsrResult['meta'] | null = null;
    if (isVoice) {
      try {
        if (!input.audioAssetId) throw new AppError('MESSAGE_EMPTY', '语音消息缺少 audio_asset_id');
```

##### A6-2 userText 两条来源与校验 ｜ lib/chat.ts · L655-L681（27 行，逐字复制）

> 起行 655 锚点：`if (turnCtl.signal.aborted) throw new AppError('STREAM_ABORTED');`
> 末行 681 锚点：`}`

```ts
          if (turnCtl.signal.aborted) throw new AppError('STREAM_ABORTED');
          uAsrMs = Date.now() - asrStartedAt;
          userText = r.text;
          uAsrChars = userText.length;
          asrWarning = r.warning ?? null;
          asrMeta = r.meta ?? null;
          // 真空音频/没听清时上游会回 200 + 空文本。空串直接进提示词，模型会对着"没说话"硬回一句，
          // 既扣了费又可能吐出不相关的安慰话，所以在这里当识别失败处理（不落消息、不计费）。
          if (!userText.trim()) throw new AppError('ASR_FAILED', '没听清这段录音，凑近麦克风再说一次');
        } catch (e) {
          // ASR 失败：不计费、不落消息；用户主动打断按 STREAM_ABORTED 收尾
          if (turnCtl.signal.aborted && !(e instanceof AppError && e.code === 'STREAM_ABORTED')) throw new AppError('STREAM_ABORTED');
          throw e instanceof AppError ? e : new AppError('ASR_FAILED');
        } finally {
          clearTimeout(asrTimer);
          unlinkTurn();
        }
      } catch (e) {
        // 走到这里消息还没落库：这次上传的临时录音（purpose=message）不能留成孤立素材/文件
        if (input.audioAssetId) discardUnusedUpload(userId, input.audioAssetId);
        throw e instanceof AppError ? e : new AppError('ASR_FAILED');
      }
    } else {
      userText = (input.content ?? '').trim();
      if (!userText) throw new AppError('MESSAGE_EMPTY', '先说点什么吧');
      if (userText.length > config.limits.textChars) throw new AppError('VALIDATION_FAILED', `单条最多 ${config.limits.textChars} 字`);
    }
```

### A7. known 的来源和处理

来源：lib/chat.ts L767 `const memView = memoriesForPrompt(userId, avatar.id, { query: userText })`，L768 `const memories = memView.items`，L1435 `known: memories.map((m) => m.content)`。也就是说 `known` 是**本轮提示词实际选中的那几条回忆正文**（经过 `allowedMemorySql` 硬过滤 + 评分排序 + 字符预算截断），不是该用户的全部回忆，也不是数据库快照。
处理：lib/extract-tasks.ts L297 `known.slice(0, 200)` 一起塞进 payload；执行时 L313 `Array.isArray(payload.known) ? payload.known.map(String) : []`；L314 传给 `extractChatNotes(userText, known, 2)`，在 `normalizeNote` 归一化后做"已存在就不重复返回"的跳过（lib/yiban-memory.ts L78-91）。
时间差风险：`known` 是**入队时刻**的快照。任务被延后执行（退避重试、进程崩溃后由扫描器接管）时，用户在此之间新增/删除的回忆不会反映在 `known` 里；但真正挡重复的是数据库唯一索引 `ux_memory_dedup(user_id, dedup_key)`（lib/db.ts L899）与 `noteDedupKey`（lib/yiban-memory.ts L106-111），所以 `known` 过期只影响"少跳几次"，不影响重复入库。

##### A7-1 known 的来源（memoriesForPrompt） ｜ lib/chat.ts · L765-L768（4 行，逐字复制）

> 起行 765 锚点：`// ---- 8. LLM 流式（首包 15s / 整轮 60s / 连接类失败自动重试一次） ----`
> 末行 768 锚点：`const memories = memView.items;`

```ts
    // ---- 8. LLM 流式（首包 15s / 整轮 60s / 连接类失败自动重试一次） ----
    const history = historyForPrompt(userId, conversationId, 20);
    const memView = memoriesForPrompt(userId, avatar.id, { query: userText });
    const memories = memView.items;
```

### A8. 聊天消息删除相关函数

**先给一个可能改变审查重点的事实**：本仓库当前**没有面向用户的"删除单条聊天消息"接口**。证据：`app/api/v1` 下带 DELETE 处理器的路由只有 assets/[id]、avatars/[id]、avatars/[id]/voice、me、me/whoami/[id]、memories/[id]；`grep -rn 'DELETE FROM message' lib/ app/` 只命中三处服务端内部路径（call-summary.ts:324、retention.ts:271、retention.ts:277）。因此"A-Q4 里用户删除消息"在现网只能通过 ①删除数字人（会话随 FK 级联）②保留期到期 ③低余额满期清理 ④通话原文清理 ⑤注销账号 五条路实现，而不是用户手删某一句。
下面按路径导出删除函数本体。

##### A8-1 deleteEmptyConversation（只删 0 消息会话，含 S-05 清 payload） ｜ lib/models.ts · L466-L486（21 行，逐字复制）

> 起行 466 锚点：`/**`
> 末行 486 锚点：`}`

```ts
/**
 * 收掉"本轮自己新建、但一条消息都没落下"的会话。
 * 并发/频控/余额不足都已经提前到建会话之前，剩下的中途异常（素材不存在、识别失败、
 * 进程被掐）仍可能留下一个 0 条消息的空条目。这里只在确实没有消息时才删，删不动就算了，
 * 绝不碰已有消息的会话。message 表对 conversation 是 ON DELETE CASCADE，所以空判定必须先做。
 */
export function deleteEmptyConversation(userId: string, id: string): boolean {
  return tx(() => {
    const row = get(
      `SELECT (SELECT COUNT(*) FROM message WHERE conversation_id=?) AS n FROM conversation WHERE id=? AND user_id=?`,
      id,
      id,
      userId,
    ) as { n: number } | undefined;
    if (!row || row.n > 0) return false;
    // S-05：会话被用户删除时同步清掉关联提取任务里的原文（任务行保留，但不再留存原话）
    run(`UPDATE memory_extract_task SET payload_json=NULL, updated_at=? WHERE conversation_id=? AND payload_json IS NOT NULL`, nowIso(), id);
    run(`DELETE FROM conversation WHERE id=? AND user_id=?`, id, userId);
    return true;
  });
}
```

##### A8-2 deleteAvatar（会话/消息靠 FK 级联） ｜ lib/models.ts · L303-L320（18 行，逐字复制）

> 起行 303 锚点：`export function deleteAvatar(userId: string, id: string): void {`
> 末行 320 锚点：`}`

```ts
export function deleteAvatar(userId: string, id: string): void {
  // 与 PATCH/getAvatar 同口径：越权与不存在一律 NOT_FOUND，不再"静默成功 204"
  const cur = get(`SELECT id FROM avatar_profile WHERE id=? AND user_id=?`, id, userId) as { id: string } | undefined;
  require(cur, 'NOT_FOUND');
  tx(() => {
    const assets = all(`SELECT id, file_path FROM asset WHERE avatar_id=? OR id IN (SELECT avatar_image_asset_id FROM avatar_profile WHERE id=?)`, id, id) as {
      id: string;
      file_path: string;
    }[];
    // 会话与消息由 FK ON DELETE CASCADE 处理
    run(`UPDATE avatar_profile SET avatar_image_asset_id=NULL WHERE id=?`, id);
    run(`DELETE FROM avatar_profile WHERE id=? AND user_id=?`, id, userId);
    for (const a of assets) {
      run(`UPDATE asset SET status='pending_delete', updated_at=? WHERE id=?`, nowIso(), a.id);
      queueCleanup(userId, 'avatar', id, a.file_path);
    }
  });
}
```

##### A8-3 保留期/低余额清理事务（含 clearExtractTaskPayloadForSourceRefs） ｜ lib/retention.ts · L245-L320（76 行，逐字复制）

> 起行 245 锚点：（空行）
> 末行 320 锚点：`` AND NOT EXISTS (SELECT 1 FROM user u WHERE u.id = consent_log.user_id)`, ``

```ts

  // 1) 先把文件删掉（失败不阻塞：记 error 继续，行留在表里下轮再试）
  const gone = new Set<string>();
  for (const a of [...chatAssets, ...timbreAssets, ...lowAssets]) {
    const p = String(a.file_path ?? '');
    if (!p) continue;
    try {
      const abs = absOf(p);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
      gone.add(String(a.id));
    } catch (e) {
      r.file_errors.push(`${a.id}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  r.files = gone.size;

  // 2) 删引用，再删被引用的行：message -> asset
  tx(() => {
    const msgIds = all(
      `SELECT m.id FROM message m JOIN conversation c ON c.id = m.conversation_id WHERE m.created_at < ?${lowNotIn('c.user_id')} ORDER BY m.created_at LIMIT ?`,
      cutChat,
      ...lowIds,
      batch,
    ) as { id: string }[];
    // S-05：这些将被保留期删除的消息，其关联提取任务里的原话同步清掉；未到期消息的任务不动
    if (msgIds.length) clearExtractTaskPayloadForSourceRefs(msgIds.map((m) => m.id));
    for (const m of msgIds) run(`DELETE FROM message WHERE id=?`, m.id);

    // 积分不足满期账号：清理聊天消息、会话、聊天语音素材与回忆摘要（不动音色样本、数字人档案与积分账本）
    let lowMsgDeleted = 0;
    let lowConvDeleted = 0;
    if (lowIds.length) {
      lowMsgDeleted = run(`DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE user_id IN (${lowPh}))`, ...lowIds).changes;
      lowConvDeleted = run(`DELETE FROM conversation WHERE user_id IN (${lowPh})`, ...lowIds).changes;
      r.low_balance_memory_digests = run(
        `UPDATE customer_profile SET memory_digest=NULL, updated_at=? WHERE user_id IN (${lowPh}) AND memory_digest IS NOT NULL AND TRIM(memory_digest) <> ''`,
        nowTs,
        ...lowIds,
      ).changes;
      r.low_balance_memory_items = run(`DELETE FROM memory_item WHERE user_id IN (${lowPh})`, ...lowIds).changes;
      // m2-16：低余额满期清理同时清掉提取任务（避免残留指向已删会话/回忆的工作项）；映射随 memory_item 外键级联删除
      run(`DELETE FROM memory_extract_task WHERE user_id IN (${lowPh})`, ...lowIds);
    }
    r.messages = msgIds.length + lowMsgDeleted;
    r.low_balance_messages = lowMsgDeleted;
    r.low_balance_conversations = lowConvDeleted;

    let chatAssetsDeleted = 0;
    for (const a of chatAssets) chatAssetsDeleted += run(`DELETE FROM asset WHERE id=?`, a.id).changes;
    for (const a of timbreAssets) run(`DELETE FROM asset WHERE id=?`, a.id);
    let lowAssetsDeleted = 0;
    for (const a of lowAssets) lowAssetsDeleted += run(`DELETE FROM asset WHERE id=?`, a.id).changes;
    r.chat_assets = chatAssetsDeleted + lowAssetsDeleted;
    r.low_balance_assets = lowAssetsDeleted;

    // S-05：即将被保留期删除的空会话，其关联提取任务里的原话同步清掉
    run(
      `UPDATE memory_extract_task SET payload_json=NULL, updated_at=?
        WHERE payload_json IS NOT NULL AND conversation_id IN (
          SELECT c.id FROM conversation c WHERE c.updated_at < ? AND NOT EXISTS (SELECT 1 FROM message m WHERE m.conversation_id = c.id)${lowNotIn('c.user_id')}
        )`,
      nowTs,
      cutChat,
      ...lowIds,
    );
    const regConvDeleted = run(
      `DELETE FROM conversation WHERE updated_at < ? AND NOT EXISTS (SELECT 1 FROM message m WHERE m.conversation_id = conversation.id)${lowNotIn('user_id')}`,
      cutChat,
      ...lowIds,
    ).changes;
    r.conversations = regConvDeleted + lowConvDeleted;
    r.deleted_asset_rows = run(`DELETE FROM asset WHERE status='deleted' AND updated_at < ?`, cutLog).changes;
    r.audit_rows = run(`DELETE FROM admin_audit WHERE created_at < ?`, cutAudit).changes;
    r.consent_rows = run(
      `DELETE FROM consent_log WHERE created_at < ? AND ip IS NULL AND user_agent IS NULL
         AND NOT EXISTS (SELECT 1 FROM user u WHERE u.id = consent_log.user_id)`,
```

##### A8-4 purgeCallConversation（通话临时对话删除，详见 E 段） ｜ lib/call-summary.ts · L282-L330（49 行，逐字复制）

> 起行 282 锚点：`/** 清理通话临时对话与录音/合成素材：幂等，可被结算后、状态查询或补偿任务重复调用 */`
> 末行 330 锚点：`}`

```ts
/** 清理通话临时对话与录音/合成素材：幂等，可被结算后、状态查询或补偿任务重复调用 */
export function purgeCallConversation(callId: string, opts: { force?: boolean; purgeStatus?: CallPurgeStatus } = {}): boolean {
  const row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
  if (!row) return false;
  const decision = decideCallPurge(row, callPurgeOpts());
  const alreadyDone = PURGE_TERMINAL.includes(String(row.purge_status ?? '') as CallPurgeStatus);
  if (!opts.force) {
    // skip：活跃通话（还没结算）或已经清完；retry：摘要还值得再试一次，本轮只留标记不动原文
    if (decision.action === 'skip') return false;
    if (decision.action === 'retry') {
      if (String(row.purge_status ?? '') !== 'deferred') setCallPurge(callId, 'deferred', null);
      return false;
    }
  }
  // 已经清完的行被强制再叫一次（注销/到期硬删）：仍然跑一遍删除兜住残留，但不覆盖首次清理时间与 abandoned 标记
  const nextStatus: CallPurgeStatus = opts.purgeStatus ?? (decision.action === 'purge' ? decision.purgeStatus : 'done');
  const convId = row.conversation_id;
  const msgs = all(`SELECT asr_asset_id, audio_asset_id FROM message WHERE conversation_id=?`, convId) as {
    asr_asset_id: string | null;
    audio_asset_id: string | null;
  }[];
  const assetIds = new Set<string>();
  for (const m of msgs) {
    if (m.asr_asset_id) assetIds.add(m.asr_asset_id);
    if (m.audio_asset_id) assetIds.add(m.audio_asset_id);
  }
  // 同一次通话的 request_id 关联的素材（防止消息已被删但素材残留）
  const rids = all(`SELECT DISTINCT request_id FROM usage_record WHERE call_id=? AND request_id IS NOT NULL`, callId) as { request_id: string }[];
  for (const { request_id: rid } of rids) {
    const extra = all(
      `SELECT m.asr_asset_id, m.audio_asset_id FROM message m WHERE m.request_id=? OR m.request_id=?`,
      rid,
      `${rid}#u`,
    ) as { asr_asset_id: string | null; audio_asset_id: string | null }[];
    for (const m of extra) {
      if (m.asr_asset_id) assetIds.add(m.asr_asset_id);
      if (m.audio_asset_id) assetIds.add(m.audio_asset_id);
    }
  }
  tx(() => {
    // S-05：通话临时对话被清理/用户删除时，同步清掉关联提取任务里保存的原话
    clearExtractTaskPayloadForConversation(convId);
    run(`DELETE FROM message WHERE conversation_id=?`, convId);
    run(`DELETE FROM conversation WHERE id=? AND user_id=?`, convId, row.user_id);
  });
  for (const id of assetIds) removeAssetFile(String(row.user_id), id);
  setCallPurge(callId, alreadyDone && opts.force ? (String(row.purge_status) as CallPurgeStatus) : nextStatus, alreadyDone && row.purged_at ? null : nowIso());
  return true;
}
```

相关 DDL 事实：`message.conversation_id` 是 `NOT NULL REFERENCES conversation(id) ON DELETE CASCADE`（lib/db.ts L113），所以删会话必带删消息；`memory_extract_task.conversation_id` 与 `call_id` 是**裸 TEXT，没有外键**（lib/db.ts L954-955），删会话不会级联任务行——这正是代码里必须显式写 `clearExtractTaskPayloadFor*` 的原因。

##### A8-5 conversation / message 建表（级联与 request_id UNIQUE） ｜ lib/db.ts · L99-L131（33 行，逐字复制）

> 起行 99 锚点：`CREATE TABLE IF NOT EXISTS conversation (`
> 末行 131 锚点：`CREATE INDEX IF NOT EXISTS ix_message_conv_created ON message(conversation_id, created_at)`

```ts
CREATE TABLE IF NOT EXISTS conversation (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  avatar_id       TEXT NOT NULL REFERENCES avatar_profile(id) ON DELETE CASCADE,
  title           TEXT,
  last_message_at TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_conv_user_updated ON conversation(user_id, updated_at);
CREATE INDEX IF NOT EXISTS ix_conv_user_avatar ON conversation(user_id, avatar_id, updated_at);

CREATE TABLE IF NOT EXISTS message (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content          TEXT,
  input_mode       TEXT NOT NULL CHECK (input_mode IN ('text','voice')),
  reply_mode       TEXT NOT NULL CHECK (reply_mode IN ('follow','text_only','always_voice')),
  request_id       TEXT NOT NULL UNIQUE,
  status           TEXT NOT NULL CHECK (status IN ('streaming','completed','failed','degraded','rejected')),
  role_pair_id     TEXT,
  audio_asset_id   TEXT REFERENCES asset(id) ON DELETE SET NULL,
  asr_asset_id     TEXT REFERENCES asset(id) ON DELETE SET NULL,
  billed           INTEGER NOT NULL DEFAULT 0 CHECK (billed IN (0,1)),
  error_code       TEXT,
  crisis_level     TEXT,
  spoken_chars     INTEGER,
  seq              INTEGER NOT NULL DEFAULT 0,
  resumed_from_seq INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_message_conv_created ON message(conversation_id, created_at);
```

### A9. 删除消息时是否处理对应的 memory_extract_task

逐条对照（"处理"= 是否让 `source_ref` 等于该消息 id 的 chat_extract 任务不再留存原话/不再执行）：

| 删除路径 | 代码位置 | 对 memory_extract_task 做了什么 | 任务行是否残留 |
| --- | --- | --- | --- |
| 保留期删消息 | lib/retention.ts L270 | `clearExtractTaskPayloadForSourceRefs(msgIds)` 置 `payload_json=NULL` | **残留**（pending/leased 保留，注释 L454 明确"用于重试"） |
| 保留期删空会话 | lib/retention.ts L301-309 | 按 conversation_id 置 `payload_json=NULL` | 残留 |
| 低余额满期 | lib/retention.ts L277-286 | 直接 `DELETE FROM memory_extract_task WHERE user_id IN (...)` | 不残留 |
| 删空会话（回合收尾） | lib/models.ts L482 | 按 conversation_id 置 `payload_json=NULL` | 残留 |
| 通话原文清理 | lib/call-summary.ts L323 | `clearExtractTaskPayloadForConversation` 置 NULL | 残留 |
| 注销账号 | lib/account.ts L259 | `DELETE FROM memory_extract_task WHERE user_id=?` | 不残留 |
| 删除数字人 | 无显式处理 | 依赖 FK `avatar_id ... ON DELETE CASCADE`（lib/db.ts L953） | chat_extract 任务行会被级联删（入队时 avatarId 恒有值，lib/chat.ts L1431） |

结论：**只有"清 payload"与"整行删除"两种处理，没有任何一处把任务置为 cancelled/跳过执行**。清 payload 对尚未认领的 pending 任务有效（执行时解析成 `{}` → notes 空 → 直接 done）；对**已认领**任务无效（正文已在进程内存里）。
需要进一步核查：删数字人路径下，若历史任务行 `avatar_id IS NULL`（m2-16 之前的遗留或手工写入），FK 级联不会触发，任务行会残留。本次审查未查生产库行数分布（属数据库读取，未在只读导出范围内）。

##### A9-1 两个"清 payload"函数本体（不删行、不改状态） ｜ lib/extract-tasks.ts · L454-L479（26 行，逐字复制）

> 起行 454 锚点：`/** 用户删除会话/消息时同步清掉关联任务里的原文；pending/leased 任务会被保留用于重试，仅在数据被删除时清 payload。 */`
> 末行 479 锚点：`}`

```ts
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
```

### A10. 删除消息与提取任务执行之间是否有并发保护

有并发保护，但保护对象是"同一任务的多个执行者"，不是"任务与来源数据"。

- 事务与写锁：`tx()`（lib/db.ts L1196-1215）用 `BEGIN IMMEDIATE` 先取写锁，嵌套调用复用外层（`txDepth`），跨进程争用靠 `busy_timeout = 4000`（L456）排队；`assertSyncResult`（L1181-1186）禁止事务回调返回 Promise，杜绝"半截提交"。
- 认领原子性：`claimExtractTask`（lib/extract-tasks.ts L162-192）是单条条件 UPDATE，只有 `changes=1` 的那个进程拿到新一代 `lease_token`。
- 提交守卫：`commitExtractTask`（L198-215）的 UPDATE 条件为 `status='leased' AND lease_token=? AND lease_expires_at IS NOT NULL AND lease_expires_at > ?`（L204-205 原文），不命中即抛 `LeaseLostError` 整笔回滚（包括已经执行的 insertMemory）。
- 删除侧：retention 的删除在同一个 `tx()` 里先清 payload 再删消息（L262-271）；deleteEmptyConversation 在 `tx()` 里先清 payload 再删会话（L473-484）；注销在单个 `tx()` 里删任务行（L247-280）。所以"清 payload + 删消息"与"守卫置 done + 写记忆"必然串行，不会交错。

**保护不到的地方（本轮维修遗留缺口，代码可确认）**：守卫条件里没有 `payload_json IS NOT NULL`，也没有"来源 message/conversation 仍存在"的存在性子查询。于是：进程 A 在 t0 认领并读出 payload → 保留期任务在 t1 清 payload 并删消息 → 进程 A 在 t2 提交，UPDATE 仍命中（它自己的 token 未变、租约未过期）→ 由 t0 读到的旧原话生成的记忆照样落库。窗口即"认领→提交"，默认租约上限 120s（L88-92）。
对照实现：通话摘要那条链路在提交函数体里额外查了 `call_session` 行与 `avatar_profile` 归属（lib/call-summary.ts L157-166），聊天那条完全没有。

## B. lib/db.ts —— m2-16 迁移、两张表 DDL、事务边界与回滚

B 段重点问题的结论（证据在下方行段）：

**B-Q1 是否有防止重复任务的数据库约束？——有。** `UNIQUE(task_type, source_ref)`（lib/db.ts L971）。这是聊天与通话两条链路幂等的最终依据；代码侧的 `INSERT OR IGNORE`（extract-tasks.ts L137、L997）只是不抛错地利用它。

**B-Q2 是否有防止重复记忆映射的约束？——有，但语义比"每条记忆一条映射"弱。** 唯一索引 `ux_mapping_identity` 建在 `(user_id, source_kind, source_id, target_memory_id, scope_kind, IFNULL(avatar_id,''))`（L944-945）：同一个目标记忆允许存在多条不同 `source_id` 或不同 scope 的映射。因此"重复映射"是**允许存在**的，冲突交由读取侧 fail-closed 规则处理（lib/models.ts L1313-1330：只要同一条记忆有 >1 条合格映射就整条排除；getMemoryView/listMemories 把多映射行虚拟显示为 quarantined，L1012-1016、L1050-1054）。记忆本体的去重另有 `ux_memory_dedup(user_id, dedup_key) WHERE dedup_key IS NOT NULL`（L899，m2-08 首次建于 L678）。

**B-Q3 任务状态合法性是否由数据库约束保证？——部分是。** `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','leased','done','dead'))`（L960）、`task_type CHECK IN (chat_extract,call_summary)`（L956）、`origin CHECK IN (chat_extract,call_summary)`（L958）。**没有 CHECK 的**：`attempts`（仅 NOT NULL DEFAULT 0）、`max_attempts`（仅 NOT NULL DEFAULT 3，故 `attempts <= max_attempts` 不受约束）、`lease_token`（仅 DEFAULT 0）、`lease_owner`、`lease_expires_at`（可为 NULL 也可为未来/过去任意值）、`next_run_at`。另外 `call_session.summary_status`（L383）与 `purge_status`（L398）**完全没有 CHECK**，两套状态机里只有一套受数据库约束。

**B-Q4 lease_token / lease_until 等字段是否有必要约束和索引？——字段名是 `lease_expires_at`（无 lease_until）。有索引但不覆盖守卫列。** 现有索引两条：`ix_extract_task_claim(status, next_run_at, lease_expires_at)`（L973，服务扫描）与 `ix_extract_task_user(user_id, created_at)`（L974）。提交/失败回写的 WHERE 用 `id`（主键，够用）+`status+lease_token`，`lease_token` 不在任何索引里；由于按主键定位，实际不影响正确性，但"代际号"没有任何唯一性/单调性约束，只有代码里 `lease_token=lease_token+1` 递增（L174）。

**B-Q5 数据库层能否阻止已失效任务提交？——能阻止"任务本身失效"，不能阻止"来源数据失效"。** 任务被删（注销 L259 / 低余额 L286 / avatar 级联）→ `WHERE id=?` 命中 0 行 → 抛 `LeaseLostError` 回滚；租约过期或 token 已被新代际接管 → 同样 0 行回滚。但来源失效（消息被删、会话被删、通话被清理）在数据库层不可见：`memory_extract_task.conversation_id`、`call_id` 无外键（L954-955），`memory_item.conversation_id` 也无外键（L324），没有任何约束能把"提交"与"来源行不存在"关联起来。

### B1. m2-16 完整迁移（B2 memory_mapping 建表 / B3 memory_extract_task 建表 / B4 索引、唯一约束、外键、CHECK 都在本段内）

##### B1 m2-16-memory-mapping-extract-task 整步 ｜ lib/db.ts · L905-L1018（114 行，逐字复制）

> 起行 905 锚点：`{`
> 末行 1018 锚点：`},`

```ts
  {
    /**
     * 上线前维修（阶段3第2项前置之后）：记忆归属映射表 + 提取任务表 + 检索安全字段。
     * 只追加在迁移序列尾部，不改任何历史步骤；旧库升级与重复执行都走同一条幂等路径：
     *   · memory_mapping：每条 memory_item 的归属证据（auto_confirmed / confirmed / unresolved / quarantined / rejected）。
     *     目标记忆删除经外键级联清理；source_id/target 指向已不存在对象不会残留。
     *     缺失映射 = fail-closed；检索只信 status IN ('auto_confirmed','confirmed') 且无冲突的映射。
     *   · memory_extract_task：聊天自动整理与通话摘要共用的持久化任务（唯一键 task_type+source_ref），
     *     支持原子认领、lease_token 代际号、租约过期接管与有限重试（dead 死信）。
     *   · memory_item：补 scope_status（默认 active）与 importance（0-100，默认 0），检索先过滤 scope_status 再评分排序。
     *   · 历史回填：有明确归属证据的旧记忆写 auto_confirmed；无证据的写 unresolved（绝不猜全局/第一个数字人）；
     *     指向不存在或不属于本人数字人的写 quarantined。回填只 INSERT OR IGNORE，可重复执行。
     */
    id: 'm2-16-memory-mapping-extract-task',
    up: (d) => {
      d.exec(`CREATE TABLE IF NOT EXISTS memory_mapping (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
        target_memory_id TEXT NOT NULL REFERENCES memory_item(id) ON DELETE CASCADE,
        source_kind TEXT NOT NULL DEFAULT 'memory_item',
        source_id TEXT NOT NULL,
        scope_kind TEXT NOT NULL CHECK (scope_kind IN ('global','avatar')),
        avatar_id TEXT REFERENCES avatar_profile(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('auto_confirmed','confirmed','unresolved','quarantined','rejected')),
        evidence_type TEXT,
        evidence_ref TEXT,
        confidence REAL,
        reason TEXT,
        mapping_version TEXT NOT NULL DEFAULT 'm2-16-v1',
        resolved_by TEXT,
        resolved_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (
          (status = 'quarantined')
          OR (scope_kind = 'avatar' AND avatar_id IS NOT NULL)
          OR (scope_kind = 'global' AND avatar_id IS NULL)
        )
      )`);
      d.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_mapping_identity
        ON memory_mapping(user_id, source_kind, source_id, target_memory_id, scope_kind, IFNULL(avatar_id,''))`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_mapping_target ON memory_mapping(target_memory_id)`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_mapping_user_status ON memory_mapping(user_id, status)`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_mapping_avatar ON memory_mapping(avatar_id)`);

      d.exec(`CREATE TABLE IF NOT EXISTS memory_extract_task (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
        avatar_id TEXT REFERENCES avatar_profile(id) ON DELETE CASCADE,
        conversation_id TEXT,
        call_id TEXT,
        task_type TEXT NOT NULL CHECK (task_type IN ('chat_extract','call_summary')),
        source_ref TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('chat_extract','call_summary')),
        payload_json TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','leased','done','dead')),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        lease_token INTEGER NOT NULL DEFAULT 0,
        lease_owner TEXT,
        lease_expires_at TEXT,
        next_run_at TEXT NOT NULL,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT,
        UNIQUE(task_type, source_ref)
      )`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_extract_task_claim ON memory_extract_task(status, next_run_at, lease_expires_at)`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_extract_task_user ON memory_extract_task(user_id, created_at)`);

      const mcols = (d.prepare(`PRAGMA table_info(memory_item)`).all() as { name: string }[]).map((c) => c.name);
      if (!mcols.includes('scope_status')) {
        d.exec(`ALTER TABLE memory_item ADD COLUMN scope_status TEXT NOT NULL DEFAULT 'active'`);
      }
      if (!mcols.includes('importance')) {
        d.exec(`ALTER TABLE memory_item ADD COLUMN importance INTEGER NOT NULL DEFAULT 0`);
      }
      d.exec(`CREATE INDEX IF NOT EXISTS ix_memory_scope ON memory_item(user_id, scope_status, follow_status)`);

      backfillMemoryMappings(d);

      // 历史通话里摘要还没终态的：补建 call_summary 任务（幂等；历史重试次数沿用 summary_attempts，不重置）
      const now = new Date().toISOString();
      const callRows = d
        .prepare(
          `SELECT id, user_id, avatar_id, conversation_id, summary_attempts
             FROM call_session
            WHERE status <> 'active' AND summary_status IN ('pending','failed')`,
        )
        .all() as { id: string; user_id: string; avatar_id: string; conversation_id: string; summary_attempts: number | null }[];
      const insTask = d.prepare(
        `INSERT OR IGNORE INTO memory_extract_task
           (id, user_id, avatar_id, conversation_id, call_id, task_type, source_ref, origin, payload_json,
            status, attempts, max_attempts, lease_token, next_run_at, created_at, updated_at)
         VALUES (?,?,?,?,?, 'call_summary', ?, 'call_summary', NULL, 'pending', ?, ?, 0, ?, ?, ?)`,
      );
      for (const c of callRows) {
        insTask.run(
          `task_mig_${c.id}`,
          c.user_id,
          c.avatar_id,
          c.conversation_id,
          c.id,
          c.id,
          Math.max(0, Math.trunc(Number(c.summary_attempts ?? 0))),
          Math.max(1, Math.trunc(config.call.summaryMaxAttempts)),
          now,
          now,
          now,
        );
      }
    },
  },
```

### B5. 迁移执行顺序（MIGRATIONS 数组顺序，行号为 id 定义所在行）

m2-01-asset-purpose L474；m2-02-signup-ip L490；m2-03-points L500；m2-04-avatar-voice L519；m2-05-memory-safety L533；m2-06-memory-context L569；m2-07-voice-call L587；m2-08-call-v1 L649；m2-09-call-purge L687；m2-10-call-guard L719；m2-11-whoami-templates L742；m2-12-chat-feedback L761；m2-13-yiban-companion L796；m2-14-session-expiry L820；m2-15-memory-source-provenance L837；**m2-16-memory-mapping-extract-task L918（数组末位）**。

关键事实：`memory_mapping` 与 `memory_extract_task` 这两张表**只存在于 m2-16 里，不在顶部 SCHEMA 常量中**（全文件 `CREATE TABLE` 位置见 B8 说明）。因此新库也必须跑完 m2-16 才有这两张表；`scripts/extract-sweep.mjs L41-53` 正是据此在扫表前先探测 `schema_migration` 与 `sqlite_master`，缺表就 exit 2 而不是静默扫空表。

### B6. 迁移事务边界 + B7. 失败回滚逻辑

##### B6-7 migrate() 每步独立事务、异常 ROLLBACK 并抛出 ｜ lib/db.ts · L1138-L1158（21 行，逐字复制）

> 起行 1138 锚点：`/** 按序执行未登记的迁移步骤；每步独立事务，失败即回滚并抛出——宁可启动失败，也不要带着半套结构跑 */`
> 末行 1158 锚点：`}`

```ts
/** 按序执行未登记的迁移步骤；每步独立事务，失败即回滚并抛出——宁可启动失败，也不要带着半套结构跑 */
function migrate(d: DatabaseSync): void {
  d.exec(`CREATE TABLE IF NOT EXISTS schema_migration (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`);
  const applied = new Set((d.prepare(`SELECT id FROM schema_migration`).all() as { id: string }[]).map((r) => r.id));
  for (const step of MIGRATIONS) {
    if (applied.has(step.id)) continue;
    d.exec('BEGIN');
    try {
      step.up(d);
      d.prepare(`INSERT INTO schema_migration (id, applied_at) VALUES (?,?)`).run(step.id, new Date().toISOString());
      d.exec('COMMIT');
    } catch (e) {
      try {
        d.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw new Error(`[micro-chat] 数据库迁移 ${step.id} 失败：${(e as Error).message}`);
    }
  }
}
```

要点：顺序遍历 `MIGRATIONS`，已登记的跳过（L1141-1143）；每步 `BEGIN → step.up(d) → INSERT INTO schema_migration → COMMIT`；任一步抛错即 `ROLLBACK`（忽略回滚本身失败）并抛出 `数据库迁移 <id> 失败`，进程启动失败——注释 L1138 的口径是"宁可启动失败，也不带着半套结构跑"。

**两个值得审查者注意的细节（代码事实，不做定性）**：
1. 迁移用的是普通 `BEGIN`（延迟事务，L1144），而业务写入统一用 `BEGIN IMMEDIATE`（L1199）。迁移发生在 `db()` 首次初始化、`handle` 尚未赋值时（L449-461），此时同机其它进程若已在跑同一库，理论上存在"读-建表-写登记"的跨进程交错。需要进一步核查：现网是否可能有两个进程同时首次打开同一库（PM2 单实例 + 脚本并发时会触发）。
2. `m2-15` 的重建路径里有一处显式行数校验：`moved !== before → throw`（L892），配合 `DROP TABLE memory_item` → `ALTER ... RENAME TO memory_item`（L893-894），失败会由 `migrate` 的 ROLLBACK 兜住。m2-16 是纯追加建表 + `INSERT OR IGNORE` 回填，不存在同类风险。

### B8. 与这两张表相关的历史迁移与兼容处理

##### B8-1 memory_item 初始 SCHEMA DDL（FK/CHECK/无 conversation_id 外键） ｜ lib/db.ts · L307-L332（26 行，逐字复制）

> 起行 307 锚点：`CREATE TABLE IF NOT EXISTS memory_item (`
> 末行 332 锚点：`写在这里会让整段 exec 直接报 no such column，启动崩掉、升级路径断掉。 */`

```ts
CREATE TABLE IF NOT EXISTS memory_item (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  avatar_id         TEXT REFERENCES avatar_profile(id) ON DELETE CASCADE,
  content           TEXT NOT NULL,
  -- m2-15 起：source 多了 ai_extract（AI 自动提取、用户没逐字确认过的行）。老库由 m2-15 重建换掉窄 CHECK，新库直接带出。
  source            TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','admin','ai_extract')),
  occurred_at       TEXT,
  category          TEXT,
  tags              TEXT,
  follow_status     TEXT NOT NULL DEFAULT 'pending' CHECK (follow_status IN ('pending','resolved','dropped')),
  follow_updated_at TEXT,
  -- m2-08 起：来源标记（manual=用户本人；call_summary=通话摘要提取，已做去重键）
  origin            TEXT NOT NULL DEFAULT 'manual',
  dedup_key         TEXT,
  -- m2-13 忆伴：会话层记忆（骨架的 MemoryItem.session_id）。NULL = 不绑会话，
  -- 仍是原来的"用户全局档 / 某数字人档"两层语义；三层里最细的那一层，只影响读取筛选，不影响上限口径。
  conversation_id   TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_memory_user ON memory_item(user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_memory_avatar ON memory_item(avatar_id);
/* ix_memory_user_status / ix_memory_user_category 建在 m2-06 新增的列上，只能由那条迁移建（同上面 user.signup_ip 的口径）：
   SCHEMA 先于 migrate() 执行，从升级前的备份恢复出来的老库没有 follow_status 这一列，
   写在这里会让整段 exec 直接报 no such column，启动崩掉、升级路径断掉。 */
```

##### B8-2 m2-08 首次建 ux_memory_dedup（origin/dedup_key 补列） ｜ lib/db.ts · L670-L680（11 行，逐字复制）

> 起行 670 锚点：`add('ai_busy', 'INTEGER NOT NULL DEFAULT 0');`
> 末行 680 锚点：`},`

```ts
      add('ai_busy', 'INTEGER NOT NULL DEFAULT 0');
      add('user_speech_seq', 'INTEGER NOT NULL DEFAULT 0');
      d.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_call_idem ON call_session(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_call_active_lease ON call_session(status, last_heartbeat_at)`);
      const mcols = d.prepare(`PRAGMA table_info(memory_item)`).all() as { name: string }[];
      const mh = (n: string) => mcols.some((c) => c.name === n);
      if (!mh('origin')) d.exec(`ALTER TABLE memory_item ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual'`);
      if (!mh('dedup_key')) d.exec(`ALTER TABLE memory_item ADD COLUMN dedup_key TEXT`);
      d.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_memory_dedup ON memory_item(user_id, dedup_key) WHERE dedup_key IS NOT NULL`);
    },
  },
```

##### B8-3 m2-15 重建 memory_item 换宽 CHECK + 存量回填 ai_extract ｜ lib/db.ts · L855-L903（49 行，逐字复制）

> 起行 855 锚点：`'id',`
> 末行 903 锚点：`},`

```ts
        'id',
        'user_id',
        'avatar_id',
        'content',
        'source',
        'occurred_at',
        'category',
        'tags',
        'follow_status',
        'follow_updated_at',
        'origin',
        'dedup_key',
        'conversation_id',
        'created_at',
        'updated_at',
      ].join(', ');
      const before = Number((d.prepare(`SELECT COUNT(*) AS n FROM memory_item`).get() as { n: number }).n);
      d.exec(`
        CREATE TABLE memory_src_rebuild (
          id                TEXT PRIMARY KEY,
          user_id           TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
          avatar_id         TEXT REFERENCES avatar_profile(id) ON DELETE CASCADE,
          content           TEXT NOT NULL,
          source            TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','admin','ai_extract')),
          occurred_at       TEXT,
          category          TEXT,
          tags              TEXT,
          follow_status     TEXT NOT NULL DEFAULT 'pending' CHECK (follow_status IN ('pending','resolved','dropped')),
          follow_updated_at TEXT,
          origin            TEXT NOT NULL DEFAULT 'manual',
          dedup_key         TEXT,
          conversation_id   TEXT,
          created_at        TEXT NOT NULL,
          updated_at        TEXT NOT NULL
        )`);
      d.exec(`INSERT INTO memory_src_rebuild (${list}) SELECT ${list} FROM memory_item`);
      const moved = Number((d.prepare(`SELECT COUNT(*) AS n FROM memory_src_rebuild`).get() as { n: number }).n);
      if (moved !== before) throw new Error(`memory_item 重建行数对不上：${before} -> ${moved}`);
      d.exec(`DROP TABLE memory_item`);
      d.exec(`ALTER TABLE memory_src_rebuild RENAME TO memory_item`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_memory_user ON memory_item(user_id, created_at)`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_memory_avatar ON memory_item(avatar_id)`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_memory_user_status ON memory_item(user_id, follow_status, created_at)`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_memory_user_category ON memory_item(user_id, category)`);
      d.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_memory_dedup ON memory_item(user_id, dedup_key) WHERE dedup_key IS NOT NULL`);
      d.exec(`CREATE INDEX IF NOT EXISTS ix_memory_user_conv ON memory_item(user_id, conversation_id)`);
      // 存量回填：自动提取的两类来源本来就是 ai_extract，之前被统一记成了 user
      d.exec(`UPDATE memory_item SET source='ai_extract' WHERE origin IN ('call_summary','chat_extract')`);
    },
```

##### B8-4 backfillMemoryMappings 历史归属回填（幂等，四分类） ｜ lib/db.ts · L1021-L1101（81 行，逐字复制）

> 起行 1021 锚点：`/**`
> 末行 1101 锚点：`}`

```ts
/**
 * 历史记忆归属回填（幂等）：只为「目标尚无任何映射」的记忆补一条初始映射，绝不覆盖人工确认/隔离状态。
 * 规则（与报告 F3 一致，缺失/冲突不猜测）：
 *   · memory_item.avatar_id 非空且数字人存在且属于同一 user → auto_confirmed / avatar / legacy_explicit_avatar；
 *   · avatar_id 非空但数字人不存在或跨 user → quarantined（不猜、不注入）；
 *   · avatar_id 为空且 source='user' 且 origin='manual' → auto_confirmed / global / legacy_manual_global
 *     （旧世界用户手工建的未关联档回忆，语义就是用户级全局，有明确来源证据）；
 *   · 其余 avatar_id 为空（如自动提取行丢了归属）→ unresolved / global / missing_avatar_evidence，禁止注入。
 * 仅 INSERT OR IGNORE：第二次执行零新增、零修改；冲突检测交给检索侧的 fail-closed 规则。
 */
export function backfillMemoryMappings(d: DatabaseSync): { inserted: number; auto_confirmed: number; unresolved: number; quarantined: number } {
  const now = new Date().toISOString();
  const rows = d
    .prepare(
      `SELECT m.id, m.user_id, m.avatar_id, m.source, m.origin
         FROM memory_item m
        WHERE NOT EXISTS (SELECT 1 FROM memory_mapping mp WHERE mp.target_memory_id = m.id)
        ORDER BY m.created_at, m.id`,
    )
    .all() as { id: string; user_id: string; avatar_id: string | null; source: string; origin: string | null }[];
  const ins = d.prepare(
    `INSERT OR IGNORE INTO memory_mapping
       (id, user_id, target_memory_id, source_kind, source_id, scope_kind, avatar_id, status,
        evidence_type, evidence_ref, confidence, reason, mapping_version, created_at, updated_at)
     VALUES (?,?,?, 'memory_item', ?, ?, ?, ?, ?, ?, ?, ?, 'm2-16-v1', ?, ?)`,
  );
  const av = d.prepare(`SELECT id, user_id FROM avatar_profile WHERE id=?`);
  const out = { inserted: 0, auto_confirmed: 0, unresolved: 0, quarantined: 0 };
  for (const m of rows) {
    let scopeKind: 'global' | 'avatar' = 'global';
    let avatarId: string | null = null;
    let status: 'auto_confirmed' | 'unresolved' | 'quarantined' = 'unresolved';
    let evidenceType = 'missing_avatar_evidence';
    let reason = '缺少可证明归属的证据，禁止进入高置信记忆注入';
    let confidence = 0.4;
    if (m.avatar_id) {
      const a = av.get(m.avatar_id) as { id: string; user_id: string } | undefined;
      if (a && a.user_id === m.user_id) {
        scopeKind = 'avatar';
        avatarId = m.avatar_id;
        status = 'auto_confirmed';
        evidenceType = 'legacy_explicit_avatar';
        reason = '源记忆显式绑定该用户名下的数字人';
        confidence = 1;
      } else {
        // 指向不存在或别人的数字人：不能挂 FK，也不得猜测归属，记隔离态等人工复核
        scopeKind = 'global';
        avatarId = null;
        status = 'quarantined';
        evidenceType = 'avatar_owner_mismatch';
        reason = '源记忆绑定的数字人不存在或不属于该用户';
        confidence = 0;
      }
    } else if (m.source === 'user' && (m.origin ?? 'manual') === 'manual') {
      status = 'auto_confirmed';
      evidenceType = 'legacy_manual_global';
      reason = '旧世界用户手工创建的未关联档回忆（明确全局语义）';
      confidence = 0.9;
    }
    const r = ins.run(
      `mp_${m.id}`,
      m.user_id,
      m.id,
      m.id,
      scopeKind,
      avatarId,
      status,
      evidenceType,
      m.id,
      confidence,
      reason,
      now,
      now,
    );
    if (Number(r.changes) === 1) {
      out.inserted += 1;
      out[status] += 1;
    }
  }
  return out;
}
```

##### B8-5 insertMemoryMapping 写入归属映射唯一入口 ｜ lib/db.ts · L1103-L1136（34 行，逐字复制）

> 起行 1103 锚点：`/** 写入一条归属映射（仅供服务端新写入路径调用；客户端不可指定）。返回是否新增。 */`
> 末行 1136 锚点：`}`

```ts
/** 写入一条归属映射（仅供服务端新写入路径调用；客户端不可指定）。返回是否新增。 */
export function insertMemoryMapping(input: {
  userId: string;
  targetMemoryId: string;
  scopeKind: 'global' | 'avatar';
  avatarId: string | null;
  status?: 'auto_confirmed' | 'confirmed' | 'unresolved' | 'quarantined' | 'rejected';
  evidenceType: string;
  evidenceRef?: string | null;
  confidence?: number | null;
  reason?: string | null;
}): boolean {
  const ts = nowIso();
  const r = run(
    `INSERT OR IGNORE INTO memory_mapping
       (id, user_id, target_memory_id, source_kind, source_id, scope_kind, avatar_id, status,
        evidence_type, evidence_ref, confidence, reason, mapping_version, created_at, updated_at)
     VALUES (?,?,?, 'memory_item', ?, ?, ?, ?, ?, ?, ?, ?, 'm2-16-v1', ?, ?)`,
    `mp_${input.targetMemoryId}_${crypto.randomUUID().slice(0, 8)}`,
    input.userId,
    input.targetMemoryId,
    input.targetMemoryId,
    input.scopeKind,
    input.avatarId,
    input.status ?? 'auto_confirmed',
    input.evidenceType,
    input.evidenceRef ?? input.targetMemoryId,
    input.confidence ?? 1,
    input.reason ?? null,
    ts,
    ts,
  );
  return Number(r.changes) === 1;
}
```

兼容口径：m2-16 只做 `CREATE TABLE IF NOT EXISTS` + `ALTER ADD COLUMN`（先探测 `PRAGMA table_info`，L976-982）+ `INSERT OR IGNORE` 回填（L985 → `backfillMemoryMappings`，L1021-1030 注释说明"只为尚无任何映射的记忆补初始映射，绝不覆盖人工确认/隔离状态"），并只对无 `scope_status`/`importance` 的旧库补列；因此 m2-16 可重复执行、旧库升级与新库初始化走同一条路径（注释 L466 的设计意图）。

### B9. 事务原语与被依赖辅助（tx 嵌套 / 同步约束 / 连接 PRAGMA）

##### B9-1 schema_migration DDL + db() 初始化（PRAGMA foreign_keys/WAL/busy_timeout → SCHEMA → migrate） ｜ lib/db.ts · L440-L471（32 行，逐字复制）

> 起行 440 锚点：`/* ---- M2：轻量迁移版本表 ---- */`
> 末行 471 锚点：`const MIGRATIONS: MigrationStep[] = [`

```ts
/* ---- M2：轻量迁移版本表 ---- */
CREATE TABLE IF NOT EXISTS schema_migration (
  id         TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
`;

let handle: DatabaseSync | null = null;

export function db(): DatabaseSync {
  if (handle) return handle;
  fs.mkdirSync(config.data.dir, { recursive: true });
  fs.mkdirSync(config.data.uploadDir, { recursive: true });
  const d = new DatabaseSync(config.data.dbFile);
  d.exec('PRAGMA journal_mode = WAL;');
  d.exec('PRAGMA foreign_keys = ON;');
  d.exec('PRAGMA busy_timeout = 4000;');
  d.exec(SCHEMA);
  migrate(d);
  handle = d;
  return d;
}

/**
 * 轻量迁移：版本化、按序、单步事务、幂等登记。
 * M1 只有几行即兴 ALTER，库一旦跨版本就说不清"这台机器的结构到哪一步了"。
 * M2 起收口成有序步骤列表：新库靠 SCHEMA 直接建全，老库靠这里的步骤补齐，两边都登记进 schema_migration。
 * 注意：迁移在 handle 赋值之前跑，只能用传入的 d，不能用本文件的 run/get/all（会递归 db()）。
 */
type MigrationStep = { id: string; up: (d: DatabaseSync) => void };

const MIGRATIONS: MigrationStep[] = [
```

##### B9-2 all/get/run/assertSyncResult/tx/appliedMigrations/nowIso ｜ lib/db.ts · L1160-L1220（61 行，逐字复制）

> 起行 1160 锚点：`type Row = Record<string, unknown>;`
> 末行 1220 锚点：`}`

```ts
type Row = Record<string, unknown>;

export function all(sql: string, ...params: unknown[]): Row[] {
  return db().prepare(sql).all(...(params as never[])) as Row[];
}

export function get(sql: string, ...params: unknown[]): Row | undefined {
  return db().prepare(sql).get(...(params as never[])) as Row | undefined;
}

export function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
  return db().prepare(sql).run(...(params as never[])) as { changes: number; lastInsertRowid: number | bigint };
}

/**
 * 事务回调必须是同步函数（DB-01 约束）。
 * node:sqlite 是同步 API：如果误写成 `tx(async () => { ... await ... })`，fn() 立刻返回一个 Promise，
 * 旧实现会在 Promise 还没落定时就 COMMIT，之后的写入落在事务外、抛错时也回滚不了——"原子"只剩个样子。
 * 这里在 COMMIT 之前检查 thenable，命中就整笔回滚并大声抛错，而不是悄悄提交半截。
 * 需要 await 的逻辑（网络调用、文件 IO 之外）请放在 tx() 外面，或拆成多个同步事务。
 */
function assertSyncResult<T>(out: T): T {
  if (out !== null && (typeof out === 'object' || typeof out === 'function') && typeof (out as { then?: unknown }).then === 'function') {
    throw new Error('[micro-chat] tx() 回调必须是同步函数（检测到 Promise/thenable）：需要 await 的逻辑请放到事务外');
  }
  return out;
}

/**
 * 事务包装（better-sqlite3 同风格）。
 * 允许嵌套：内层复用外层事务而不是再发一次 BEGIN（SQLite 的 BEGIN 在已有事务里会直接报错）。
 * 积分的"预扣 + 写流水"会被建号、聊天、后台调账等多条路径调用， nesting 早晚要发生。
 * 用 BEGIN IMMEDIATE 而不是 deferred BEGIN：写事务一开始就拿到写锁，跨进程（web + retention/备份脚本）
 * 争用时由 busy_timeout 排队，不会出现"先读后写升级锁时 SQLITE_BUSY 直接失败"。
 */
let txDepth = 0;
export function tx<T>(fn: () => T): T {
  if (txDepth > 0) return assertSyncResult(fn());
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  txDepth += 1;
  try {
    const out = assertSyncResult(fn());
    d.exec('COMMIT');
    return out;
  } catch (e) {
    try {
      d.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    txDepth -= 1;
  }
}

/** 当前库已登记的迁移版本（后台/健康检查用，不含任何数据） */
export function appliedMigrations(): string[] {
  return (all(`SELECT id FROM schema_migration ORDER BY id`).map((r) => String(r.id)) as string[]) ?? [];
}
```

##### B9-3 call_session DDL（summary_status / summary_attempts / purge_status 均无 CHECK） ｜ lib/db.ts · L358-L402（45 行，逐字复制）

> 起行 358 锚点：`CREATE TABLE IF NOT EXISTS call_session (`
> 末行 402 锚点：`CREATE INDEX IF NOT EXISTS ix_call_user_status ON call_session(user_id, status);`

```ts
CREATE TABLE IF NOT EXISTS call_session (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  -- 不挂外键到数字人/会话：通话记录是计费与审计依据，不随会话/数字人清理被级联删掉；
  -- 账号注销时由 lib/account.ts 显式硬删除
  avatar_id         TEXT NOT NULL,
  conversation_id   TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','failed')),
  end_reason        TEXT,
  started_at        TEXT NOT NULL,
  ended_at          TEXT,
  turns             INTEGER NOT NULL DEFAULT 0,
  asr_sec           REAL NOT NULL DEFAULT 0,
  tts_chars         INTEGER NOT NULL DEFAULT 0,
  points_charged    INTEGER NOT NULL DEFAULT 0,
  points_refunded   INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  -- m2-08 V1.0：创建幂等、心跳租约、按秒最低 60 秒结算、摘要状态
  idempotency_key    TEXT,
  active_started_at  TEXT,
  last_heartbeat_at  TEXT,
  reserved_points    INTEGER NOT NULL DEFAULT 0,
  final_points       INTEGER NOT NULL DEFAULT 0,
  refunded_points    INTEGER NOT NULL DEFAULT 0,
  settled_at         TEXT,
  summary_status     TEXT NOT NULL DEFAULT 'none',
  summary_text       TEXT,
  summary_attempts   INTEGER NOT NULL DEFAULT 0,
  covered_sec        INTEGER NOT NULL DEFAULT 0,
  window_seq         INTEGER NOT NULL DEFAULT 1,
  silence_warned_at  TEXT,
  last_user_voice_at TEXT,
  ai_busy            INTEGER NOT NULL DEFAULT 0,
  user_speech_seq    INTEGER NOT NULL DEFAULT 0,
  -- m2-10 V1.0 收口：无首帧兜底 + ai_busy 暂停时长封顶的判定依据
  first_audio_at     TEXT,
  ai_busy_since      TEXT,
  -- m2-09 V1.0 P0：摘要与原文清理解耦。none=尚未进入清理队列（历史行/未结算），
  -- pending=结算完成待清理，deferred=摘要未成功且在宽限期内保留原文等补偿，
  -- done=已清理，abandoned=宽限期或重试上限用尽后放弃摘要并清理（隐私优先）
  purge_status       TEXT NOT NULL DEFAULT 'none',
  purged_at          TEXT
);
CREATE INDEX IF NOT EXISTS ix_call_user_started ON call_session(user_id, started_at);
CREATE INDEX IF NOT EXISTS ix_call_user_status ON call_session(user_id, status);
```

## C. lib/account.ts —— 注销事务边界与跨表残留

C 段重点问题结论：

**C-Q1 注销后是否还可能存在可执行的提取任务？——不可能留下"可执行的任务行"。** `memory_extract_task` 在注销事务里按 `user_id` 显式删除（L259），且 `user_id NOT NULL REFERENCES user(id) ON DELETE CASCADE`（lib/db.ts L952）在删 `user` 行时兜底。

**C-Q2 已被 Worker 认领的任务是否可能在注销后继续写入？——不会写入，且是被数据库守卫挡住的。** 认领只是把 `status='leased'` 记在数据库行上；Worker 内存里持有一个 task 快照。注销事务提交后该行消失，晚到的 `commitExtractTask` 的守卫 UPDATE 命中 0 行 → 抛 `LeaseLostError` → `tx()` 整笔回滚（extract-tasks.ts L212，db.ts L1205-1211），`insertMemory` 写入一并撤销。通话那条同理：`UPDATE call_session ... WHERE id=? AND summary_status IN ('pending','failed')` 的 `call_session` 行也已被删（L249），且外层守卫先失败。
  但要注意口径差别：**这是"提交被拒"，不是"任务被取消"**。若 Worker 在注销事务之前已提交成功（时间上更早），记忆是先写后删（L260 `DELETE FROM memory_item WHERE user_id=?`）——同一次注销内不会出现"删完又长出新行"，因为新行写入必须经过已删除的任务行守卫。

**C-Q3 是否存在跨表残留数据？——有三处刻意保留 + 一处未处理，都在代码里可见。**
  ①`cleanup_task`：完成态删除（L274），未完成态改成 `user_id=NULL` 继续跑（L275），目的是回收云端音色/文件，注释 L8 已声明。
  ②`admin_audit`：只做去标识化 `target_user_id=NULL, target_username=NULL`（L277），不删行。
  ③**他人**提交的 `report` / `feedback` 仍指向已删对象（L264、L266 的注释明确"只清本人提交的"），这是设计选择，不是遗漏。
  ④未处理但影响很小的：`memory_extract_task.conversation_id`、`call_id` 无外键，靠整行删除覆盖；`message` 靠 `conversation` 级联（L251 + db.ts L113）。`user` 行最后删（L279）以触发其余表的 FK 级联兜底。

**C-Q4 事务边界与失败回滚（重要）**：数据库硬删除是一个 `tx()` 块（L247-280），内部任一条 `run()` 抛错 → 整笔 `ROLLBACK`，业务数据不会"删一半"。
  但事务**之外**已经发生的两类副作用不会回滚：
  - 云端音色回收 `dropAvatarVoice`（L219-227，`await` 在 tx 之前），已删掉的远端音色不可恢复；
  - 素材文件删除 `fs.unlinkSync`（L229-242，失败被 catch 进 `errors[]`）。`errors` 的补登记 `INSERT INTO cleanup_task` 在 `tx()` **之后**（L283-286）——若 `tx()` 抛错，函数根本走不到 L285，那些"没删掉的文件"既没有库行也没有清理任务，需要人工兜住。需要进一步核查：调用方（`app/api/v1/me/route.ts`）是否对 `deleteAccount` 抛错有重试或告警。

##### C1 文件头注释（注销口径定稿，含 cleanup_task/admin_audit 处理声明） ｜ lib/account.ts · L1-L9（9 行，逐字复制）

> 起行 1 锚点：`/**`
> 末行 9 锚点：`*/`

```ts
/**
 * 账号自身的两件事：数据导出（可携带权）与注销（删除权）。契约 §3.24 / §4.10，隐私政策 §7、§8。
 *
 * 注销口径（2026-12-14 定稿）：账号内积分清零；账号相关数据与回忆内容立刻从数据库删除。
 * 因此在同一事务里硬删除该用户的全部业务数据（会话/消息、数字人、素材、档案、设备、举报、
 * 积分与流水、登记记录、同意留痕及 user 行本身）。历史备份文件将在后续备份轮换周期内被覆盖或失效；
 * admin_audit 属于安全审计记录，只做去标识化（不再关联账号标识），不保留可识别到个人的字段。
 * cleanup_task 中尚未完成的云端音色/文件清理任务解除 user_id 关联后继续执行，避免遗留外部资源。
 */
```

##### C2 deleteAccount 完整实现（口令确认 → 音色回收 → 文件删除 → 单事务硬删除 → 返回口径） ｜ lib/account.ts · L200-L300（101 行，逐字复制）

> 起行 200 锚点：`/**`
> 末行 300 锚点：`}`

```ts
/**
 * 注销账号。口令确认 + 打字确认后执行：
 * 云端音色回收 → 素材文件删除 → 数据库内全部账号相关数据与积分硬删除 → 审计去标识化。
 * 云端回收/文件删除失败不阻塞注销：库内数据已经删了，遗留清理动作进 cleanup_task 由后台清扫重试（§3.10）。
 */
export async function deleteAccount(input: { userId: string; password: string; reason: string | null; req: Request }): Promise<{
  username: string;
  files: number;
  messages: number;
  voices_dropped: number;
  voices_queued: number;
  retained: string[];
}> {
  const u = get(`SELECT id, username, password_hash, status FROM user WHERE id=?`, input.userId) as { id: string; username: string; password_hash: string; status: number } | undefined;
  if (!u) throw new AppError('UNAUTHORIZED', '登录态已失效');
  const { verifyPassword } = await import('./crypto');
  const okPw = await verifyPassword(input.password ?? '', u.password_hash);
  if (!okPw) throw new AppError('VALIDATION_FAILED', '口令不正确，注销需要本人确认', { details: [{ field: 'password', issue: 'invalid' }] });

  const avatars = all(`SELECT id, voice_status FROM avatar_profile WHERE user_id=?`, u.id) as { id: string; voice_status: string }[];
  let voicesDropped = 0;
  let voicesQueued = 0;
  for (const a of avatars) {
    if (a.voice_status !== 'ready' && a.voice_status !== 'pending') continue;
    const r = await dropAvatarVoice(u.id, a.id, { clearLocal: true });
    if (r.dropped) voicesDropped += 1;
    else if (r.queued) voicesQueued += 1;
  }

  const assets = all(`SELECT id, file_path FROM asset WHERE user_id=?`, u.id) as { id: string; file_path: string }[];
  let files = 0;
  const errors: string[] = [];
  for (const a of assets) {
    const rel = String(a.file_path ?? '');
    if (!rel) continue;
    const abs = path.isAbsolute(rel) ? rel : path.join(/* turbopackIgnore: true */ config.data.dir, rel);
    try {
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
      files += 1;
    } catch (e) {
      errors.push(`${a.id}: ${(e as Error).message.slice(0, 120)}`);
    }
  }

  const msgCount = Number((get(`SELECT COUNT(*) AS n FROM message m JOIN conversation c ON c.id=m.conversation_id WHERE c.user_id=?`, u.id) as { n: number }).n);
  const anon = `deleted-${u.id.slice(0, 8)}`;

  tx(() => {
    // 会话外键级联消息，数字人/素材/档案/设备/举报一起清空；通话与用量计量同样硬删除
    run(`DELETE FROM call_session WHERE user_id=?`, u.id);
    run(`DELETE FROM usage_record WHERE user_id=?`, u.id);
    run(`DELETE FROM conversation WHERE user_id=?`, u.id);
    run(`DELETE FROM avatar_profile WHERE user_id=?`, u.id);
    run(`DELETE FROM asset WHERE user_id=?`, u.id);
    run(`DELETE FROM customer_profile WHERE user_id=?`, u.id);
    run(`DELETE FROM device WHERE user_id=?`, u.id);
    // 我的回忆与安全审计事件随账号硬删除（审计本就不保存对话原文）
    // m2-16：归属映射与提取任务显式清零（FK 也会级联，这里显式写保证计数与审计口径一致）
    run(`DELETE FROM memory_mapping WHERE user_id=?`, u.id);
    run(`DELETE FROM memory_extract_task WHERE user_id=?`, u.id);
    run(`DELETE FROM memory_item WHERE user_id=?`, u.id);
    run(`DELETE FROM safety_event WHERE user_id=?`, u.id);
    // 举报正文是客户自己写的说明，指向的内容也已经删了：一并删除，不然它会变成"指向不存在对象"的悬挂记录。
    // 只清本人提交的（user_id=本人）；别人的举报挂在别人名下，不受牵连。
    run(`DELETE FROM report WHERE user_id=?`, u.id);
    // 反馈卡同理：类型与说明是客户自己填的，随账号一并删除，不留悬挂记录
    run(`DELETE FROM feedback WHERE user_id=?`, u.id);
    // 积分清零：余额、流水、线下登记记录随账号一并删除（不保留可关联到个人的记录）
    run(`DELETE FROM points_ledger WHERE user_id=?`, u.id);
    run(`DELETE FROM points WHERE user_id=?`, u.id);
    run(`DELETE FROM order_record WHERE user_id=?`, u.id);
    // 同意留痕随账号删除，不再保留可识别信息
    run(`DELETE FROM consent_log WHERE user_id=?`, u.id);
    // 清理任务里尚未执行完的云端音色/文件回收解除账号关联后继续跑；已完成的直接清掉
    run(`DELETE FROM cleanup_task WHERE user_id=? AND state='done'`, u.id);
    run(`UPDATE cleanup_task SET user_id=NULL WHERE user_id=?`, u.id);
    // 后台安全审计只做去标识化：动作与时间保留，不再关联账号标识
    run(`UPDATE admin_audit SET target_user_id=NULL, target_username=NULL WHERE target_user_id=? OR target_username=?`, u.id, u.username);
    // 最后删除 user 行本身（外键级联兜底残留）
    run(`DELETE FROM user WHERE id=?`, u.id);
  });

  if (errors.length) console.warn('[micro-chat] 注销时有素材文件没删掉，已记入 cleanup_task', errors.slice(0, 3));
  for (const e of errors) {
    const id = e.split(':')[0];
    run(`INSERT INTO cleanup_task (id, user_id, target_type, target_id, file_path, state, created_at) VALUES (?, NULL, 'asset', ?, NULL, 'pending', ?)`, randomUUID(), id, nowIso());
  }

  return {
    username: anon,
    files,
    messages: msgCount,
    voices_dropped: voicesDropped,
    voices_queued: voicesQueued,
    retained: [
      '账号相关数据、我的回忆、安全审计事件与积分已从数据库删除；历史备份文件将在后续备份轮换周期内被覆盖或失效',
      '后台安全审计记录已去标识化处理，不再关联账号标识',
      '仍在队列中的云端音色与文件清理任务已解除账号关联，仅用于完成资源回收',
    ],
  };
}
```

## D. lib/models.ts —— 记忆写入唯一入口、归属校验与检索

D 段核对结论：

**D-Q1 不同记忆来源是否走统一写入入口？——不完全。** `insertMemory`（L1084-1158）是设计上的唯一入库路径，注释 L1215-1216 写明"全仓库只允许这一处回忆入库写入（qa:safety 按关键字计数断言）"。聊天提取链路遵守（lib/extract-tasks.ts L322）。**通话摘要链路违反**：`lib/call-summary.ts L177-189` 直接 `INSERT OR IGNORE INTO memory_item`，随后在 L191-203 自行调 `insertMemoryMapping`。
  这条差异还有第二层影响：`scripts/qa-yiban.mjs:253` 的"源码钉"只对 `chat.ts` 与 `extract-tasks.ts` 两个文件断言 `!/INSERT INTO memory_item/`，**没有覆盖 `call-summary.ts`**，所以这条绕过路径不会被自检抓到。（注意该正则只匹配 `INSERT INTO`，`INSERT OR IGNORE INTO` 即便扫到也不匹配。）
  绕过路径的影响逐项看：它自己做了 avatar 归属校验（`lib/call-summary.ts L165`）、条数上限（L170-171 用裸 `COUNT(*)`，但不在写事务的额度判定里与 `insertMemory` 同口径 —— 实际它在 commitExtractTask 的 tx 内，所以仍是同一写锁下）、来源标记（写死 `'ai_extract'` + `'call_summary'`）、dedup_key（`call:<callId>:m:<i>`）；**缺的是** `conversation_id`（该 INSERT 列表里没有这一列 → 恒为 NULL，L179-180）和 `memorySourceFor` 的统一推导（改成写死字面量）。

**D-Q2 是否校验 userId / avatarId / conversationId？——`insertMemory` 三条都校验**：`user_id` 参与 `getAvatar` 归属查询（L1107 → `getAvatar(userId, id)` L168-173 越权与不存在统一 NOT_FOUND）；有 `conversationId` 时要求"会话属于本人"且"会话绑定的 avatar_id 与传入 avatarId 完全一致，任一侧为空都不放行"（L1108-1115）。`getMemory/countMemories/deleteMemory/updateMemory` 的语句都带 `user_id=?`。

**D-Q3 是否校验记忆数量限制？——有，且按档计**：L1117 `countMemories(userId, av?.id ?? null) >= config.limits.memoryItems`（代码默认 100，`MEMORY_ITEMS_LIMIT` 可配 1..500）→ 抛 `VALIDATION_FAILED` 带 `details:[{issue:'memory_limit'}]`，`extract-tasks.ts L66` 把这一类识别为 `business_limit` 计为业务跳过而非重试。**注意是"每档"而非"账号总量"**：`countMemoriesAll`（L1080-1082）注释明确"不参与上限判定"。

**D-Q4 是否校验记忆来源有效性？——不校验**。insertMemory 不知道也不查"这条记忆是从哪条消息/哪次通话来的"，`origin` 只是字符串标记；`conversation_id` 无外键。来源有效性检查只存在于**通话**那条链路的提交函数体内（call-summary.ts L157-166），聊天那条没有（见 A-Q3/A-Q5）。

**D-Q5 是否存在绕过统一入口直接写 memory_item 的路径？——有，除上面通话摘要一处外，还有两处非 insertMemory 的写：**
- `lib/db.ts L890`（m2-15 迁移内 `INSERT INTO memory_src_rebuild ... SELECT`，重建用途，不产生新回忆）；
- `lib/retention.ts L284` 是删除；`lib/account.ts L260` 是删除。
- 结论：业务侧唯一的旁路就是 `lib/call-summary.ts L177`。需要进一步核查：该旁路是否被本轮维修有意保留（注释 L174-176 只解释了来源标记，未解释为何不走 `insertMemory`）。

### D1. 归属校验与读取入口（getMemory / getMemoryView / listMemories / memoryWhere）

##### D1-1 getMemory（归属校验）+ getMemoryView（虚拟映射态） ｜ lib/models.ts · L1041-L1064（24 行，逐字复制）

> 起行 1041 锚点：`export function getMemory(userId: string, id: string): MemoryRow {`
> 末行 1064 锚点：`}`

```ts
export function getMemory(userId: string, id: string): MemoryRow {
  const row = get(`SELECT * FROM memory_item WHERE id=? AND user_id=?`, id, userId) as unknown as MemoryRow | undefined;
  require(row, 'NOT_FOUND');
  return row!;
}

export function getMemoryView(userId: string, id: string) {
  const row = get(
    `SELECT m.*, a.name AS avatar_name,
       CASE WHEN (SELECT COUNT(*) FROM memory_mapping c WHERE c.target_memory_id=m.id) > 1 THEN 'quarantined'
         ELSE (SELECT x.status FROM memory_mapping x WHERE x.target_memory_id=m.id
           ORDER BY CASE x.status WHEN 'quarantined' THEN 0 WHEN 'rejected' THEN 1 WHEN 'unresolved' THEN 2 WHEN 'auto_confirmed' THEN 3 ELSE 4 END, x.created_at, x.id LIMIT 1) END AS mapping_status,
       CASE WHEN (SELECT COUNT(*) FROM memory_mapping c WHERE c.target_memory_id=m.id) > 1 THEN '存在多条归属映射（冲突），已隔离'
         ELSE (SELECT x.reason FROM memory_mapping x WHERE x.target_memory_id=m.id
           ORDER BY CASE x.status WHEN 'quarantined' THEN 0 WHEN 'rejected' THEN 1 WHEN 'unresolved' THEN 2 WHEN 'auto_confirmed' THEN 3 ELSE 4 END, x.created_at, x.id LIMIT 1) END AS mapping_reason
     FROM memory_item m
     LEFT JOIN avatar_profile a ON a.id = m.avatar_id
     WHERE m.id=? AND m.user_id=?`,
    id,
    userId,
  ) as unknown as (MemoryRow & { avatar_name: string | null }) | undefined;
  require(row, 'NOT_FOUND');
  return shapeMemory(row!, row!.avatar_name);
}
```

##### D1-2 memoryWhere + listMemories（映射冲突/隔离的读取侧口径） ｜ lib/models.ts · L961-L1028（68 行，逐字复制）

> 起行 961 锚点：`function memoryWhere(userId: string, f: MemoryFilter) {`
> 末行 1028 锚点：`/** 按时间/标签/关键词/状态检索（与列表共用同一套 WHERE，不维护第二份查询） */`

```ts
function memoryWhere(userId: string, f: MemoryFilter) {
  const where = ['m.user_id=?'];
  const args: unknown[] = [userId];
  if (f.avatarId) {
    where.push('m.avatar_id=?');
    args.push(f.avatarId);
  }
  if (f.conversationId) {
    // 会话层过滤同样落在 user_id 之上（memoryWhere 的第一条永远是 m.user_id=?），不会凭一个 id 放行
    where.push('m.conversation_id=?');
    args.push(f.conversationId);
  }
  const kw = String(f.q ?? '').trim();
  if (kw) {
    where.push(`(m.content LIKE ? ESCAPE '\\' OR COALESCE(m.category,'') LIKE ? ESCAPE '\\' OR COALESCE(m.tags,'') LIKE ? ESCAPE '\\')`);
    const a = likeArg(kw);
    args.push(a, a, a);
  }
  const category = String(f.category ?? '').trim();
  if (category) {
    where.push('m.category=?');
    args.push(category);
  }
  const tag = String(f.tag ?? '').trim();
  if (tag) {
    // tags 存成 "咖啡,杂志" 这种逗号串，前后补逗号后按 ",标签," 整词匹配：
    // 只写半个词（"杂"）不该命中"杂志"，否则分类检索会变成随机模糊。
    where.push(`(',' || COALESCE(m.tags,'') || ',') LIKE ? ESCAPE '\\'`);
    args.push('%,' + tag.replace(/[\\%_]/g, (c) => '\\' + c) + ',%');
  }
  if (f.status && f.status !== 'any' && MEMORY_FOLLOW_STATUS.includes(f.status)) {
    where.push('m.follow_status=?');
    args.push(f.status);
  }
  const from = String(f.from ?? '').trim();
  if (from) {
    where.push('COALESCE(m.occurred_at, m.created_at) >= ?');
    args.push(from);
  }
  const to = String(f.to ?? '').trim();
  if (to) {
    where.push('COALESCE(m.occurred_at, m.created_at) <= ?');
    args.push(to + '~');
  }
  return { sql: where.join(' AND '), args };
}

export function listMemories(userId: string, limit: number, avatarId: string | null = null, filter: MemoryFilter = {}) {
  const { sql, args } = memoryWhere(userId, { ...filter, avatarId: filter.avatarId ?? avatarId });
  const rows = all(
    `SELECT m.*, a.name AS avatar_name,
       CASE WHEN (SELECT COUNT(*) FROM memory_mapping c WHERE c.target_memory_id=m.id) > 1 THEN 'quarantined'
         ELSE (SELECT x.status FROM memory_mapping x WHERE x.target_memory_id=m.id
           ORDER BY CASE x.status WHEN 'quarantined' THEN 0 WHEN 'rejected' THEN 1 WHEN 'unresolved' THEN 2 WHEN 'auto_confirmed' THEN 3 ELSE 4 END, x.created_at, x.id LIMIT 1) END AS mapping_status,
       CASE WHEN (SELECT COUNT(*) FROM memory_mapping c WHERE c.target_memory_id=m.id) > 1 THEN '存在多条归属映射（冲突），已隔离'
         ELSE (SELECT x.reason FROM memory_mapping x WHERE x.target_memory_id=m.id
           ORDER BY CASE x.status WHEN 'quarantined' THEN 0 WHEN 'rejected' THEN 1 WHEN 'unresolved' THEN 2 WHEN 'auto_confirmed' THEN 3 ELSE 4 END, x.created_at, x.id LIMIT 1) END AS mapping_reason
     FROM memory_item m
     LEFT JOIN avatar_profile a ON a.id = m.avatar_id
     WHERE ${sql}
     ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
    ...args,
    Math.max(1, Math.trunc(limit)),
  ) as unknown as (MemoryRow & { avatar_name: string | null })[];
  return rows.map((r) => shapeMemory(r, r.avatar_name));
}

/** 按时间/标签/关键词/状态检索（与列表共用同一套 WHERE，不维护第二份查询） */
```

### D2. countMemories / countMemoriesAll

##### D2 计数口径（按档独立） ｜ lib/models.ts · L1066-L1082（17 行，逐字复制）

> 起行 1066 锚点：`/**`
> 末行 1082 锚点：`}`

```ts
/**
 * 某一档已用的回忆条数。上限口径（产品拍板 2026-12-15）：`MEMORY_ITEMS_LIMIT` 按 `(user_id, avatar_id)` 独立计，
 * 同一用户的每个数字人各有一档额度、互不占用；不关联数字人的回忆单独算一档（`avatar_id IS NULL`）。
 * 计数语句永远带 `user_id=?`，归属隔离不因换了计数口径而放松。
 */
export function countMemories(userId: string, avatarId?: string | null): number {
  const scope = avatarId ?? null;
  const row = scope
    ? get(`SELECT COUNT(*) AS n FROM memory_item WHERE user_id=? AND avatar_id=?`, userId, scope)
    : get(`SELECT COUNT(*) AS n FROM memory_item WHERE user_id=? AND avatar_id IS NULL`, userId);
  return Number(row?.n ?? 0);
}

/** 账号跨数字人的总条数：只用于展示与导出核对，不参与上限判定 */
export function countMemoriesAll(userId: string): number {
  return Number(get(`SELECT COUNT(*) AS n FROM memory_item WHERE user_id=?`, userId)?.n ?? 0);
}
```

### D3. insertMemory（统一写入入口，含事务边界与映射写入）

##### D3 insertMemory 完整实现 ｜ lib/models.ts · L1084-L1158（75 行，逐字复制）

> 起行 1084 锚点：`export function insertMemory(input: {`
> 末行 1158 锚点：`}`

```ts
export function insertMemory(input: {
  userId: string;
  avatarId?: string | null;
  content: string;
  occurredAt?: string | null;
  category?: string | null;
  tags?: string | null;
  followStatus?: MemoryFollowStatus;
  /** m2-13 会话层归属：传了就必须是本人名下的会话，否则按"不在了"处理（P0-01 同口径） */
  conversationId?: string | null;
  /** 这条回忆是怎么来的：手工/manual、通话摘要/call_summary、聊天自动整理/chat_extract。自动的那种在提示词里会被明说"不是逐字确认过的" */
  origin?: string | null;
  /** 幂等键：自动整理每轮都跑，靠它挡住同一句话反复入库 */
  dedupKey?: string | null;
}): MemoryRow {
  const id = newId();
  const ts = nowIso();
  const origin = input.origin ?? 'manual';
  // S-02：归属/额度校验与记忆 + 归属映射写入放进同一个 tx 边界。
  // tx() 根调用 BEGIN IMMEDIATE 先拿写锁，嵌套调用复用外层事务，因此并发写入不会越过额度上限。
  tx(() => {
    // 归属校验：数字人必须是本人的；越权与不存在统一 NOT_FOUND
    const avatarId = input.avatarId ? input.avatarId : null;
    const av = avatarId ? getAvatar(input.userId, avatarId) : null;
    if (input.conversationId) {
      const conv = get(`SELECT id, avatar_id FROM conversation WHERE id=? AND user_id=?`, input.conversationId, input.userId) as
        | { id: string; avatar_id: string | null }
        | undefined;
      // 会话归属本人只是第一层：会话绑定的数字人必须与传入 avatarId 完全一致；
      // 任一侧为空或不一致都按"不在了"拒绝，不自动补齐，也不放宽为悬空归属。
      require(conv && avatarId && conv.avatar_id === avatarId, 'NOT_FOUND');
    }
    // 条数上限按档独立计（产品口径 2026-12-15）：写满一个数字人不会吃掉另一个数字人或未关联档的额度
    if (countMemories(input.userId, av?.id ?? null) >= config.limits.memoryItems) {
      const scopeLabel = av ? `「${av.name}」的回忆` : '未关联数字人的回忆';
      throw new AppError('VALIDATION_FAILED', `${scopeLabel}最多保存 ${config.limits.memoryItems} 条，请先删除不用的`, {
        details: [{ field: 'content', issue: 'memory_limit' }],
      });
    }
    run(
      `INSERT INTO memory_item (id, user_id, avatar_id, content, source, occurred_at, category, tags, follow_status, created_at, updated_at, conversation_id, origin, dedup_key, scope_status, importance)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',0)`,
      id,
      input.userId,
      avatarId,
      input.content,
      // 来源由 origin 服务端推导，客户端传什么都不算：自动提取的行不再是"用户本人提供"
      memorySourceFor(origin),
      input.occurredAt ?? null,
      input.category ?? null,
      input.tags ?? null,
      // 缺省必须是字面量 'pending'：直接把 undefined 交给 node:sqlite 会抛绑定错误（不是 null）
      MEMORY_FOLLOW_STATUS.includes(input.followStatus ?? 'pending') ? (input.followStatus ?? 'pending') : 'pending',
      ts,
      ts,
      input.conversationId ?? null,
      // 来源与幂等键：手工添加走 DEFAULT 之外的显式 'manual'，自动整理才带 dedup_key（同 user+key 唯一索引挡重复）
      origin,
      input.dedupKey ?? null,
    );
    // m2-16 归属映射：归属来自服务端已验证的参数（avatarId 已校验属于本人；为空=用户明确选择的全局档）
    insertMemoryMapping({
      userId: input.userId,
      targetMemoryId: id,
      scopeKind: avatarId ? 'avatar' : 'global',
      avatarId,
      status: 'auto_confirmed',
      evidenceType: avatarId ? 'explicit_avatar' : 'explicit_user_global',
      evidenceRef: avatarId ?? `user:${input.userId}`,
      confidence: 1,
      reason: avatarId ? '写入时显式绑定该用户名下的数字人（服务端已校验归属）' : '写入时未关联数字人，用户级全局档（服务端已校验）',
    });
  });
  return getMemory(input.userId, id);
}
```

### D4. updateMemory / deleteMemory（记忆删除与状态更新）

##### D4 updateMemory + deleteMemory ｜ lib/models.ts · L1160-L1211（52 行，逐字复制）

> 起行 1160 锚点：`export function updateMemory(`
> 末行 1211 锚点：`}`

```ts
export function updateMemory(
  userId: string,
  id: string,
  patch: {
    content?: string;
    occurredAt?: string | null;
    category?: string | null;
    tags?: string | null;
    followStatus?: MemoryFollowStatus;
  },
): MemoryRow {
  const cur = getMemory(userId, id);
  const nextContent = patch.content !== undefined ? patch.content : cur.content;
  const nextOccurred = patch.occurredAt !== undefined ? patch.occurredAt : cur.occurred_at;
  const nextCategory = patch.category !== undefined ? patch.category : cur.category;
  const nextTags = patch.tags !== undefined ? patch.tags : cur.tags;
  const nextStatus = (MEMORY_FOLLOW_STATUS.includes(patch.followStatus ?? (cur.follow_status as MemoryFollowStatus))
    ? patch.followStatus ?? cur.follow_status
    : cur.follow_status) as MemoryFollowStatus;
  const ts = nowIso();
  // 状态列单独记一次"什么时候关掉的"：正文改动不刷新它，只有跟进状态真的变了才刷新
  const statusChanged = nextStatus !== cur.follow_status;
  if (
    nextContent === cur.content &&
    nextOccurred === cur.occurred_at &&
    nextCategory === cur.category &&
    nextTags === cur.tags &&
    !statusChanged
  ) {
    return cur;
  }
  run(
    `UPDATE memory_item
        SET content=?, occurred_at=?, category=?, tags=?, follow_status=?, follow_updated_at=?, updated_at=?
      WHERE id=? AND user_id=?`,
    nextContent,
    nextOccurred,
    nextCategory,
    nextTags,
    nextStatus,
    statusChanged ? ts : (cur.follow_updated_at ?? null),
    ts,
    id,
    userId,
  );
  return getMemory(userId, id);
}

export function deleteMemory(userId: string, id: string): void {
  getMemory(userId, id); // 归属校验：不存在/越权统一 NOT_FOUND
  run(`DELETE FROM memory_item WHERE id=? AND user_id=?`, id, userId);
}
```

### D5. syncCompanionMemories / setCompanionPrefs（第二条走统一入口的写入方与自动整理开关偏好）

##### D5 syncCompanionMemories + setCompanionPrefs ｜ lib/models.ts · L1213-L1253（41 行，逐字复制）

> 起行 1213 锚点：`/**`
> 末行 1253 锚点：`}`

```ts
/**
 * 向导第 9 步那段"还想留下的话"落成回忆条目。
 * 只补没记过的（同一数字人档内正文精确去重），并刻意走 insertMemory 这一条唯一的入库路径——
 * 全仓库只允许这一处回忆入库写入（qa:safety 按关键字计数断言），多开一条就等于多开一个没人校验归属的入口。
 * 写满 MEMORY_ITEMS_LIMIT 时不报错打断建人：那条限制属于"我的回忆"，档案本身已经存住了。
 */
export function syncCompanionMemories(
  userId: string,
  avatarId: string,
  lines: string[],
  category = '生前回忆',
): { added: number; skipped: number; limited: boolean } {
  const have = new Set(
    (all(`SELECT content FROM memory_item WHERE user_id=? AND avatar_id=?`, userId, avatarId) as { content: string }[]).map((r) => String(r.content)),
  );
  let added = 0;
  let skipped = 0;
  let limited = false;
  for (const raw of lines) {
    const content = String(raw ?? '').replace(/\r/g, '').trim().slice(0, 500); // 与 lib/validation.ts limits.memoryContent 同口径
    if (!content) continue;
    if (have.has(content)) {
      skipped += 1;
      continue;
    }
    try {
      insertMemory({ userId, avatarId, content, category, tags: '忆伴,挂念' });
      have.add(content);
      added += 1;
    } catch {
      limited = true;
      break;
    }
  }
  return { added, skipped, limited };
}

/** 忆伴：写用户自己那份陪伴偏好（customer_profile.companion_prefs）。传 null 表示清空回到未填。 */
export function setCompanionPrefs(userId: string, json: string | null): void {
  run(`UPDATE customer_profile SET companion_prefs=?, updated_at=? WHERE user_id=?`, json, nowIso(), userId);
}
```

### D6. 来源归类与映射标签（memorySourceFor / MEMORY_MAPPING_LABEL / MemoryRow.importance 字段位置）

##### D6-1 memorySourceFor ｜ lib/models.ts · L862-L870（9 行，逐字复制）

> 起行 862 锚点：`/**`
> 末行 870 锚点：`}`

```ts
/**
 * 回忆来源归类的唯一口径（2026-12-24 整改，只读审核 A4）。
 * AI 从通话摘要/聊天里自动提取的行，文本是模型归纳出来的，用户没有逐字确认过，
 * 因此不再记成 user，也不在任何对外文案里写成"用户本人提供"。
 * 手工新增与忆伴向导（用户在表单里自己写的那句）保持 user —— 那确实是用户本人提供的。
 */
export function memorySourceFor(origin?: string | null): 'user' | 'ai_extract' {
  return origin === 'call_summary' || origin === 'chat_extract' ? 'ai_extract' : 'user';
}
```

##### D6-2 MEMORY_MAPPING_LABEL ｜ lib/models.ts · L896-L902（7 行，逐字复制）

> 起行 896 锚点：`export const MEMORY_MAPPING_LABEL: Record<string, string> = {`
> 末行 902 锚点：`};`

```ts
export const MEMORY_MAPPING_LABEL: Record<string, string> = {
  auto_confirmed: '归属已确认',
  confirmed: '已人工确认',
  unresolved: '归属待确认',
  quarantined: '归属存疑（已隔离）',
  rejected: '归属已驳回',
};
```

**关于"记忆映射的删除函数 / 状态更新函数"——生产代码（lib/、app/）里不存在这类函数**，这是事实而非遗漏（已用 `grep -rn 'UPDATE memory_mapping' -e 'DELETE FROM memory_mapping' lib/ app/` 全量确认；唯一命中是 lib/account.ts L258 注销时按 user_id 的整表删除，属账号清理，不是映射管理入口。另 scripts/qa-golden.mjs L287/L303/L324 会直接改/删映射行，但那是测试脚本，不在线上调用链里）：
唯一写入函数是 `insertMemoryMapping`（lib/db.ts L1104-1136），唯一的删除是 `lib/account.ts L258` 的按用户整表删除，其余靠 `target_memory_id ON DELETE CASCADE`（lib/db.ts L923）随 `memory_item` 删除级联。
映射状态（confirmed/rejected/quarantined）**没有任何服务端更新入口**：`status` 只在插入时给定（`backfillMemoryMappings` 三种初始态 + `insertMemoryMapping` 默认 auto_confirmed），`resolved_by/resolved_at` 两列建表了（L934-935）但全仓库无写入。
→ 后果：人工复核只能靠读取侧的虚拟态显示（L1012-1016、L1313-1330），无法把 unresolved 转成 confirmed；需要进一步核查这是否属于后续阶段（人工确认 UI/API）的范围。

### D7. 检索安全顺序全套（normalizeMemoryText / memoryRelevance / memoryScore / allowedMemorySql / queryAllowedMemories / memoriesForPrompt）——同时是"问题 4"的原始证据

##### D7 检索段落原文（L1255-1390 连续） ｜ lib/models.ts · L1255-L1390（136 行，逐字复制）

> 起行 1255 锚点：`/**`
> 末行 1390 锚点：`}`

```ts
/**
 * m2-16 检索安全顺序（对应前置报告 D 节）：
 *   1) SQL 硬过滤先行：user_id → 范围（本数字人专属 / 用户级全局）→ 归属映射（缺失/冲突/存疑/隔离一律 fail-closed）
 *      → scope_status='active' → follow_status='pending'；过滤全部写在 WHERE，先于任何排序、LIMIT 与字符预算。
 *   2) 只对通过硬过滤的允许集做评分排序：importance（0-100）+ relevance（与当前用户输入的词面相关度）− 时间衰减。
 *   3) 最后按字符预算截断；omitted/closed 只统计允许集，不泄露被排除的存疑/越界条目。
 * 不变量：任何未证明归属（缺映射、unresolved、quarantined、冲突、跨 user、scope_status 非 active）的行
 * 都不可能出现在返回集合里；不存在"先评分取 Top-K 再过滤"的分支。
 */
export function normalizeMemoryText(s: string | null | undefined): string {
  return String(s ?? '').toLowerCase().replace(/[^\p{Script=Han}a-z0-9]/gu, '');
}

/** 词面相关度 0..1：查询的字符二元组（英文按词）在正文中出现的比例；只供已过滤允许集内排序用 */
export function memoryRelevance(content: string | null | undefined, query: string | null | undefined): number {
  const q = normalizeMemoryText(query);
  if (!q) return 0;
  const c = normalizeMemoryText(content);
  if (!c) return 0;
  const tokens = new Set<string>();
  for (let i = 0; i < q.length - 1; i += 1) tokens.add(q.slice(i, i + 2));
  if (q.length === 1) tokens.add(q);
  if (!tokens.size) return 0;
  let hit = 0;
  for (const t of tokens) if (c.includes(t)) hit += 1;
  return hit / tokens.size;
}

/** 允许集评分：importance 主导；relevance 只在有 query 时加权；越老衰减越多（封顶 20） */
export function memoryScore(row: Pick<MemoryRow, 'content' | 'importance' | 'occurred_at' | 'created_at'>, query?: string | null, nowMs = Date.now()): number {
  const imp = Math.max(0, Math.min(100, Number(row.importance ?? 0) || 0));
  const rel = query ? memoryRelevance(row.content, query) : 0;
  const ts = Date.parse(String(row.occurred_at ?? row.created_at ?? ''));
  const ageDays = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 86_400_000) : 0;
  const decay = Math.min(20, ageDays * 0.1);
  return imp + rel * 3 - decay;
}

function allowedMemorySql(userId: string, avatarId: string | null, opts: { closed?: boolean } = {}): { sql: string; args: unknown[] } {
  const avatar = avatarId ? String(avatarId) : '';
  const args: unknown[] = [userId];
  let scope: string;
  if (avatar) {
    scope = `((m.avatar_id=? AND mp.scope_kind='avatar' AND mp.avatar_id=?) OR (m.avatar_id IS NULL AND mp.scope_kind='global'))`;
    args.push(avatar, avatar);
  } else {
    scope = `(m.avatar_id IS NULL AND mp.scope_kind='global')`;
  }
  const follow = opts.closed
    ? `COALESCE(m.follow_status,'pending') <> 'pending'`
    : `COALESCE(m.follow_status,'pending')='pending'`;
  const sql = `
    m.user_id=?
    AND ${scope}
    AND COALESCE(m.scope_status,'active')='active'
    AND ${follow}
    AND mp.user_id=m.user_id
    AND mp.status IN ('auto_confirmed','confirmed')
    AND NOT EXISTS (
      SELECT 1 FROM memory_mapping x
       WHERE x.target_memory_id=m.id
         AND (
           x.status IN ('unresolved','quarantined','rejected')
           OR x.user_id <> m.user_id
           OR x.scope_kind <> mp.scope_kind
           OR IFNULL(x.avatar_id,'') <> IFNULL(mp.avatar_id,'')
         )
    )
    AND (
      SELECT COUNT(*) FROM memory_mapping y
       WHERE y.target_memory_id=m.id
         AND y.status IN ('auto_confirmed','confirmed')
         AND y.user_id=m.user_id
         AND y.scope_kind=mp.scope_kind
         AND IFNULL(y.avatar_id,'')=IFNULL(mp.avatar_id,'')
    ) = 1`;
  return { sql, args };
}

/** 单一允许集查询入口：返回已通过全部硬过滤的候选行（尚未做字符预算） */
export function queryAllowedMemories(
  userId: string,
  avatarId: string | null,
  opts: { limit?: number; query?: string | null } = {},
): MemoryRow[] {
  const cap = Math.max(1, Math.trunc(opts.limit ?? config.limits.memoryItems * 2));
  const { sql, args } = allowedMemorySql(userId, avatarId);
  const rows = all(
    `SELECT m.* FROM memory_item m
     JOIN memory_mapping mp ON mp.target_memory_id=m.id
     WHERE ${sql}
     ORDER BY COALESCE(m.importance,0) DESC, COALESCE(m.occurred_at,m.created_at) DESC, m.created_at DESC, m.id DESC
     LIMIT ?`,
    ...args,
    cap,
  ) as unknown as MemoryRow[];
  const q = String(opts.query ?? '').trim();
  if (!q) return rows;
  // 只在允许集内部重排；排序稳定兜底 created_at DESC, id DESC
  return rows
    .map((r, idx) => ({ r, idx, score: memoryScore(r, q) }))
    .sort((a, b) => b.score - a.score || String(b.r.created_at).localeCompare(String(a.r.created_at)) || String(b.r.id).localeCompare(String(a.r.id)) || a.idx - b.idx)
    .map((x) => x.r);
}

/**
 * 拼装对话前取回该用户对该数字人（或全局）提供的回忆；只读，不会在这里产生新回忆。
 * 先做归属/映射/scope/跟进状态硬过滤，再对允许集按 importance/relevance/时间衰减排序，最后字符预算截断；
 * 返回时按评分从高到低（预算被压得极小时仍至少保留允许集里评分最高的一条）。
 */
export function memoriesForPrompt(
  userId: string,
  avatarId: string | null,
  opts: { query?: string | null } = {},
): { items: MemoryRow[]; omitted: number; closed: number } {
  const rows = queryAllowedMemories(userId, avatarId, { query: opts.query });
  const closedSql = allowedMemorySql(userId, avatarId, { closed: true });
  const closed = Number(
    get(
      `SELECT COUNT(*) AS n FROM memory_item m JOIN memory_mapping mp ON mp.target_memory_id=m.id WHERE ${closedSql.sql}`,
      ...closedSql.args,
    )?.n ?? 0,
  );
  const budget = Math.max(200, Math.trunc(config.limits.memoryPromptChars));
  const picked: MemoryRow[] = [];
  let used = 0;
  for (const r of rows) {
    const len = String(r.content ?? '').length;
    if (used + len > budget) break;
    used += len;
    picked.push(r);
  }
  // 预算被压得极小（如 200 字）而单条回忆就有 500 字时，至少保留允许集里评分最高的一条
  if (picked.length === 0 && rows.length > 0) picked.push(rows[0]);
  return { items: picked, omitted: rows.length - picked.length, closed };
}
```

## E. lib/call-summary.ts —— 通话摘要任务状态机与清理

E 段核对结论：

**E-Q1 通话摘要与普通聊天提取是否使用统一任务状态机？——是同一张表、同一套原语，但外面又套了一层私有状态。** 两者都用 `memory_extract_task` 的 pending/leased/done/dead + `lease_token` + `failExtractTask` 退避（`ensureCallSummaryTask L112-138` 用 `enqueueExtractTask`，`processCallSummaryTask L144-224` 用 `claimExtractTask/commitExtractTask/failExtractTask`）。同时 `call_session` 表仍保留自己的 `summary_status`（none/pending/done/failed）与 `summary_attempts`，即"一台机器两个状态字段"。

**E-Q2 两套状态记录是否可能不一致？——可能，且代码里已有一处显式承认并修补。** `ensureCallSummaryTask L129-136` 的注释就是为不一致打的补丁："任务已因重试耗尽进入 dead，但旧字段还停在 pending：同步成 failed"，修补条件是 `task.status==='dead' && row.summary_status==='pending'`。仍然可能残留的不一致：
  ①`commitExtractTask` 的 fn 里 `UPDATE call_session ... WHERE summary_status IN ('pending','failed')` 命中 0 行时直接 `return`（L163），任务仍被置 **done**、而 `summary_status` 不变（例如上一轮已写 done 或该行状态已是 none）；
  ②`avatar` 归属查不到时同样 `return`（L166）→ 任务 done、零记忆、`summary_status='done'` 但 `memory_item` 一条没写，且 `memories.length` 信息丢失（无计数、无日志）；
  ③`failExtractTask` 返回 `'lost'` 时刻意不改 `call_session`（L211 注释"旧代际不得污染新租约持有者的计数"），此时任务表在跑、`summary_status` 停在上一轮值——设计如此，但意味着 `summary_status` 单独看不能推断任务真实态。
  需要进一步核查：生产库里 `summary_status='pending'` 而对应 `memory_extract_task` 行为 done/dead 的通话条数（本次未做数据库读取统计）。

**E-Q3 是否绕过 models.insertMemory？——是（见 D-Q1/D-Q5），写入本体在 L177-189，映射写入在 L191-203。**

**E-Q4 commitExtractTask 成功后后续写入失败是否可能留下不一致状态？——"成功后失败"这个形态不存在（提交与写入在同一事务里，fn 抛错则 done 标记一起回滚）；真正的风险在"事务之后的非事务写入"。** `purgeCallConversation` 把 `clearExtractTaskPayloadForConversation + DELETE message + DELETE conversation` 放在 `tx()` 里（L321-326），但 `removeAssetFile` 循环（L327）与 `setCallPurge`（L328）在事务外：素材文件删除失败会走 `pending_delete + queueCleanup` 重试（L238-241），而 `setCallPurge` 若抛错，消息已删、`purge_status` 仍是 pending/deferred → 下轮重跑 `purgeCallConversation(force=true)` 时 `alreadyDone` 为假、再删一次（幂等），属可自愈的不一致。需要进一步核查：`setCallPurge` 之前没有任何 try/catch，L327 的 `removeAssetFile` 内部已自带 catch。
  另有一条同型问题：`processCallSummaryTask` 的 `return 'done'`（L206）与 `fn` 内 `return`（L163/L166）不可区分——调用方（`afterCallSettled` L266）只看返回字符串，会把"零记忆"当"摘要成功"，随后 `decideCallPurge` 判 `summary_done` 立即清理原文（call-purge.ts L94）→ 转写被删，摘要却什么都没留下。

**E-Q5 通话清理与 Worker 并发执行时是否可能产生失效记忆？——可能，且这是本文件最需要盯的窗口。** 时序：`claimExtractTask` 成功（L147）→ `transcriptOf(row.conversation_id)` 读转写（L153，事务外）→ `await callSummaryLlm(...)`（L155，最长 min(totalMs, 30s) 超时，L67）→ `commitExtractTask`（L156）。若在"读转写"与"提交"之间另一条路把原文删了（`purgeCallConversation` 的 abandoned/grace_expired 强制清理 L272/L379，或保留期 `retention` 删消息），提交守卫只看租约不看来源，于是：**由已删除转写生成的记忆仍会落库**，且 `call_session` 行若仍在且 `summary_status` 仍是 pending/failed，L158 的 UPDATE 会命中 → 摘要文本也写进 `summary_text`。唯一能挡住的是 `summary_status` 已被并发写过（L163 `changed.changes !== 1 → return`）。
  注：`afterCallSettled` 用进程内 `inflight Set`（L35、L258、L278）避免同一 callId 并发收尾，但它只在**单进程内**有效，跨进程（web + `scripts/call-purge-sweep.mjs` crontab）不共享；跨进程的互斥只能靠 `memory_extract_task` 的租约，而清理动作本身（`purgeCallConversation`）**不参与该租约**。

### E1. lib/call-summary.ts 全文（E1 ensureCallSummaryTask / E2 processCallSummaryTask / E3 afterCallSettled / E4 purgeCallConversation / E5-E6 summary_status 与 summary_attempts 更新点 / E7 写 memory_item / E8 写 memory_mapping / E9 重试与死信与清理 / E10 辅助函数均在本段内）

##### E1 lib/call-summary.ts 全文 ｜ lib/call-summary.ts · L1-L416（416 行，逐字复制）

> 起行 1 锚点：`/**`
> 末行 416 锚点：`}`

```ts
/**
 * 通话结束后的收尾（V1.0 任务书·长期记忆和数据隐私）：
 *   1) 从本次通话的临时转写生成「通话摘要」（幂等：summary_status pending → done/failed）；
 *   2) 只从摘要提取允许保存的长期记忆（关联 user_id + avatar_id，带 dedup_key 幂等，过滤推测性表述）；
 *   3) 清理临时对话（message / conversation / 录音与合成素材文件），不保存完整对话与原始录音到长期数据库或普通日志。
 * 摘要与记忆失败只记录不含正文的错误摘要，绝不影响已经完成的积分结算。
 *
 * V1.0 P0 修复（摘要与清理解耦，防丢记忆）：第 3 步不再无条件跟着第 1 步跑。
 *   · 摘要已终态（done）或不需要摘要（none）→ 立即清理原文；
 *   · 摘要在途/失败 → 在 CALL_PURGE_GRACE_MIN 内保留原文、记 purge_status='deferred'，由补偿入口重试；
 *   · 宽限期到点或摘要重试耗尽 → 放弃摘要并清理，记 purge_status='abandoned'（隐私承诺优先于摘要补偿）。
 * 判定表在 lib/call-purge.ts（纯函数，qa 直接断言那份实现）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { newId } from './crypto';
import { all, get, insertMemoryMapping, nowIso, queueCleanup, run, tx } from './db';
import {
  claimExtractTask,
  clearExtractTaskPayloadForConversation,
  commitExtractTask,
  enqueueExtractTask,
  failExtractTask,
  getExtractTaskBySource,
  LeaseLostError,
  sweepExtractTasks,
  type ExtractTaskRow,
} from './extract-tasks';
import { getLlm } from './providers';
import type { CallRowFull } from './call-billing';
import { extractMock as extractMockPure, parseSummaryOutput as parseSummaryOutputPure, type ParsedSummary } from './call-summary-parse';
import { decideCallPurge, PURGE_QUEUED, PURGE_TERMINAL, type CallPurgeStatus, type PurgeDecisionOpts } from './call-purge';

const inflight = new Set<string>();
let lastQueueSweep = 0;

/** 清理判定用的运行时参数（宽限期/重试上限都来自 config，测试可通过环境变量压缩） */
export function callPurgeOpts(nowMs = Date.now()): PurgeDecisionOpts {
  return {
    nowMs,
    graceMs: Math.max(0, config.call.purgeGraceMin) * 60_000,
    maxAttempts: Math.max(1, config.call.summaryMaxAttempts),
  };
}

export function extractMock(transcript: string, turns: number, durationSec: number): ParsedSummary {
  return extractMockPure(transcript, turns, durationSec, config.call.memoryExtractMax, config.call.summaryMaxChars);
}

async function callSummaryLlm(transcript: string, row: CallRowFull): Promise<ParsedSummary> {
  const llm = getLlm();
  if (llm.name === 'mock') {
    const start = Date.parse(row.active_started_at ?? row.started_at);
    const dur = Math.max(0, (Date.parse(row.ended_at ?? nowIso()) - start) / 1000);
    return extractMock(transcript, Number(row.turns), dur);
  }
  const maxM = Math.max(0, config.call.memoryExtractMax);
  const system = [
    '你是通话记录整理助手。根据下面这段语音通话的临时转写，输出严格 JSON：',
    `{"summary":"不超过${config.call.summaryMaxChars}字的中文通话摘要","memories":["..."]}`,
    `memories 最多 ${maxM} 条，只允许记录用户在通话中明确说出的、长期稳定的事实或偏好（例如称呼、喜好、明确约定）；`,
    '禁止写入任何推测、安慰、AI 自己的发挥或没有明确说出的内容；没有可保存的内容就给空数组 []。',
    '只输出 JSON，不要输出代码块或解释。',
  ].join('\n');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('summary-timeout')), Math.min(config.call.totalMs, 30_000));
  try {
    let text = '';
    for await (const d of llm.stream({
      system,
      history: [],
      user: `通话轮数：${row.turns}\n转写：\n${transcript}`,
      signal: ctl.signal,
    })) {
      if (typeof d.delta === 'string') text += d.delta;
      if (text.length > 8000) break;
    }
    return parseSummaryOutput(text);
  } finally {
    clearTimeout(timer);
  }
}

export function parseSummaryOutput(raw: string): ParsedSummary {
  return parseSummaryOutputPure(raw, config.call.memoryExtractMax, config.call.summaryMaxChars);
}

function transcriptOf(conversationId: string): { text: string; turns: number } {
  const rows = all(
    `SELECT role, content FROM message WHERE conversation_id=? AND content IS NOT NULL ORDER BY created_at, id LIMIT 200`,
    conversationId,
  ) as { role: string; content: string }[];
  const parts: string[] = [];
  let len = 0;
  let turns = 0;
  for (const r of rows) {
    const line = `${r.role === 'user' ? '用户' : 'AI'}：${String(r.content ?? '').replace(/\s+/g, ' ').trim()}`;
    if (!line.trim()) continue;
    if (r.role === 'user') turns += 1;
    if (len + line.length > 8000) break;
    parts.push(line);
    len += line.length;
  }
  return { text: parts.join('\n'), turns };
}

/**
 * 为已结束通话幂等入队 call_summary 任务（唯一键 call_summary + call_session.id）。
 * 摘要已经终态（done/none）或通话仍在进行时不建任务。
 */
function ensureCallSummaryTask(callId: string): ExtractTaskRow | null {
  const row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
  if (!row || row.status === 'active') return null;
  if (row.summary_status === 'done' || row.summary_status === 'none') return null;
  enqueueExtractTask({
    id: `task_call_${callId}`,
    userId: row.user_id,
    avatarId: row.avatar_id,
    conversationId: row.conversation_id,
    callId,
    taskType: 'call_summary',
    sourceRef: callId,
    origin: 'call_summary',
    maxAttempts: Math.max(1, Math.trunc(config.call.summaryMaxAttempts)),
    attempts: Math.max(0, Math.trunc(Number(row.summary_attempts ?? 0))),
  });
  const task = getExtractTaskBySource('call_summary', callId);
  // 任务已因重试耗尽进入 dead，但旧字段还停在 pending：同步成 failed，清理判定才能按次数耗尽收尾
  if (task && task.status === 'dead' && row.summary_status === 'pending') {
    run(
      `UPDATE call_session SET summary_status='failed', summary_attempts=MAX(summary_attempts, ?) WHERE id=? AND summary_status IN ('pending','failed')`,
      Math.max(1, Math.trunc(Number(task.max_attempts))),
      callId,
    );
  }
  return task ?? null;
}

/**
 * 执行一次通话摘要任务：认领（租约+代际号）→ 模型调用（事务外）→ 校验 token + 写记忆 + call_session/任务标记 done（同一事务）。
 * 失败按 lease_token 守卫回写 pending/dead；旧代际迟到提交会被守卫拒绝（整笔回滚、零记忆写入）。
 */
async function processCallSummaryTask(callId: string): Promise<'done' | 'pending' | 'dead' | 'skipped'> {
  const task = ensureCallSummaryTask(callId);
  if (!task) return 'skipped';
  const claimed = claimExtractTask(task.id);
  if (!claimed) return 'skipped';
  const { token } = claimed;
  const row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
  try {
    if (!row || row.status === 'active') throw new Error('call not settled');
    const { text: transcript } = transcriptOf(row.conversation_id);
    if (!transcript.trim()) throw new Error('empty transcript');
    const parsed = await callSummaryLlm(transcript, row);
    commitExtractTask(task.id, token, () => {
      const changed = run(
        `UPDATE call_session SET summary_text=?, summary_status='done', summary_attempts=summary_attempts+1
          WHERE id=? AND summary_status IN ('pending','failed')`,
        parsed.summary || null,
        row.id,
      );
      if (changed.changes !== 1) return;
      // 记忆必须关联本人与本人的数字人；条数上限沿用现有回忆额度
      const av = get(`SELECT id FROM avatar_profile WHERE id=? AND user_id=?`, row.avatar_id, row.user_id) as { id: string } | undefined;
      if (!av) return;
      for (let i = 0; i < parsed.memories.length; i++) {
        const content = String(parsed.memories[i] ?? '').slice(0, 150);
        if (!content) continue;
        const cnt = get(`SELECT COUNT(*) AS n FROM memory_item WHERE user_id=? AND avatar_id=?`, row.user_id, av.id) as { n: number } | undefined;
        if (Number(cnt?.n ?? 0) >= config.limits.memoryItems) break;
        const dedup = `call:${row.id}:m:${i}`;
        const ts = nowIso();
        const mid = newId();
        // 摘要是模型从录音里归纳出来的，用户没逐字确认过：source 记 ai_extract、origin 记 call_summary，
        // 「我的回忆」列表与提示词都会照这个来源如实标注（2026-12-24 整改，只读审核 A4）。
        const ins = run(
          `INSERT OR IGNORE INTO memory_item
             (id, user_id, avatar_id, content, source, occurred_at, category, tags, follow_status, origin, dedup_key, created_at, updated_at)
           VALUES (?,?,?,?,'ai_extract',NULL,NULL,?,'pending','call_summary',?,?,?)`,
          mid,
          row.user_id,
          av.id,
          content,
          '通话摘要',
          dedup,
          ts,
          ts,
        );
        // m2-16：只有真正落库的新行才写归属映射（任务作用域已绑定该用户名下数字人）
        if (Number(ins.changes) === 1) {
          insertMemoryMapping({
            userId: row.user_id,
            targetMemoryId: mid,
            scopeKind: 'avatar',
            avatarId: av.id,
            status: 'auto_confirmed',
            evidenceType: 'call_summary_avatar_scope',
            evidenceRef: row.id,
            confidence: 1,
            reason: '通话摘要任务作用域绑定该用户名下的数字人',
          });
        }
      }
    });
    return 'done';
  } catch (e) {
    if (e instanceof LeaseLostError) return 'skipped';
    const st = failExtractTask(task.id, token, e);
    // 旧代际（lost）不得再改 call_session，避免迟到失败污染新租约持有者的计数
    if (st !== 'lost') {
      try {
        run(
          `UPDATE call_session SET summary_status='failed', summary_attempts=summary_attempts+1 WHERE id=? AND summary_status IN ('pending','failed')`,
          callId,
        );
      } catch {
        /* ignore */
      }
    }
    console.warn(`[micro-chat] 通话摘要生成失败 call=${callId}：${(e as Error).message.slice(0, 120)}`);
    return st === 'dead' ? 'dead' : st === 'lost' ? 'skipped' : 'pending';
  }
}

/** 删除一条素材文件（失败进 cleanup_task 重试）并标记 asset=deleted */
function removeAssetFile(userId: string, assetId: string): void {
  const row = get(`SELECT id, file_path FROM asset WHERE id=? AND user_id=? AND status <> 'deleted'`, assetId, userId) as
    | { id: string; file_path: string }
    | undefined;
  if (!row) return;
  const rel = String(row.file_path ?? '');
  const abs = rel && !path.isAbsolute(rel) ? path.join(config.data.dir, rel) : rel;
  try {
    if (abs && fs.existsSync(abs)) fs.unlinkSync(abs);
    run(`UPDATE asset SET status='deleted', updated_at=? WHERE id=?`, nowIso(), assetId);
  } catch {
    try {
      run(`UPDATE asset SET status='pending_delete', updated_at=? WHERE id=?`, nowIso(), assetId);
      if (abs) queueCleanup(userId, 'asset', assetId, abs);
    } catch {
      /* ignore */
    }
  }
}

/** 写入清理状态；purgedAt 传 null 表示只改状态、不动"已清理时间" */
function setCallPurge(callId: string, status: CallPurgeStatus, purgedAt: string | null): void {
  run(`UPDATE call_session SET purge_status=?, purged_at=COALESCE(?, purged_at) WHERE id=?`, status, purgedAt, callId);
}

/**
 * 结算提交后的异步收尾入口：幂等、可重入。
 * 摘要工作由 memory_extract_task 驱动（认领/租约/lease_token/有限重试）；
 * 只有摘要走到终态（成功，或本来就不需要，或重试耗尽/超宽限）才清理临时原文，否则标 deferred 留给补偿队列。
 */
export async function afterCallSettled(callId: string): Promise<void> {
  if (inflight.has(callId)) return;
  inflight.add(callId);
  try {
    let row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
    if (!row || row.status === 'active') return;
    let decision = decideCallPurge(row, callPurgeOpts());
    if (decision.action === 'retry') {
      // 任务表里的原子认领保证同一时刻只有一个有效租约持有者；没抢到/还没到退避时间时本轮不动原文
      await processCallSummaryTask(callId);
      row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
      if (!row) return;
      decision = decideCallPurge(row, callPurgeOpts());
    }
    if (decision.action === 'purge') {
      purgeCallConversation(callId, { force: true, purgeStatus: decision.purgeStatus });
      return;
    }
    // 仍然 pending/failed（本轮重跑又失败或退避中）：留在队列里，绝不在摘要没落地时删原文
    if (decision.action === 'retry' && String(row.purge_status ?? '') !== 'deferred') setCallPurge(callId, 'deferred', null);
  } finally {
    inflight.delete(callId);
  }
}

/** 清理通话临时对话与录音/合成素材：幂等，可被结算后、状态查询或补偿任务重复调用 */
export function purgeCallConversation(callId: string, opts: { force?: boolean; purgeStatus?: CallPurgeStatus } = {}): boolean {
  const row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
  if (!row) return false;
  const decision = decideCallPurge(row, callPurgeOpts());
  const alreadyDone = PURGE_TERMINAL.includes(String(row.purge_status ?? '') as CallPurgeStatus);
  if (!opts.force) {
    // skip：活跃通话（还没结算）或已经清完；retry：摘要还值得再试一次，本轮只留标记不动原文
    if (decision.action === 'skip') return false;
    if (decision.action === 'retry') {
      if (String(row.purge_status ?? '') !== 'deferred') setCallPurge(callId, 'deferred', null);
      return false;
    }
  }
  // 已经清完的行被强制再叫一次（注销/到期硬删）：仍然跑一遍删除兜住残留，但不覆盖首次清理时间与 abandoned 标记
  const nextStatus: CallPurgeStatus = opts.purgeStatus ?? (decision.action === 'purge' ? decision.purgeStatus : 'done');
  const convId = row.conversation_id;
  const msgs = all(`SELECT asr_asset_id, audio_asset_id FROM message WHERE conversation_id=?`, convId) as {
    asr_asset_id: string | null;
    audio_asset_id: string | null;
  }[];
  const assetIds = new Set<string>();
  for (const m of msgs) {
    if (m.asr_asset_id) assetIds.add(m.asr_asset_id);
    if (m.audio_asset_id) assetIds.add(m.audio_asset_id);
  }
  // 同一次通话的 request_id 关联的素材（防止消息已被删但素材残留）
  const rids = all(`SELECT DISTINCT request_id FROM usage_record WHERE call_id=? AND request_id IS NOT NULL`, callId) as { request_id: string }[];
  for (const { request_id: rid } of rids) {
    const extra = all(
      `SELECT m.asr_asset_id, m.audio_asset_id FROM message m WHERE m.request_id=? OR m.request_id=?`,
      rid,
      `${rid}#u`,
    ) as { asr_asset_id: string | null; audio_asset_id: string | null }[];
    for (const m of extra) {
      if (m.asr_asset_id) assetIds.add(m.asr_asset_id);
      if (m.audio_asset_id) assetIds.add(m.audio_asset_id);
    }
  }
  tx(() => {
    // S-05：通话临时对话被清理/用户删除时，同步清掉关联提取任务里保存的原话
    clearExtractTaskPayloadForConversation(convId);
    run(`DELETE FROM message WHERE conversation_id=?`, convId);
    run(`DELETE FROM conversation WHERE id=? AND user_id=?`, convId, row.user_id);
  });
  for (const id of assetIds) removeAssetFile(String(row.user_id), id);
  setCallPurge(callId, alreadyDone && opts.force ? (String(row.purge_status) as CallPurgeStatus) : nextStatus, alreadyDone && row.purged_at ? null : nowIso());
  return true;
}

/** 状态查询/心跳时顺手触发未完成的收尾（服务重启后摘要 pending 或原文未清理的恢复） */
export function resumeCallPostProcess(callId: string): void {
  const row = get(`SELECT * FROM call_session WHERE id=?`, callId) as unknown as CallRowFull | undefined;
  if (!row || row.status === 'active') return;
  const conv = get(`SELECT id FROM conversation WHERE id=?`, row.conversation_id);
  const queued = PURGE_QUEUED.includes(String(row.purge_status ?? '') as CallPurgeStatus);
  if (row.summary_status === 'pending' || row.summary_status === 'failed' || conv || queued) {
    void afterCallSettled(callId).catch(() => undefined);
  }
}

/**
 * 摘要补偿 / 超期原文强制清理的队列扫描。
 * 挂断后用户不再打开页面时，这里是唯一的推进入口，所以三处都要接上：
 *   · 请求路径上的惰性小批（points.sweepExpiredHolds，节流 30s）；
 *   · 到期清理 retentionTick / scripts/retention.mjs；
 *   · 独立的 scripts/call-purge-sweep.mjs（crontab 每 10 分钟，保证宽限期是真的有上限）。
 */
export function sweepCallPurgeQueue(
  opts: { limit?: number; throttleMs?: number; awaitRetry?: boolean } = {},
): { scanned: number; purged: number; deferred: number; retried: number; skipped: number } {
  const out = { scanned: 0, purged: 0, deferred: 0, retried: 0, skipped: 0 };
  const nowMs = Date.now();
  const throttle = Math.max(0, Math.trunc(opts.throttleMs ?? 0));
  if (throttle > 0 && nowMs - lastQueueSweep < throttle) return out;
  lastQueueSweep = nowMs;
  // 顺带恢复聊天提取任务（租约过期的重领/耗尽置 dead）；与通话队列共用同一节流窗口
  try {
    sweepExtractTasks({ limit: 5 });
  } catch (e) {
    console.warn('[micro-chat] chat extract sweep failed', (e as Error).message.slice(0, 120));
  }
  const limit = Math.min(200, Math.max(1, Math.trunc(opts.limit ?? 20)));
  const rows = all(
    `SELECT * FROM call_session
      WHERE status <> 'active' AND purge_status IN ('pending','deferred')
      ORDER BY COALESCE(settled_at, ended_at, started_at) LIMIT ?`,
    limit,
  ) as unknown as CallRowFull[];
  for (const row of rows) {
    out.scanned += 1;
    if (inflight.has(String(row.id))) {
      out.skipped += 1;
      continue;
    }
    const decision = decideCallPurge(row, callPurgeOpts(nowMs));
    if (decision.action === 'purge') {
      purgeCallConversation(String(row.id), { force: true, purgeStatus: decision.purgeStatus });
      out.purged += 1;
      continue;
    }
    if (decision.action === 'skip') {
      out.skipped += 1;
      continue;
    }
    out.deferred += 1;
    out.retried += 1;
    const p = afterCallSettled(String(row.id)).catch((e) => console.warn('[micro-chat] 通话摘要补偿失败', (e as Error).message.slice(0, 120)));
    if (opts.awaitRetry) awaitRetryGuard(p);
  }
  return out;
}

/** 补偿重跑是异步的（真实上游可能要几秒）；CLI 脚本用微任务队列等它，不阻塞扫描计数 */
const pendingRetries = new Set<Promise<void>>();
function awaitRetryGuard(p: Promise<void>): void {
  const w = p.catch(() => undefined).then(() => undefined) as Promise<void>;
  pendingRetries.add(w);
  void w.then(() => pendingRetries.delete(w));
}

/** 等本轮派发的摘要补偿跑完（只给脚本/自检用，线上是 fire-and-forget） */
export async function drainCallPurgeRetries(): Promise<void> {
  while (pendingRetries.size) {
    const list = [...pendingRetries];
    await Promise.allSettled(list);
    for (const x of list) pendingRetries.delete(x);
  }
}

/** 队列现状（脚本输出与排障用；只数行，不碰正文） */
export function callPurgeQueueStats(): { pending: number; deferred: number; done: number; abandoned: number } {
  const c = (s: string) => Number(get(`SELECT COUNT(*) AS n FROM call_session WHERE purge_status=?`, s)?.n ?? 0);
  return { pending: c('pending'), deferred: c('deferred'), done: c('done'), abandoned: c('abandoned') };
}
```

E5/E6 更新点索引（便于快速定位，行号在上一段代码内）：
- `summary_status` 写入点：L132（pending→failed，任务 dead 时的同步）、L158-159（pending/failed→done）、L214（pending/failed→failed）；另有链路入口 `lib/call-billing.ts L263`（结算时按 `summaryEnabled/turns` 写 `pending` 或 `none` 并把 `purge_status` 置 `pending`）。
- `summary_attempts` 写入点：L132（`MAX(summary_attempts, max_attempts)`）、L158（+1，仅在 summary 写成功那条 UPDATE 里）、L214（+1，失败路径）；读取点：L126（入队时把 attempts 带进任务表，但 `INSERT OR IGNORE` 对已存在行不生效）。
- `purge_status` 写入点：L249（`setCallPurge` 唯一封装）、L328（清理完成/强制重跑）、L276（deferred）、L292（deferred）；`call-billing.ts L263` 直接写 `pending`。
- 全仓库 `summary_status` 只有上述四处赋值（`grep -rn "summary_status=" lib/ app/` 命中：call-billing.ts:263、call-summary.ts:132/158/214，其余为读取或 DDL 默认值）。

##### E2 被依赖：结算时 summary_status/purge_status 的初始写入 ｜ lib/call-billing.ts · L248-L278（31 行，逐字复制）

> 起行 248 锚点：`// activeSec 记的是"通话真实多长"；计费口径可以更低（无首帧兜底只收最低计费）`
> 末行 278 锚点：（空行）

```ts
    // activeSec 记的是"通话真实多长"；计费口径可以更低（无首帧兜底只收最低计费）
    const charge = callCharge(Math.min(activeSec, capSec));
    const held = (get(`SELECT 1 AS x FROM points_ledger WHERE ref_id=? LIMIT 1`, row.id)
      ? (requireAllHeld(row.id) as HeldRow[])
      : []) as HeldRow[];
    const reserved = held.reduce((s, h) => s + Math.abs(Number(h.delta)), 0);
    const finalPoints = Math.min(reserved, charge.points);
    let refund = reserved - finalPoints;
    const pending = !!config.call.summaryEnabled && Number(row.turns) > 0;
    const summaryStatus = pending ? 'pending' : row.summary_status && row.summary_status !== 'pending' ? row.summary_status : 'none';
    const endedIso = new Date(endMs).toISOString();
    const settledIso = new Date(nowMs).toISOString();
    const changed = run(
      `UPDATE call_session
          SET status=?, end_reason=?, ended_at=?, reserved_points=?, final_points=?, refunded_points=?,
              points_charged=?, points_refunded=?, settled_at=?, summary_status=?, purge_status='pending'
        WHERE id=? AND status='active'`,
      input.status,
      reason,
      endedIso,
      reserved,
      finalPoints,
      refund,
      finalPoints,
      refund,
      settledIso,
      summaryStatus,
      row.id,
    );
    if (changed.changes !== 1) return;

```

##### E3 被依赖：decideCallPurge 纯判定表（能否删原文的唯一口径） ｜ lib/call-purge.ts · L1-L108（108 行，逐字复制）

> 起行 1 锚点：`/**`
> 末行 108 锚点：`export const PURGE_QUEUED: readonly CallPurgeStatus[] = ['pending', 'deferred'];`

```ts
/**
 * V1.0 P0：通话「原文清理」与「摘要生成」解耦的纯判定逻辑。
 *
 * 背景（缺陷）：旧实现里 afterCallSettled 无论摘要成败都会 purgeCallConversation，
 * 摘要失败（上游超时、进程被杀、LLM 返回非 JSON）时临时转写已被删除，
 * summary_status 停在 failed/pending 的通话再也补不出摘要——顺序不可逆，不是重试参数能修的。
 *
 * 本模块只回答一个问题：**现在能不能删原文**。它不读 config、不碰数据库、不做 I/O，
 * 所以能被 scripts/qa-*.mjs 用真实实现逐条断言（抄一份判定进测试等于给测试埋雷）。
 *
 * 口径（与隐私政策一致）：
 *   · 摘要已终态成功（done）或明确不需要摘要（none：功能关闭 / 0 回合）→ 立即清理；
 *   · 摘要还没跑完（pending）或已失败（failed）→ 在 CALL_PURGE_GRACE_MIN 分钟内**保留原文**并允许补偿重试；
 *   · 超过宽限期或重试次数用尽 → 放弃摘要，仍然清理原文并记 abandoned（隐私优先于摘要补偿，
 *     原文不允许无限期驻留）；
 *   · 摘要状态是无法识别的值 → 按"不需要摘要"处理，同样清理（fail-closed 偏向少留数据）。
 */

export type CallPurgeAction = 'purge' | 'retry' | 'skip';
export type CallPurgeStatus = 'none' | 'pending' | 'deferred' | 'done' | 'abandoned';
export type PurgeReason =
  | 'active_call'
  | 'already_purged'
  | 'summary_done'
  | 'summary_not_required'
  | 'summary_unknown'
  | 'retry_summary'
  | 'grace_expired'
  | 'attempts_exhausted';

export type PurgeDecisionRow = {
  /** call_session.status：active / ended / failed */
  status: string;
  /** none / pending / done / failed */
  summary_status?: string | null;
  /** none / pending / deferred / done / abandoned */
  purge_status?: string | null;
  summary_attempts?: number | null;
  settled_at?: string | null;
  ended_at?: string | null;
  started_at?: string | null;
};

export type PurgeDecisionOpts = {
  /** 当前时间（毫秒） */
  nowMs: number;
  /** 暂缓清理的最长毫秒数（<=0 视为不留，立即清理） */
  graceMs: number;
  /** 摘要尝试次数上限（含首次） */
  maxAttempts: number;
};

export type PurgeDecision = {
  action: CallPurgeAction;
  /** action='purge' 时要落库的终态：done（摘要链路正常收尾）或 abandoned（放弃摘要保隐私） */
  purgeStatus: CallPurgeStatus;
  reason: PurgeReason;
  /** 从结算/结束时刻算起已经过了多久（毫秒）；无可用时间戳时为 -1 */
  ageMs: number;
  /** 宽限期到点的绝对毫秒；无法计时时为 null */
  dueMs: number | null;
};

/** 清理已完成、不可逆的终态（重复调用只跳过，不再删第二次） */
export const PURGE_TERMINAL: readonly CallPurgeStatus[] = ['done', 'abandoned'];

function parseMs(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

/** 计时起点：优先结算时间，退回结束/开始时间 */
export function purgeBaseMs(row: PurgeDecisionRow): number | null {
  return parseMs(row.settled_at) ?? parseMs(row.ended_at) ?? parseMs(row.started_at);
}

/**
 * 判定能否清理。纯函数，同一行同一时间输入必须得到同一结果（测试直接查表断言）。
 */
export function decideCallPurge(row: PurgeDecisionRow, opts: PurgeDecisionOpts): PurgeDecision {
  const baseMs = purgeBaseMs(row);
  const ageMs = baseMs === null ? -1 : Math.max(0, opts.nowMs - baseMs);
  const dueMs = baseMs === null ? null : baseMs + Math.max(0, opts.graceMs);
  const graceExpired = baseMs !== null && ageMs >= Math.max(0, opts.graceMs);
  const attempts = Math.max(0, Math.trunc(Number(row.summary_attempts ?? 0)));
  const maxAttempts = Math.max(1, Math.trunc(Number(opts.maxAttempts ?? 1)));
  const summary = String(row.summary_status ?? '').trim().toLowerCase();

  if (row.status === 'active') return { action: 'skip', purgeStatus: 'none', reason: 'active_call', ageMs, dueMs };
  if (PURGE_TERMINAL.includes(String(row.purge_status ?? '') as CallPurgeStatus)) {
    return { action: 'skip', purgeStatus: row.purge_status as CallPurgeStatus, reason: 'already_purged', ageMs, dueMs };
  }
  if (summary === 'done') return { action: 'purge', purgeStatus: 'done', reason: 'summary_done', ageMs, dueMs };
  if (summary === 'none') return { action: 'purge', purgeStatus: 'done', reason: 'summary_not_required', ageMs, dueMs };
  if (summary !== 'pending' && summary !== 'failed') {
    return { action: 'purge', purgeStatus: 'done', reason: 'summary_unknown', ageMs, dueMs };
  }
  // 到这里摘要还是 pending（在途或进程被杀留下的孤儿）或 failed（上游异常/超时/解析失败）
  if (summary === 'failed' && attempts >= maxAttempts) {
    return { action: 'purge', purgeStatus: 'abandoned', reason: 'attempts_exhausted', ageMs, dueMs };
  }
  if (graceExpired) return { action: 'purge', purgeStatus: 'abandoned', reason: 'grace_expired', ageMs, dueMs };
  return { action: 'retry', purgeStatus: 'deferred', reason: 'retry_summary', ageMs, dueMs };
}

/** 待补偿队列要捞的行（供 SQL 条件与测试共用同一份口径，别在两边各写一遍） */
export const PURGE_QUEUED: readonly CallPurgeStatus[] = ['pending', 'deferred'];
```

##### E4 被依赖：到期清理里推进通话清理队列 ｜ lib/retention.ts · L340-L350（11 行，逐字复制）

> 起行 340 锚点：`// 4) 顺带把断流留下的挂账退还（放在最后：它自己也是一次小额写）`
> 末行 350 锚点：`console.warn('[micro-chat] 通话清理队列推进失败', (e as Error).message.slice(0, 120));`

```ts
  // 4) 顺带把断流留下的挂账退还（放在最后：它自己也是一次小额写）
  r.holds_swept = sweepExpiredHolds(batch);

  // 4b) 摘要补偿队列：到点仍没摘要的通话原文在这里被强制清理，没到点的重跑一次摘要。
  //     afterCallSettled 是异步的（要等上游 LLM），这里不阻塞清理主流程；跑不完下一轮接着跑。
  try {
    const q = sweepCallPurgeQueue({ limit: Math.min(50, Math.max(5, Math.trunc(batch / 4))), throttleMs: 0 });
    r.call_purges = q.purged;
    r.call_purge_deferred = q.deferred;
  } catch (e) {
    console.warn('[micro-chat] 通话清理队列推进失败', (e as Error).message.slice(0, 120));
```

## 四、额外交叉核对（每条都附代码位置）

### 问题 1　payload_json 长度限制与截断后果

**代码事实：存在该处理，且只有一处。** `lib/extract-tasks.ts L135`（完整上下文见 A3-1 的 L118-159 段）：

##### 问题1-1 enqueueExtractTask（含 L135 的 slice(0, 16_000)） ｜ lib/extract-tasks.ts · L117-L159（43 行，逐字复制）

> 起行 117 锚点：`/** 幂等入队：UNIQUE(task_type, source_ref) + INSERT OR IGNORE；重复触发不产生第二个任务 */`
> 末行 159 锚点：`}`

```ts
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
```

逐问回答：

1. **截断后是否仍是合法 JSON？——不保证。** `.slice(0, 16_000)` 是字符级切断，切在字符串中间、转义序列中间或对象收尾之前都会得到非法 JSON。截断值原样写入 `payload_json`（L149 参数 `payload`），没有任何长度自校准或"截断后校验可解析"的环节。
2. **JSON.parse 失败后任务如何处理？——按"永久错误"直接死信。** 执行链：`processChatExtractTaskDetailed` L310 `JSON.parse(task.payload_json)` 抛 `SyntaxError` → L354 catch → `classifyExtractError` L72 `error instanceof SyntaxError → 'permanent'` → L359 `permanent = true` → `failExtractTask(..., {permanent: true})` → L231-243 走死信分支：`status='dead'`，`payload_json=NULL`，`last_error=<截断 240 字符的错误文本>`。
3. **是否可能进入 dead？——会，且是第一、二次尝试就进（不消耗重试）。** 这是设计上的"永久错误不重试"，与临时故障（`'transient'`，L75 默认分支）不同。同一条链路里 `payload` 结构非法（非对象/数组）也走 `TypeError` → permanent（L311）。
4. **是否可能丢失原始提取内容？——该任务的提取内容会永久丢失，但用户原文不会因这一步丢失。** 死信时 `payload_json=NULL`（L234）使重试也无法恢复，且系统不会从 `source_ref` 回查 message 重建 payload（无此代码）；原文仍在 `message.content` 里，直到保留期（`config.retention.chatDays`）被 `retention` 删掉。可观测性只有 `extractTaskStats()`（L482-488）的 dead 计数与 `last_error` 一条截断文本，没有分类计数区分"payload 截断导致的 dead"与其他永久错误。

**实际可达性测算（这决定了它是"真实缺陷"还是"防御性隐患"）**：chat_extract 的 payload 由 `{userText, known}` 组成 —— `userText` 上限是 `config.limits.textChars`（`lib/config.ts L390`，默认 200，可配 40..8000）；`known` 取自 `memoriesForPrompt` 的 `picked`，其总字符数受 `config.limits.memoryPromptChars` 预算约束（`lib/config.ts L410`，默认 4000，可配 200..20000），条数另受 `known.slice(0, 200)` 与 `MEMORY_ITEMS_LIMIT`（默认 100/档，L404）约束。
  → 默认配置下 payload 约 4.3K 字符，**远不到 16000，截断路径不可达**；只有把 `MEMORY_PROMPT_MAX_CHARS` 调到约 15000 以上（或 `TEXT_MAX_CHARS` 调满 8000 叠加）才可能触发。
  → 需要进一步核查：生产环境是否调高了 `MEMORY_PROMPT_MAX_CHARS` / `TEXT_MAX_CHARS`。本任务不读取 `.env`，因此不下结论。
  → 另需核查：`call_summary` 类型任务的 payload 恒为 `NULL`（`ensureCallSummaryTask L116-127` 不传 `payload`，`enqueueExtractTask L135` 因此得到 `null`），不受本问题影响。

### 问题 2　任务认领与删除竞态的完整执行链

"入队 → claim → 读 payload → 执行业务 → commitExtractTask" 的逐步位置（聊天与通话并列，行号均为工作区行号）：

| 步骤 | 聊天提取 | 通话摘要 | 该步是否读来源数据 |
| --- | --- | --- | --- |
| 入队 | lib/chat.ts:1429 → extract-tasks.ts:290 → INSERT OR IGNORE :136-155 | call-summary.ts:116-127（id 固定 `task_call_<callId>`） | 否 |
| 唤醒 | chat.ts:1437 → extract-tasks.ts:379-387 setTimeout | call-billing.ts:321 → afterCallSettled；call.ts 多处 resumeCallPostProcess；points.ts:267 惰性；retention.ts:346 | 否 |
| claim | extract-tasks.ts:305 → :162-192（条件 UPDATE，token+1、attempts+1） | call-summary.ts:147 → 同一函数 | 否（只锁任务行） |
| 读 payload | extract-tasks.ts:310-313（payload 来自 claim 时读的**任务行快照**） | 任务行无 payload；改读 call_session L150 + 转写 L153 | 聊天：否；通话：是（读转写） |
| 业务计算 | L314 extractChatNotes（纯规则，事务外） | L155 await callSummaryLlm（事务外，最长 30s） | 通话：是 |
| commit | L315-352 → :198-215 守卫 UPDATE done + insertMemory L322 | L156-205 → 同一守卫 + UPDATE call_session L158 + INSERT memory_item L178 + insertMemoryMapping L192 | 见下 |

**核对结论：任务在 Worker 已读取 payload 之后被删除、清理或注销时能否提交？**
- **任务行被删**（注销 lib/account.ts:259、低余额 lib/retention.ts:286、删数字人 FK 级联 lib/db.ts:953）→ 守卫 UPDATE `WHERE id=? AND status='leased' AND lease_token=? AND lease_expires_at IS NOT NULL AND lease_expires_at > ?`（extract-tasks.ts L204-205 原文）命中 0 行 → `LeaseLostError`（L212）→ `tx()` 整笔 ROLLBACK（db.ts:1205-1211）→ **不提交，一条记忆都不写**。
- **任务行未删、只被清了 payload**（保留期 lib/retention.ts:270、删空会话 lib/models.ts:482、通话清理 lib/call-summary.ts:323）→ 守卫条件里**没有** `payload_json IS NOT NULL` → 已认领的进程继续用它内存里的旧 payload 提交 → **可以提交成功**。未认领的 pending 任务之后执行时解析为 `{}` → notes 空 → 提交为 done（无记忆写入）。
- **来源行被删**（message / conversation 被删，任务行仍在）→ 聊天链路无来源存在性检查 → **可以提交成功**，产生"来源已消失的记忆"。通话链路部分挡住：`call_session` 行不删（清理只删 message/conversation），所以 L158 的 UPDATE 仍命中，同样**可以提交**。
- **注销**（call_session 行也删，L249）→ 通话任务的 commit 守卫先失败（任务行按 user_id 已删）→ 回滚。
  需要进一步核查：`deleteAccount` 与 `retention` 在同库并发时，SQLite 单写锁 + `busy_timeout=4000` 之下若写事务超时会抛 SQLITE_BUSY，此时 `failExtractTask` 的 `'transient'` 分类（extract-tasks.ts:73）会把任务退回 pending 重试——语义安全，但重试次数会消耗。

### 问题 3　记忆来源有效性

1. **聊天提取任务是否验证原始消息仍存在？——否。** 位置：`processChatExtractTaskDetailed` 全函数（extract-tasks.ts L303-371）内没有任何 `FROM message` 查询；`source_ref`（= assistant 消息 id）只在 `getExtractTaskBySource` 里用于查任务表（L113-115），不查消息表。
2. **通话摘要任务是否验证来源会话仍有效？——部分验证，验的是 call_session 而非 message/conversation。** 位置：L152 `if (!row || row.status === 'active') throw new Error('call not settled')`（认领后重读 call_session）、L158-163 `UPDATE call_session ... WHERE id=? AND summary_status IN ('pending','failed')` 命中判定、L165-166 `SELECT id FROM avatar_profile WHERE id=? AND user_id?` 归属校验。**不验**：转写消息是否还在（`transcriptOf` L89-106 读的是当时快照）、conversation 是否还在。
3. **记忆提交时是否再次校验来源数据？——聊天：完全不校验；通话：只校验 call_session/avatar_profile 这两处归属，不校验记忆来源内容是否仍存在。**
4. **是否存在删除原始消息后仍写入记忆的路径？——存在（两条）。**
   - 路径甲（窗口型）：认领 → 读 payload/转写 → 原文被删 → 提交。守卫只看租约，见"问题 2"第二条。聊天窗口 ≈ 纯计算（微秒到毫秒级，除非模型参与），通话窗口 ≈ 模型调用（最长 `Math.min(config.call.totalMs, 30_000)`，L67）——**通话的窗口明显更长，风险更高**。
   - 路径乙（残留型）：`retention` 保留期只清 chat_extract 任务的 payload（按 `source_ref = message.id`，L270），**不清 `call_summary` 任务的 payload**（这类 payload 本来是 NULL），也不取消 `call_summary` 任务；此时通话的 `call_session` 行若因 `purge_status='abandoned'` 之外原因仍在、`summary_status` 仍 pending，后续 claim 会用 `transcriptOf` 读到"消息已被保留期删空"的空转写 → L154 `throw new Error('empty transcript')` → 按 `'transient'` 归类重试（L75）→ 耗尽 → dead。结论：这条路径**不会写错记忆，但会白耗模型与重试额度**，且被归类为"临时故障"而非业务跳过，计数口径会失真。
   需要进一步核查：这条 `empty transcript` 目前用的是裸 `Error`（不带 `AppError.code`），因此 `classifyExtractError` 走默认分支归为 `transient`（lib/extract-tasks.ts L69-75）而非业务跳过，是否应改判为 `business_not_found`。

##### 问题3-1 transcriptOf（读取即快照） ｜ lib/call-summary.ts · L89-L106（18 行，逐字复制）

> 起行 89 锚点：`function transcriptOf(conversationId: string): { text: string; turns: number } {`
> 末行 106 锚点：`}`

```ts
function transcriptOf(conversationId: string): { text: string; turns: number } {
  const rows = all(
    `SELECT role, content FROM message WHERE conversation_id=? AND content IS NOT NULL ORDER BY created_at, id LIMIT 200`,
    conversationId,
  ) as { role: string; content: string }[];
  const parts: string[] = [];
  let len = 0;
  let turns = 0;
  for (const r of rows) {
    const line = `${r.role === 'user' ? '用户' : 'AI'}：${String(r.content ?? '').replace(/\s+/g, ' ').trim()}`;
    if (!line.trim()) continue;
    if (r.role === 'user') turns += 1;
    if (len + line.length > 8000) break;
    parts.push(line);
    len += line.length;
  }
  return { text: parts.join('\n'), turns };
}
```

### 问题 4　记忆检索 LIMIT 与评分

完整实现见 D7 段（lib/models.ts L1255-1390）。逐问回答：

**① SQL 候选集如何排序**：`allowedMemorySql`（L1293-1332）只产出 WHERE 条件；排序在 `queryAllowedMemories` 的 SQL 里（L1346）：
`ORDER BY COALESCE(m.importance,0) DESC, COALESCE(m.occurred_at,m.created_at) DESC, m.created_at DESC, m.id DESC`。
硬过滤（user_id、scope、`scope_status='active'`、`follow_status='pending'`、映射状态、冲突/跨 user/scope 不一致排除）全部写在 WHERE 里，**先于任何排序、LIMIT 与字符预算**（注释 L1255-1263 与实现一致）。

**② LIMIT 在什么阶段执行**：在 SQL 阶段、评分之前。上限 `const cap = Math.max(1, Math.trunc(opts.limit ?? config.limits.memoryItems * 2))`（L1340）→ 默认 100×2 = **200 条候选**。生产调用方 `memoriesForPrompt`（L1370）不传 `limit`，因此恒用 2×档上限。

**③ 内存评分如何执行**：仅当 `opts.query` 非空时（L1351-1357）对**已被 LIMIT 截断后的行集**重排，键为 `memoryScore(r, q)`，排序稳定性用 `created_at DESC, id DESC, idx` 兜底。`memoriesForPrompt` 再按 `budget = max(200, config.limits.memoryPromptChars)` 做字符预算累加，超预算即 `break`（L1381-1386），并在极端小预算下至少保留评分最高的一条（L1388）；`omitted = rows.length - picked.length`。

**④ importance / relevance / decay 的计算方式**：`memoryScore`（L1284-1291）返回 `imp + rel*3 - decay`：
- `imp = clamp(row.importance, 0, 100)`，缺失记 0；
- `rel = query 非空时 memoryRelevance(content, query)，否则 0`。`memoryRelevance`（L1269-1281）把双方经 `normalizeMemoryText`（L1264-1266：转小写、只留汉字与字母数字）后，取 query 的**相邻双字符切片集合**（长度 1 的 query 退化为整串），命中数 / token 数 → 0..1；
- `decay = Math.min(20, ageDays * 0.1)`，`ageDays` 由 `occurred_at ?? created_at` 与 `nowMs` 求得，时间戳不可解析时 `decay = 0`。
- 即：相关性满分只值 **+3**，衰减封顶 **-20**，importance 每点值 +1。

**⑤ 高相关性但低 importance 的记忆是否可能被提前淘汰？——可能，但默认配置下这条几乎不构成实际损失；真正的退化原因是 importance 恒为 0。** 三层机制：
- 机制一（LIMIT 淘汰）：候选 >`cap=200` 时，排序不看相关性，高相关低 importance 的行会先被切掉。但单档写入上限 `MEMORY_ITEMS_LIMIT=100`，而 `allowedMemorySql` 的 scope 同时含"本档专属 + 用户级全局"两档（L1298），合计上限约 200 = `cap`，**边界恰好不相上下**；若 `MEMORY_ITEMS_LIMIT` 被调到 500，`cap = 1000` 恰好等于两档写入上限之和（2×500），仍不触发。故默认与可配范围内都不会因 LIMIT 丢相关项。需要进一步核查：同一 user 的"未关联档"是否可能同时作为 global 映射进入多个数字人的查询（会与其它档叠加进同一个 200 名额）。
- 机制二（评分权重）：`imp` 主导，`rel*3` 只能翻转 3 分以内的差距。写入侧 `insertMemory`（lib/models.ts L1123-1125）的 INSERT 列表里没有 importance 参数，VALUES 里写死 `'active', 0`（L1125），把 `importance` 固定为 `0`（列 DEFAULT 也是 0，lib/db.ts L981），生产代码（lib/、app/）**没有 `UPDATE memory_item SET importance` 语句**（全仓库 grep 命中只有 scripts/qa-golden.mjs L304、L878 在测试里手工置分），线上路径也不在 `updateMemory` 暴露该列（只改 follow_status/scope_status 等），因此 `imp` 恒 0、SQL 排序实际退化为"按 `occurred_at/created_at` 新旧"。结果：**新但无关**的记忆排在**旧但高度相关**之前；若再叠加 `decay`（每老 10 天 -1，封顶 -20），旧记忆在内存重排里也被系统性压低。
- 机制三（字符预算）：`budget` 默认 4000，单条正文可到 `validation.ts limits.memoryContent = 500`，即最多约 8 条进提示词；超预算 `break` 不看相关性，只看重排后的顺序。
  结论：**"高相关被提前淘汰"更可能发生在机制二/三（importance 无写入路径 + 预算 break），而不是机制一（LIMIT）**。这条属于口径缺陷而非并发缺陷，修复前需产品确认 importance 是否有计划由人工/算法赋值。

##### 问题4-1 queryAllowedMemories（LIMIT 与重排顺序一目了然） ｜ lib/models.ts · L1334-L1358（25 行，逐字复制）

> 起行 1334 锚点：`/** 单一允许集查询入口：返回已通过全部硬过滤的候选行（尚未做字符预算） */`
> 末行 1358 锚点：`}`

```ts
/** 单一允许集查询入口：返回已通过全部硬过滤的候选行（尚未做字符预算） */
export function queryAllowedMemories(
  userId: string,
  avatarId: string | null,
  opts: { limit?: number; query?: string | null } = {},
): MemoryRow[] {
  const cap = Math.max(1, Math.trunc(opts.limit ?? config.limits.memoryItems * 2));
  const { sql, args } = allowedMemorySql(userId, avatarId);
  const rows = all(
    `SELECT m.* FROM memory_item m
     JOIN memory_mapping mp ON mp.target_memory_id=m.id
     WHERE ${sql}
     ORDER BY COALESCE(m.importance,0) DESC, COALESCE(m.occurred_at,m.created_at) DESC, m.created_at DESC, m.id DESC
     LIMIT ?`,
    ...args,
    cap,
  ) as unknown as MemoryRow[];
  const q = String(opts.query ?? '').trim();
  if (!q) return rows;
  // 只在允许集内部重排；排序稳定兜底 created_at DESC, id DESC
  return rows
    .map((r, idx) => ({ r, idx, score: memoryScore(r, q) }))
    .sort((a, b) => b.score - a.score || String(b.r.created_at).localeCompare(String(a.r.created_at)) || String(b.r.id).localeCompare(String(a.r.id)) || a.idx - b.idx)
    .map((x) => x.r);
}
```

## 五、标注为"需要进一步核查"的条目清单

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

## 六、交付前自检（由导出脚本与后续核验共同给出）

- 五个指定文件全部读取并核对：lib/chat.ts、lib/db.ts、lib/account.ts、lib/models.ts、lib/call-summary.ts；另外为补齐调用链与辅助函数，额外导出 lib/extract-tasks.ts、lib/yiban-memory.ts、lib/call-purge.ts、lib/retention.ts、lib/call-billing.ts、instrumentation.ts、scripts/extract-sweep.mjs（均属"被依赖的辅助函数一并导出"要求）。
- 行号口径：全部按工作区磁盘文件（HEAD + 未提交改动）计，代码段为逐字复制，未改写、未缩略、未重排。
- 每个代码块上方给出文件路径与起止行号，并额外给出首行/末行锚点，便于抽查对齐。
- 机器复核（导出脚本之外的独立校验程序，只读）：49 个代码块与工作区磁盘对应行段切片逐字比对，不一致 0 处；98 个围栏标记成对闭合、无悬挂代码块；正文行内代码反引号全部配对；疑似敏感串模式扫描（sk- 前缀 / Bearer / JWT 三段式 / 私钥块 / AWS 密钥前缀 / URL 内嵌凭据 / 密钥类赋值 / 中国大陆手机号 / IPv4）均无命中，文档中出现的 64 位十六进制串只有第 0 节的源文件 SHA-256 指纹。
- 工作区零改动核验：导出前后分别记录 `git rev-parse HEAD`、`git rev-parse --abbrev-ref HEAD` 与 `git status --short` 全量输出，三份记录逐字节相同；导出目标写在桌面根目录，未落在任何仓库目录内。
- 无密钥/Token/Cookie/口令/环境变量取值输出；无真实用户数据（本文件只含源代码与结构结论，未执行任何数据库查询）。
- 未做任何代码改动、未执行迁移、未 commit / tag / push、未切换分支。

---

合计逐字导出代码行：2656 行（含重复导出的少量区间，见各行段）。

---

*交付边界：本文件是"第二轮审查"的代码上下文材料，不含任何修复方案、补丁或改动建议。*

