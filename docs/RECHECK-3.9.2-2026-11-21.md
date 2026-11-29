# 全息记忆 3.9.2 复核：零配置本地语义检索

日期：2026-11-21
基线：3.9.1（`acb32f4`）→ 3.9.2（`7a12179` feat + `3308a5b` docs）
性质：只读审查 + 隔离环境动态实测，未改动任何源码

## 结论先行

3.9.2 把「默认语义检索」从「要求用户配 Ollama/API key」变成「模型随包、进程内 CPU 推理、零安装」，方向正确且实现质量高——**同义改写召回的核心承诺经独立实测兑现**。但上一轮 GAP 报告里点出的三类「长期可靠性」问题（派生索引无 GC、队列满静默丢弃、失败无退避）在新增的 `semantic_vectors` / 语义队列上**原样复现了一遍**，且二进制资源只校验字节数不校验内容。总体评价：**功能 A-，工程 A-，长期治理 C+**。

同时确认：上一轮 GAP 报告的 11 项发现**一项都未修**（见第六节）。

---

## 一、门禁与发布核验（独立复跑，不采信项目自述）

| 门禁 | 结果 |
|---|---|
| `npm test` | **283/283 通过**，exit 0 |
| `npm run check` | 283 tests / 23 tools / 20 routes / **29 ADRs** / 3.9.2；`semantic assets OK: 11 files, 37.5 MB` |
| `npm run bench:golden` | `pass: true`；词面 0.776 → hashed 0.927 → **四路完整 0.979**，recall 全 1.0 |
| git | 本地 `HEAD` 与 `origin/main` 同为 `3308a5b`，工作区无源码改动 |

文档计数（29 ADRs、283 tests）与脚本实测一致，无漂移。3.9.2 相对 3.9.1 新增 1 个 ADR（029）、3 个测试。

---

## 二、核心承诺动态实测（隔离库 + 真实模型）

### 2.1 ✅ 默认开启，无需任何配置

不设任何 `OMNI_*` 环境变量、`boot({ semantic: true })` 下：

```
STATUS.semantic = {"enabled":true,"kind":"local","model":"bge-small-zh-v1.5",
  "dim":512,"signature":"local:bge-small-zh-v1.5:int8:512",
  "pending":0,"indexed":0,"running":false,"backfillDone":true,"lastError":""}
```
模型签名、维度、状态字段与完成报告一致。已索引库启动时 `backfillDone:true` 且不加载模型，冷启动优化到位。

### 2. ✅ 无共享汉字的同义改写——核心卖点成立（实测）

- 写入「调用 inspectSession 会把实时投影顶掉，聊天区变空白」
- 查询「那个把界面弄没的坑」——**与原文零共享汉字**

结果：**命中 1 条**，`semanticScore = 0.4639`，`lexicalScore = null`，`via = semantic`，耗时 293ms（含首次模型加载）。这正是 3.9.1 hashed 后端做不到的能力（完成报告与 ADR-029 的立论），实测兑现。

词面路径未退化：查询「inspectSession」命中，`lexicalScore = 0.98`。

### 2.3 ✅ scope 隔离在语义路由正确生效

两条完全不同 scope 的笔记（proj:alpha / proj:beta），各查询：

| 查询 scope | 命中 |
|---|---|
| `proj:alpha` | 仅 alpha 笔记 |
| `proj:beta` | 仅 beta 笔记（经语义路由 `via=semantic`, 0.51） |
| `proj:other` | **0 条** |
| `all` | 2 条（审计用途，符合设计） |
| `global` | 0 条 |

语义路由在 `index.js:2939` 应用 `scopeAllows(row.scope, scope, false)`，跨项目隔离无绕过。（我一度因测试脚本里混入了无 scope 的 global 笔记而误判，精确拆解后确认是 `scopeAllows` 对 `global`/null 按设计放行，非缺陷。）

### 2.4 ✅ 派生索引重建路径覆盖完整

所有 `upsertVector` 调用点（写入、导入/恢复、amend/replace、candidate accept、consolidate summary：`index.js:1681/1712/1729/1811/1818/1832/1874/2055/2170/2791/2843/4377/4524/4997`）都会经 `indexVector → enqueueSemantic` 进入语义队列；备份 `snapshotStore` 明确排除派生向量（`:1498` 注释「Vectors are derived and excluded」），导入时重建——设计正确，`memory_restore` 不会丢语义索引。

---

## 三、新发现（3.9.2 引入）

### 3.1 P2：派生索引无 GC —— 在语义表上原样复现（已实证）

- 全库 **无任何 `DELETE FROM semantic_vectors`**（grep 确认为零匹配）。
- `forgetMemory` / `memory_compact` / `superseded_by` 替代只墓碑主表，不清理 `semantic_vectors`。
- 隔离库实测：写入 1 条 → reindex 后 `indexed=1` → `memory_forget(id, kind:'note')` → **`indexed` 仍为 1**，语义向量行残留。
- 读侧 JOIN 主表带 `deleted_at IS NULL`（`:2937`），不会读到已删内容，不串味；属磁盘膨胀，非数据泄漏。
- 与上一轮 GAP §3.1 完全同源：`restoreMemory` 会重建派生索引，证明遗忘路径是遗漏而非有意取舍。3.9.2 新增一张表，等于把同一个缺口再复制一份。
- 建议：`forget`/`compact`/替代时同事务 `DELETE FROM semantic_vectors WHERE owner_id=? AND kind=?`（派生数据无审计价值，清理安全）。

### 3.2 P2：语义队列满静默丢弃（上一轮问题复现）

- `SEMANTIC_MAX_PENDING = 4096`（`:1096`），`enqueueSemantic` 满时直接 `return`（`:1136`），**无计数、无告警**。
- 与上一轮 GAP §4.2 远程向量队列满静默丢弃完全同类。默认本地模型推理快（约 10.7ms/条），正常触不到；但模型持续失败时队列只进不出，4096 条后新写入永久失去语义索引且不可观测。

### 3.3 P2：flush 失败无退避 + 模型加载失败每次重试（上一轮问题复现）

- `semanticSearch` 在搜索关键路径 `await flushSemanticPending`（`:2889`），失败仅 `lastError = ...`（`:2892`）；随后又 `await embedSemantic([queryText])`（`:2896`）。
- `loadRuntime` 失败时 `loadPromise = null`（`lib/semantic-embed.mjs:96`），下次查询**重新尝试加载模型**。模型文件缺失会被 `semanticConfig` 拦为 enabled=false 不加载；但模型损坏 / WASM 异常 / OOM 时，每次 search 都重走加载 + 推理失败路径。
- 相比上一轮远程 flush 的 21–31s 网络阻塞，本地失败通常是快速报错，影响轻；但仍无退避、无冷却，属同类设计缺口。建议复用探针式冷却或指数退避。

### 3.4 P3：模型/WASM 完整性只校验字节数（已披露的残余风险）

- `scripts/check-semantic-assets.mjs:9-33` 的 11 项校验全是 `statSync(file).size` 比较；同尺寸内容替换可逃过闸门，`lib/semantic-embed.mjs` 读取时不校验 hash/SRI。
- **定 P3 而非 P2 的理由**：`docs/THREAT-MODEL.md:60` 已主动披露「没有签名校验，能改写插件目录的本机攻击者也能替换模型」，`:41` 准确描述闸门只校验字节数——属已接受的残余风险，非隐藏缺陷。若要提升，需引入 pinned SHA-256 清单（清单本身需可信来源）。
- `MODEL-CARD.md` / `ONNXRUNTIME-LICENSE.txt` 两项 expected 为 `null`（`:14/:19`），只查存在性——均为文档类，影响低。
- `OMNI_SEMANTIC_MODEL_DIR` 只影响 model/tokenizer 读取目录（`lib/semantic-embed.mjs:54`），WASM 路径 `:86` 固定为 `lib/vendor/`，环境变量**无法**误导 WASM 加载——排除误报。
- 许可声明核对：BGE MIT（`MODEL-CARD.md:2/409`）、ONNX Runtime Web MIT（`ort.wasm.bundle.min.mjs:1-4`）、tokenizers Apache-2.0（`TOKENIZERS-LICENSE.txt`）与 ATTRIBUTION/ADR-029 一致，无遗漏依赖。小瑕疵（P3）：Xenova int8 导出来源未进 ATTRIBUTION 署名表。

### 3.5 P2：同 key 重入队被快照删除吞掉 —— 永久陈旧向量，无自愈

- `flushSemanticPending`（`:1260-1281`）在 `:1263` 固定 `entries` 快照，`await embedSemantic`（`:1266`）期间若同一 `(kind,id)` 被重新 enqueue（amend / replace / 再次写入），Map 里该 key 的值被**新文本覆盖**；flush 完成后 `:1271` 按旧快照 `delete(key)` 会把**新条目一并删掉**。
- 后果：写入的是旧文本的向量（`:1270` 用旧 entries），新文本向量永久缺失；因 key 已移出 pending，后续 worker 与 reindex（`NOT EXISTS` 只补缺行）都不会重算——**语义检索持续命中陈旧内容且无自愈**。
- 与上一轮 GAP §4.1「写入成功≠可检索」互为镜像：那里是索引缺行，这里是索引陈旧。
- 建议：写入前按 key 复核 pending 值是否仍等于快照 entry（带文本 hash 版本号），不等则保留新条目重新入队。

### 3.6 P3：同轮「写后即查」在并发 flush 下可能失效（竞态推演）

- `if (state.flushing) return state.flushing`（`:1262`）让后来者直接返回先前 flush promise，其 `entries` 已在 `:1263` 固定。
- 若后台 worker 正在 flush（e1–e8），同轮 `memory_write` 追加 e9 后立即 `memory_search`，search 拿到的 promise 不含 e9——「写后立刻可召回」在此竞态下失效。
- 触发窗口窄且 e9 仍会由后续 worker 索引，属边缘 P3。建议 `await state.flushing` 后检查 pending 增量补 flush 一批。

### 3.7 P2/P3：其余并发与一致性细节（独立审查补充）

- **P2 崩溃后回填空窗**：`semantic-backfill` 租约 TTL 600 秒（`:1190`）；进程崩溃且 exit hook 未执行时，其它宿主在租约过期前拿不到租约，回填停滞最长 10 分钟（词面/hashed 仍工作）。
- **P3 dispose 清理不完整**：`releaseSemanticLease`（`:1141-1151`）只清 `backfillTimer`，不清 worker 的 `state.timer`（`:1128`）；timer 有 `unref` 不影响退出，但 dispose 后仍可能触发对已关闭 db 的操作（被 catch 吞掉）。`process.once('exit')`（`:1197-1203`）无对应移除，多实例反复 boot 会累积监听器。
- **P3 nulls 口径不一**：语义路由用 `scopeAllows(row.scope, scope, false)`（`:2939`），部分词面路径用默认 `nulls=true`（`:2518/2524/2654`）——同一 query 在不同路由对 null scope 的可见性可能不一致（语义与向量路由一致）。
- **P3 reindex 只补缺不重算**：`semanticBackfill` 用 `NOT EXISTS` 找缺向量行（`:1228`），已有向量的行即使文本被改写也不重算；`memory_reindex({semantic:true})` 不能强制刷新陈旧向量。
- **P3 计数口径**：`reindexSemantic` 的 `processed` 统计 flush 返回值（`:1345-1347`），与 backfill 扫描/入队数不同口径。
- **明确排除的误报**：worker 唤醒顺序（`:1297→1302→1310` 无 await，不会丢唤醒）；scope JOIN 已在 JS 层过滤且签名入判缺；import/restore 走 `upsertVector→enqueueSemantic`，不受 `backfillDone` 影响；线上 `indexed:1239` 可信（后台约 155 轮回填，非单次 reindex 达成）。

### 3.8 P3：发布文档瑕疵

- `COMPLETION-3.9.2:57` 写「83 个文件」，实测 `npm pack --dry-run` 为 **84**（`entryCount=84`）。
- 体积数字单位口径混用：「约 39MB」（CHANGELOG:8/DESIGN:340/ADR-029:28）、「37.5 MB」（COMPLETION:55，实为 MiB）、「41.0MB/18.4MB」（COMPLETION:57，整包十进制）——**同一批数据的不同单位与范围，非造假**，但未标 `MB/MiB` 口径易被误读为矛盾。

---

## 四、设计正确、排除误报的点

- ✅ 四路 RRF 权重（词面 1 / hashed 1 / 语义 2 / 图 0.5）经黄金集验证：等权 0.938 → 加权 0.979，非拍脑袋。
- ✅ `semantic_vectors` 主键含 `model` 签名，Old hashed 512 维与本地 512 维不混存，余弦空间隔离正确。
- ✅ 已索引库启动不加载模型（`semanticHasMissing` 先查缺行），冷启动开销优化到位。
- ✅ 跨进程租约 `semantic-backfill` + exit hook，避免 N 宿主同时加载 216MB 模型。
- ✅ scope 隔离、备份排除派生数据并在导入时重建、所有写路径 enqueue 语义——均无遗漏。
- ✅ 语义失败降级：模型路线返回 `[]`，词面/hashed/图继续工作，不让会话不可用。

---

## 五、评级

| 维度 | 评级 | 一句 |
|---|---|---|
| 功能兑现（语义召回） | A- | 零共享汉字同义改写实测命中，核心承诺成立 |
| 工程质量 | A- | 门禁全绿、文档一致、跨进程租约/签名隔离/降级齐全 |
| 性能与成本 | B+ | 9.5ms/query 快，但 216MB RSS + 39MB 包是实打实代价 |
| 长期治理（GC/队列/退避） | C+ | 三类老问题在新表/新队列原样复现，另有陈旧向量无自愈 |
| 供应链 | B- | 许可齐全，但二进制只校验字节数、Xenova 署名遗漏、文档数字瑕疵 |
| 并发健壮性 | B+ | 主路径竞态防护到位，同 key 重入队吞条目与退避缺失是短板 |

---

## 六、上一轮 GAP 清单状态：全部未修

3.9.2 的功能重心在语义检索，**没有触碰** GAP-REVIEW-2026-11-21.md 的任何发现：

| GAP 项 | 状态 |
|---|---|
| P1 跨平台大小写分裂（`projectKeyFromCwd`） | ❌ 未修（`:109-116` 仍无小写归一） |
| P2 文档计数漂移（`hosts/mcp/README.md` 17/19/13） | ❌ 未修（仍为 17/19/13，实际 23/25、20 路由） |
| P2 派生索引无 GC（FTS/bigram/vector） | ❌ 未修，且语义表新增同类问题 |
| P2 索引静默失败无自愈 | ❌ 未修 |
| P2 远程向量队列满丢弃 / flush 无退避 | ❌ 未修，语义队列复现同类 |
| P3 Unicode / CLI 堆栈 / /status 字段 / resilience 测试 | ❌ 未修 |

---

## 七、建议修复优先级

1. **P1 大小写分裂**（GAP 遗留）：影响 Windows/macOS 真实用户，修复量极小（平台条件小写归一），应优先清掉。
2. **P2 同 key 陈旧向量**（3.5）：`flushSemanticPending` 快照删除吞掉重入队条目，改动笔记后语义命中旧文本且无自愈——这是本轮**最实质的新缺陷**，优先于 GC。
3. **P2 语义表 GC**（3.1）：遗忘/替代时清理 `semantic_vectors`，与上一轮 FTS/bigram/vector GC 一并做，统一在事务内处理。
4. **P2 文档计数漂移**（GAP 遗留）：纯文档 + 加闸门，零风险。
5. **P2 队列满/失败无退避**（3.2/3.3）：语义与远程向量两条队列统一加丢弃计数 + 冷却，暴露到 `/status`。
6. **P2 租约崩溃空窗**（3.7）：缩短 TTL 或让新进程接管过期租约，避免 10 分钟回填停滞。
7. **P3 其余**：二进制 SHA-256 摘要、竞态补批、dispose 清 timer、nulls 口径统一、reindex 强制重算、发布文档数字与署名、Unicode/CLI/status/resilience。

---

## 复核边界

只读静态审查 + 隔离库动态实测（临时 DSH_HOME、真实模型、零网络），未跑生产库、未配置真实 rerank/embedding 端点。所有数字为独立复跑/实测所得。本次未改动任何源码；临时验证脚本已清理。
