# 全息记忆 · 盲区查漏补缺审查（2026-11-21）

日期：2026-11-21
基线：3.9.1（含 `acb32f4` 候选审核原子化跟进）
性质：只读审查 + 隔离环境动态实测，未改动任何源码

## 本轮定位

前几轮已审：内核安全、数据一致性、宿主协议、文档测试、前端、架构产品、竞品对标、3.9 新功能。本轮专门挑**从未审过的盲区**：

1. 性能容量与基准真实性
2. 生命周期 / 保留策略 / 长期膨胀
3. CI / 供应链 / 发布工程 / 跨平台
4. 运维可观测性 / 降级韧性 / 错误契约
5. 灌库脚本 / 双语词典 / 静态服务（自主补充）

---

## 一、自主动态实测结果（已完成）

### 1.1 性能容量基准 —— ✅ 真实达标，但有陡增拐点

独立复跑 `bench/bench.mjs`（非项目自述）：

| 场景 | p50 | p95 | max | pass |
|---|---|---|---|---|
| 1 万行基线 | 1.9ms | **2.5ms** | 6.1ms | ✅ |
| 2 万行 + 1 万向量 + 全量 bigram 压力 | 109.8ms | **158.1ms** | 161.7ms | ✅ |

- NFR-01「1 万行 p95<300ms」实测 2.5ms，**远优于**声称，基准可信。
- 但加上 1 万向量采样 + 2 万 bigram 压力后 p95 跳到 158ms（约 63 倍）——**向量采样是主要成本**。仍在预算内，但说明延迟余量依赖「有界采样」这一设计取舍；数据量或向量密度再上一个量级会逼近 300ms。
- 结论：性能维度**足够完善**，不是当前短板。这是观察到的拐点而非缺陷。

### 1.2 路径穿越 —— ✅ 防护有效

隔离端口 + 隔离库实测 HTTP 静态服务（`hosts/http/server.mjs:125-129`）：

| 请求 | 结果 |
|---|---|
| `/` | 200（index.html） |
| `/%2e%2e/%2e%2e/README.md` | 404 |
| `/..%2f..%2fREADME.md` | 404 |
| `/%2e%2e%2fREADME.md` | 404 |

`name.includes('..')` + `path.join` 后 `startsWith(WEB_DIR)` 双重检查有效，编码穿越未泄露目录外文件。（loopback-only 服务，风险本就有限。）

### 1.3 墓碑化后的派生索引残留 —— ⚠️ P2 观察项

实证：写入一条含中文的 note（产生 22 行 bigram + 1 行 vector）→ `memory_forget` → **22 行 bigram + 1 行 vector 全部残留**，主表行墓碑化但派生索引未清理（`forgetMemory` at `index.js:1178` 只 UPDATE 主表 + 失效 edge，无派生表清理）。

影响评估（**降低严重度**的两点）：
- 读侧全部过滤：`searchBigrams`（`:2182`）JOIN 主表带 `deleted_at IS NULL`，vector 采样（`:1025/1083`）同样过滤——**不会读到已删内容，不串味**。
- 派生索引是可重建缓存：`memory_restore`（`:1515`）恢复时会重新 `indexBigrams`/`upsertVector`，残留行被复用而非永久失效。

结论：属于「墓碑笔记的派生缓存未释放」，长期运行会让 bigrams/vectors 表随累计删除量缓慢膨胀（ADR-011 只承诺墓碑化主表、误导性称「仍可审计/恢复」，未提派生索引）。**P2 磁盘膨胀观察项，非数据泄漏、非功能 bug**。建议：`forgetMemory` 墓碑化时同步 `DELETE FROM bigrams/vectors WHERE owner_id=?`（这些是可重建派生数据，无审计价值）。

### 1.4 工具计数口径不一致 —— P3 表述瑕疵

- 启动日志实测：`listening ... 25 tools`（`hosts/http/server.mjs:271`，`host.tools.size()`）。
- 文档/README/CHANGELOG/check-docs 口径：`23 tools`（只数 `name: 'memory_*'`，`scripts/check-docs.mjs:21`）。
- 差额 2 个：`omni-memory`（context tool，`hosts/shared/boot.mjs:52`）+ `memory_rules`（规则工具，`:53`）。二者都是真实注册工具。
- 结论：不是功能 bug，但 README「23 个工具」与实际暴露 25 个不符，读者会误解。**P3 文档表述**，建议注明「23 个 memory_* 工具 + 2 个宿主工具」。

### 1.5 灌库脚本与双语词典 —— ✅ 无缺陷

- `scripts/reference-to-memory.mjs`：幂等（靠 write 去重）、版本化退役旧章节、dry-run、低 importance（0.35）避免污染画像；dedupe 返回 id（`:1557/1604`），退役逻辑不会误删未变章节。设计正确。
- `locale/zh.json` / `en.json`：键完全一致（`meta.title/description/detail`），无缺失。ADR-011 已声明词典只覆盖 meta 展示文案，前端面板文案未本地化属已知取舍。
- 小瑕疵（P3）：meta.description 仍写「六个工具：写入/检索/画像/时间线/遗忘/做梦校验」，而实际 23 个 memory_ 工具——陈旧文案，仅影响插件商店展示。

---

## 二、CI / 供应链 / 发布工程（已核实）

### 2.1 跨平台 P1：大小写不敏感文件系统下项目层分裂 —— ⚠️ 真实缺陷

- 证据：`projectKeyFromCwd`（`index.js:109-116`）只做 `\`→`/` 与去尾斜杠，**不做大小写归一**；`fnv1a(normalized)` 大小写敏感。
- 实测：`D:/Work/MyProj` → `proj:MyProj#727452`；`d:/work/myproj` → `proj:myproj#1be9e6`——**两个不同 scope，哈希也不同**。
- 影响：Windows / macOS 默认大小写不敏感 FS 上，同一物理目录被不同大小写的路径引用（如 CLI 用 `D:\Work\MyProj`、钩子注入 `d:/work/myproj`），记忆被劈成两个项目层，互相看不到彼此；`getProjectByCwd`（`:1170`）按 normalized cwd 精确匹配也会查不到，会话归属错乱。对一个 Windows DSH 项目，这是实打实的平台缺陷。
- 修复：`projectKeyFromCwd` 在 hash 前按平台条件小写归一（`process.platform === 'win32' || 'darwin'` 时 `normalized.toLowerCase()`），`base` 生成 safe 名时也用归一后的值。
- 严重度：**P1（跨平台功能性缺陷）**。

### 2.2 文档计数漂移 P2 —— ⚠️ 已确认

- `hosts/mcp/README.md:14/16` 写「全部 17 个 memory_* 工具」「共 19 个工具」，`:167/180` 写「13 条 REST 路由」。
- 实际（3.9.1）：23 个 `memory_*` 工具（+2 宿主工具 = 25 注册）、20 条路由。
- 影响：MCP 宿主文档严重滞后，读者按文档会以为缺了 6 个工具。与 1.4 的计数口径问题同源。
- 修复：同步为 23/25 工具、20 路由，并在 check-docs 加入该文件的计数校验。
- 严重度：**P2（文档可信度）**。

### 2.3 供应链其余（低/取舍）

- `package.json`：零运行时依赖属实，engines、bin、exports、license 齐全；无 phantom dependency。
- `ci.yml`：`actions/checkout@v4` 等未 pin SHA——个人项目常见做法，可选加固，非缺陷。
- `npm run check` 三闸门：check-docs 是字符串/计数匹配（弱闸门，前几轮已记录），但能拦住版本号/测试数不一致。
- 结论：除 2.1/2.2 外，发布工程维度无明显缺陷。

---

## 三、生命周期 / 数据膨胀（已核实）

审计评级：**B-**——召回正确性扎实（A-），增长治理是明显短板（D），综合良好但未完备。

**最有力的"这是遗漏而非取舍"证据**：`restoreMemory`（`:1495-1537`）恢复一行时**会重建 FTS + bigram + vector + edge**——说明作者完全清楚派生索引需与主表同步；而 `forgetMemory`（`:1178-1197`）只撤 edge、不撤其余三者。同一作者对同一组派生表在"恢复"与"遗忘"两条路径上的处理不对称，证明遗忘路径是遗漏，不是"墓碑设计下有意为之"。

### 3.1 P2：墓碑化不清理派生索引，且无 GC 路径 —— ⚠️ 已实证

与 1.3 同一问题，深审补充了完整证据：
- `forgetMemory`（`:1178-1197`）、`memory_compact`（`:5030-5073`）都只墓碑主表，**不触碰 FTS/bigram/vector**。
- 全库**没有任何 `DELETE FROM *_fts`**；`backfillFts`（`:818`）靠 `WHERE id NOT IN (SELECT rowid FROM fts)` 补漏，隐含"FTS 行永不消失"假设。
- `memory_reindex`（`:4616-4659`）只重建 bigrams/vectors，**不重建 FTS**。
- `superseded_by` 替代（`:1393/2487/2542`）也只改主表指针。
- 结论：三类派生表（FTS 影子表 + bigrams + vectors）随累计删除/替代无界膨胀，**无回收路径**。读侧过滤到位不串味（A-），但存储不收敛。
- 修复：`forget`/`compact`/替代时在同一事务内 `DELETE FROM *_fts / bigrams / vectors WHERE owner_id=?`；`memory_reindex` 增加 FTS 全量重建开关。派生数据可由主表重建，清理安全。

### 3.2 低：向量维度切换判重条件与主键不一致

- `vectors` 主键 `(kind,owner_id)`（`:569`），但回填判重用 `NOT EXISTS ... dim=?`（`:1026/1084`）；`INSERT OR REPLACE` 按主键覆盖（`:1009`）。切换维度后会全量重算嵌入（CPU/网络浪费），墓碑行旧向量永久残留（与 3.1 同源）。非召回错误，低优先。

### 3.3 未发现（排除误报）

- 保留策略 ADR-011 的 `memory_compact` **已按承诺实现**（ts 排序墓碑、下限 50、dry-run 默认、不自动运行）；ADR-002 自承"归档/压缩未实现"是诚实技术债，非隐藏违约。
- 实体/relations 去重健全（`entities.name UNIQUE` + `INSERT OR IGNORE`，`relations` 用 `ON CONFLICT DO UPDATE`）——无重复膨胀。
- `activeOnly` 语义在工具侧与 HTTP 侧一致正确，备份测试已覆盖。
- WAL 有界（`journal_size_limit=16MB` + 自动 checkpoint）——无 WAL 无限增长问题。
- 备份恢复字段保真完整（我核实 `:1355-1390`：21 个字段含 `deleted_at`/`superseded_by`/全部反馈计数全导出全恢复，并重映射 id 血缘、重建派生索引）——可回滚承诺兑现。

---

## 四、运维可观测性 / 降级韧性（已核实）

审计评级：**C+**——可用性强，但数据完整性保障与可观测性偏弱。

### 4.1 P2：索引写入宽泛 catch 静默吞错 → 主表已存但永久检索不到 —— ⚠️ 已核实

- 证据：`index.js:4124-4128`，`notes_fts` 的 `INSERT` 用 `catch { /* best effort */ }` 吞掉**任何**异常后，事务继续 `COMMIT`，主表行落库但 FTS 缺行。
- 因果链：`fts_backfill_version` marker（`:511`）只在**启动时**设置一次；若运行时 FTS 写失败，下次启动 marker 已是当前版本，不会重跑 backfill；而 `memory_reindex` 不重建 FTS（3.1）——**无自愈路径**。
- 触发条件苛刻（磁盘满/FTS5 损坏等），但一旦发生就是静默永久丢失可检索性、无任何日志/告警。
- 修复：catch 内只忽略 `SQLITE_CONSTRAINT`；其余记入错误计数并暴露 `/status`，或标记 dirty 行供后台重建。bigram（`:838`）、vector（`:1011`）的宽泛 catch 同理。

### 4.2 P2：远程向量队列满时静默丢弃

- `MAX_PENDING_VECTORS=4096`（`:97`），`enqueueVector` 满时直接 `return`（`:985-989`）；远程 API 持续失败时队列积压到上限后，**所有新写入的向量被无声丢弃**，无计数无告警。

### 4.2b P2：远程向量批量 flush 失败无退避，卡在搜索关键路径反复阻塞 —— ⚠️ 已核实

- 证据：`flushPendingVectors`（`:1039-1057`）在 `runSearch:2978` 被 `await`（搜索关键路径）；失败时 `catch { /* keep the queue */ }` 只保留队列，**无 failedAt / 冷却**。
- 不对称铁证：同为远程调用的探针 `ensureRemoteDim`（`:960-982`）有 `REMOTE_PROBE_COOLDOWN_MS`——注释明确写"unreachable endpoint must not add its timeout to every search"；但批量 embed 失败却没这个保护。
- 触发：`OMNI_EMBED_URL` 探针成功（remoteDim>0）但后续批量 embed 持续 429/5xx。
- 影响：每次 `memory_search` 都重新走整批 flush，单次最坏约 10s×(1+重试)+退避 ≈ 21-31s，且无冷却间隔——搜索持续卡顿，期间向量检索静默退化为 lexical-only。
- 修复：批量 flush 失败复用探针式冷却，或把 flush 移出搜索关键路径改为后台定时器。

### 4.3 P3：特殊 Unicode 静默改写 —— ⚠️ 已实证

- 本机 Node v22 实测：`"a\0b"` 存入读回为 `"a"`（null 处截断），孤立代理 `x\ud800y` 读回为 `x\uFFFDy`。bigram 索引用原始文本计算，与 DB 中改写后的文本不一致。
- 注：项目要求 Node ≥24，本机 22；但 SQLite TEXT 的 null 截断是 C API 固有行为，跨版本大概率一致。触发条件边缘（正常对话文本几乎无 `\0`）。

### 4.4 P3：CLI 错误契约不一致 + 泄露堆栈

- `hosts/cli.mjs:113-117` 直接 throw、顶层无 try/catch：工具报错时打印完整堆栈（含绝对路径/内部行号）、exit 1；而 MCP 用 `isError`、HTTP 用 `{ok:false,error}`。脚本难以稳定解析。

### 4.5 可观测性弱（P3 观察）

- `/health`（`hosts/http/server.mjs:218`）仅 version/project/session；`/omni-memory/status`（`:5776`）有 lastSearch 等但缺 schema 版本、DB/WAL 大小、索引完整性、最近错误计数。`pending` 向量数无法区分正常排队与 API 故障积压。所有降级 catch 无日志——"不让会话不可用"目标兑现，但"发生了降级"不可观测。
- `resilience.test.mjs`（47 行）只测畸形输入不崩溃，**未测**任何子系统故障降级（FTS 失败/向量超时/graph 失败）——NFR-07 名不副实。

### 4.6 未发现（排除误报）

- **stdout 污染**：无。`index.js` 无 `console.*`，三个宿主 log 全走 stderr，stdout 只承载协议帧。
- **记忆正文泄露到日志/错误**：无。HTTP 顶层返回泛化错误，工具错误仅回传 `err.message`（校验文本为主）。
- **资源泄漏**：无。DB close 在 dispose，MCP/HTTP/CLI 三宿主关闭路径完整，dream 定时器有 `clearInterval`+`unref`。
- **网络无界阻塞**：无。embed/rerank provider 超时（10s/5s）+ 重试上限 + 退避齐全，异步 fetch 不阻塞事件循环。

---

## 五、总体结论与优先级

### 各维度评级

| 维度 | 评级 | 一句 |
|---|---|---|
| 性能容量 | A | 1 万行 p95 2.5ms，基准可信；压力大时 158ms 仍达标 |
| 安全/隔离/审计（前几轮） | A- | 无漏洞，跨项目隔离实测到位 |
| 数据召回正确性/可回滚 | A- | 墓碑过滤矩阵全、备份字段 21 项全保真 |
| 供应链/发布 | B+ | 零依赖属实，除文档漂移无缺陷 |
| 运维可观测性 | C+ | 降级目标兑现但全程静默、状态字段不足 |
| 生命周期/增长治理 | B- | "记得准"扎实，"存储不无限长"做不到（召回 A- / 治理 D） |
| 跨平台健壮性 | B- | 大小写分裂 P1 拉低分数 |

### 建议修复优先级

1. **P1 大小写分裂**（2.1）：Windows/macOS 项目层被劈——影响真实用户，修复只需 `projectKeyFromCwd` 加平台条件小写归一。
2. **P2 文档计数漂移**（1.4 + 2.2）：README 23 vs 实际 25、`hosts/mcp/README.md` 17/19/13 严重滞后——纯文档 + 加闸门校验，零风险。
3. **P2 索引静默失败 + 无 GC**（3.1 + 4.1）：派生索引孤儿累积、FTS 写失败无自愈——修复涉及多路径清理 + reindex 增强，需谨慎评估 restore 快速重激活。
4. **P2 远程向量健壮性**（4.2 + 4.2b）：队列满加丢弃计数并暴露 `/status`；批量 flush 失败复用探针式冷却、移出搜索关键路径。这两条只在配置了远程 embedding 端点时触发，默认 hashed 用户不受影响。
5. **P3 其余**：Unicode 净化、CLI 错误契约、词典 meta 文案、`/status` 增补运维字段、resilience 补故障注入测试。

### 一句话

常规使用（个人单用户、默认 hashed、中文）下这些盲区缺陷**都不触发**，项目依然稳定好用。本轮查漏补缺的价值在于：找到了两个**前几轮完全没碰过的真实维度问题**——跨平台大小写导致的项目层分裂（P1），以及"写入成功≠可检索"的静默索引失败与派生索引无 GC（P2）。这是"功能正确"与"长期可靠"之间的最后一公里。

---

## 复核边界

只读静态审查 + 隔离环境动态实测（临时库 + 隔离端口），未跑生产库、未配置真实 rerank/embedding 端点。性能数字为独立复跑 `bench.mjs` 所得。本次未改动任何源码。
