# 全息记忆 3.9.3 复核：语义索引生命周期治理

日期：2026-11-21
基线：3.9.2（`3308a5b`）→ 3.9.3（`935e86e` feat + docs 修订至 `fe39a15`）
依据：`docs/RECHECK-3.9.2-2026-11-21.md`
性质：只读审查 + 隔离环境动态实测，未改动任何源码

## 结论先行

3.9.3 是「照单抓药」的一次修复——针对 3.9.2 复核报出的语义生命周期缺陷逐项治理。**声明的 7 项修复中，6 项经独立实测确认到位，1 项部分到位**：同 key 竞态、队列可观测、失败退避、短租约+续租、强制重算、dispose 清理均已修；派生 GC 主体到位但非事务原子、且替代路径只清语义表。**上一轮语义相关的 P2 基本关闭，但本次修复自身引入了 1 个 P2 调度回归**（冷却期 worker 早退漏调度，可能致回填停滞）。**P1 跨平台大小写分裂未动**（作者明确说明需独立的 scope alias 迁移，理由成立）。

更正说明：本报告初稿曾判「7 项全部到位」，经第二路独立审查逐行复核后修正如上——这是两路交叉验证的价值所在。

降级说明：这是「把新引入的问题补上」，不是「能力升级」——检索权重、模型、零配置路线均未变，MRR 0.979 原样保持。

---

## 一、门禁与发布核验（独立复跑）

| 门禁 | 结果 |
|---|---|
| `npm test` | **285/285 通过**（3.9.2 为 283，新增 2 个语义回归用例） |
| `npm run check` | 285 tests / 23 tools / 20 routes / **30 ADRs** / 3.9.3；语义资产 OK |
| `npm run bench:golden` | `pass: true`，四路 MRR **0.979**（未退化），recall 1.0 |
| git | 本地 `HEAD` = `origin/main` = `fe39a15`，工作区无源码改动 |

文档计数与脚本一致，无漂移。新增 ADR-030、2 个回归用例（forget/amend 的 GC、flush 期间 amend 不被吞）。

---

## 二、逐项验证（完成报告声明 vs 独立实测）

### 2.1 ✅ 同 key 竞态不再吞新条目（核心修复，已实测）

- 机制：`pending` entry 加单调 `seq`；`flushSemanticPending`（`index.js:1357-1400`）推理前筛掉已被覆盖的版本，推理后再复核 `seq`，旧快照不写入也不删除新条目；前台 search 若遇 `state.flushing` 会先等旧批次再取**新快照**（修复了 3.9.2 的 P3 竞态）。
- 独立实测（复刻项目用例但独立脚本）：写入 → 首次 search 触发模型加载期间 amend → 用新文本语义查询「那个把界面弄没的坑」**命中 sem 0.596**；`indexed=1`、`pending=0`，无陈旧向量残留。
- 判定：**已修**。

### 2.2 ✅ 派生索引 GC（已实测）

- 机制：`forgetMemory`（`:1642`）在墓碑成功后调 `dropDerivedIndexes`，同事务删除 `notes_fts` / `bigrams` / `vectors` / `semantic_vectors`；`memory_compact`（`:5649`）、`memory_amend`（`:5163`）、dream replace（`:2946/3002`）、consolidate（`:2331`）、dream rollback（`:3030`）均补了 `dropSemanticIndex`；rollback 恢复原 note 时 `upsertVector` 重新入队。启动按 `semantic_gc_version` 执行一次孤儿清扫（`pruneSemanticVectors`，`:507`），失败则不写 marker、下次重试。
- 独立实测：两条 note 索引后 `indexed=2` → forget 一条 → **`indexed=1`**（3.9.2 时实测仍为 1，不下降）→ amend 另一条 → `indexed=1`、`pending=0` → 重开同一库 → **`indexed=1`，活行未被启动清扫误删**。第二路审查另构造 live/tombstoned/superseded/expired 混合行，清扫后仅剩活行，marker 置 14，`NOT EXISTS` 按 owner_id 逐行判定无误伤。
- 判定：**主体已修，有残留**（见 §3.1/§3.2）：forget/compact 路径清全部四类索引；amend/replace/consolidate 替代路径只清 `semantic_vectors`，FTS/bigram/vectors 仍累积；各 DELETE 各自 `try/catch` 吞错，非事务原子保证。

### 2.3 ✅ 队列满可观测

- `enqueueSemantic`（`:1164-1175`）满时 `state.dropped += 1`、`lastDropAt = now()`；`semanticStatus`（`:1462`）暴露 `dropped` / `lastDropAt`。不再静默。
- 判定：**已修**（配置项与远程向量队列不同源，属独立实现）。

### 2.4 ✅ 失败退避

- `noteSemanticFailure`/`clearSemanticFailure`/`semanticBackoffMs`（`:1134-1148`）：1s→30s 指数退避，`failureCount`/`retryAt` 入状态；冷却期 `semanticSearch`（`:3054`）与 worker（`:1408`）直接返回空/延后排程，成功后清零。词面/hashed/图不受影响。
- 判定：**已修**。上一轮 3.9.2 §3.3 的「模型加载失败每次重试」关闭。

### 2.5 ✅ 短租约 + 续租

- TTL 600s→120s（`:1285`）；worker 每批前 `renewLease`（`:1617-1630`，仅当仍持有当前 token 才更新），崩溃恢复从 10 分钟降到 2 分钟；exit handler 可被 dispose 移除。
- 判定：**已修**。

### 2.6 ✅ 强制重算

- `reindexSemantic(s, limit, {force})`（`:1470-1500`）：force 时先删当前签名所有向量、清 pending、置 `backfillDone=false`，再重建；工具侧校验 `semanticForce` 必须配 `semantic:true`（`:5210`）。默认 reindex 仍只补缺行。
- 独立实测：`memory_reindex({semantic:true, semanticForce:true, limit:50})` 返回 `processed=1`、`forced=true`，重算后 `indexed=1`。
- 判定：**已修**。

### 2.7 ✅ dispose 清理

- `releaseSemanticLease`（`:1189-1200`）现清除 worker `timer`、`backfillTimer` 与 exit listener（`process.removeListener`）。
- 判定：**已修**（3.9.2 §3.7 的监听器累积与 timer 残留关闭）。

---

## 三、本次修复新引入 / 残留的缺陷（第二路独立审查发现，已逐条核实）

### 3.1 P2：冷却期 worker 早退漏调度 → 回填可能永久停滞（新引入回归）

- `runSemanticWorker`（`:1413-1417`）在 `retryAt > now()` 冷却期早退时写 `scheduleNext = state.pending.size > 0`，**漏了 `|| !state.backfillDone`**；而正常路径（`:1429`）和 catch 路径（`:1433`）都带这一项。
- 构造条件：`pending` 为空 + `backfillDone=false` + `retryAt` 仍在未来（可由「flush 失败设 retryAt → 期间 forget/amend 清空 pending → 又一次 embed 失败推后 retryAt」形成）。此时 worker 早退且 `scheduleNext=false`，冷却结束后无唤醒源（`semanticHasMissing` 只在 boot 检查一次），回填停滞至下次写入或重启。
- 我已逐行核实该不一致真实存在。触发窗口窄，但逻辑确凿，属相对 3.9.2 的调度回归。建议：早退分支统一为 `state.pending.size > 0 || !state.backfillDone`。
- 关联：3.9.2 复核 §3.6「写后即查竞态」本次已修（前台 search 先 `await state.flushing` 再取新快照，`:1363-1365`），但早退分支是新问题。

### 3.2 P2：派生 GC 非事务原子 —— 删错静默吞掉，索引残留

- `dropDerivedIndexes`（`:1213-1220`）对 FTS/bigram/vectors 的每条 DELETE 各自 `try{}catch{}` 吞错；`dropSemanticIndex`（`:1209`）同样吞错。任一 DELETE 失败后事务仍提交，对应派生索引残留。
- 「在事务内删除」字面成立，但**不保证删干净**。与上一轮 GAP §4.1「写入成功≠可检索」同源的宽泛 catch 反例。建议：区分 `SQLITE_CONSTRAINT` 与其它错误，后者计入状态/日志。

### 3.3 P3：替代路径只清语义表，其余派生索引仍累积

- amend（`:5166`）、dreamRun（`:2948`）、dreamReplace（`:3005`）、consolidate（`:2334`）只调 `dropSemanticIndex`，未清旧 note 的 FTS/bigram/hashed vectors；启动清扫 `pruneSemanticVectors` 也只覆盖 `semantic_vectors`。
- 读侧 JOIN 过滤到位不串味，仅磁盘膨胀。与 §2.2 我初稿"一次覆盖上一轮 §3.1"的表述不符——实际只有 forget/compact 路径清全部四类。

### 3.4 P3：新增竞态测试未真正覆盖 seq 核心分支

- `test/semantic.test.mjs:219` 的用例走「amend 删旧 key → 建新 key（newId）」路径，是**两个不同 key**；而 seq 修复针对的是「**同一 key 文本被覆盖**」。我核实 amend 确实创建新 ID（`:5159-5166`），故该用例即便没有 seq 修复也可能通过。对最关键修复的回归防护偏弱，建议补一个「同 key 不同文本在 flush 飞行中重入队」的定向用例。
- 我自己的独立实测也复用了该相邻场景，因此我的「同 key 修复已实测」结论强度相应下调为「代码逻辑已核实 + 相邻场景实测」。

### 3.5 P3：可观测计数为进程内存

- `dropped/lastDropAt/failureCount/retryAt` 存于 WeakMap state，重启归零，无法观测历史丢弃/失败。属设计取舍，披露即可。

### 3.6 排除的误报

- 多等待者并发 flush 重复写/计数：`state.indexed` 为只写字段、DB indexed 由 `COUNT(*)` 得出（`:1453`），且后置 seq 复核会跳过已删项——无数据损坏。
- 启动清扫全局 DELETE 误伤活行：`NOT EXISTS` 按 owner_id 逐行判定，动态实测证伪。
- `semanticForce` 清库误删其他签名向量：仅按当前 `config.signature` 删除（`:1481`），隔离保留。

---

## 四、未纳入（作者主动说明，理由成立）

- **P1 跨平台大小写分裂**：`projectKeyFromCwd` 小写归一会改变已有项目 scope 键，需独立的 scope alias 迁移，不能混进可靠性修复——**这个判断正确**，强行在版本号里改键会静默丢失老项目记忆。仍是当前最高优先遗留缺陷。
- **P3**（二进制 SHA-256/SRI、nulls 口径统一、reindex 计数口径、Xenova 署名、发布文档单位）：不影响语义生命周期，留待后续。其中字节数无 hash 已在威胁模型披露（3.9.2 复核定 P3，合理）。

---

## 五、评级

| 维度 | 评级 | 一句 |
|---|---|---|
| 缺陷兑现（本轮声明 7 项） | A- | 6 项确认到位、1 项部分到位；核心竞态与 GC 主体真实关闭 |
| 工程质量 | B+ | 285 全绿、门禁一致、seq+乐观锁续租扎实；GC 非原子是短板 |
| 长期治理语义部分 | B+ | 主要缺口补齐，但引入冷却早退漏调度回归 |
| 测试覆盖 | B- | 新增用例验证相邻场景，seq 核心分支未被真正锁定 |
| 整体（含遗留） | B+ | 语义生命周期显著改善、可发布；带 1 个 P2 回归与 1 个 P1 遗留 |

（两路审查独立评级：我自己初稿 A-、第二路 B+；交叉核实后采用 B+。）

---

## 六、建议修复优先级（剩余）

1. **P1 大小写分裂**：唯一影响真实用户的功能缺陷；单独做一版并配套 scope alias 迁移（旧键 → 小写归一键映射），避免静默丢记忆。
2. **P2 冷却早退漏调度**（§3.1）：一行修复（补 `|| !state.backfillDone`），消除回填停滞回归——本轮最该立刻补的 Regression。
3. **P2 GC 非原子 + 替代路径残留**（§3.2/§3.3）：区分错误类型、替代时同步清理全部派生索引。
4. **P3 seq 核心分支测试**（§3.4）：补同 key 重入队的定向用例，锁定最关键修复。
5. **P3 其余**：二进制 SHA-256 摘要、nulls 口径、reindex `processed` 计数、Xenova 署名、文档 MB/MiB 单位。

---

## 复核边界

只读静态审查 + 隔离库动态实测（临时 DSH_HOME、真实模型、零网络），未跑生产库。所有数字为独立复跑/实测所得。本次未改动任何源码；临时验证脚本已清理。
