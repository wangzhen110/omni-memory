# 4.9.6 完成报告：ranked-first 答案臂与 hybrid 单排序（2026-12-01）

## 结论

4.9.4 的 D 臂用事件优先顺序把 cat1/cat3/cat4 答案准确率从 `0.5400` 提到 `0.5860`，但 MRR `0.2562 → 0.1999`、gold@3 `0.318 → 0.270`。4.9.5 只拆出引用排序，`hits` 仍事件优先，展示损失只收窄到 MRR `0.2183`。

4.9.6 直接验证同一批证据的 **ranked-first 答案臂 E**：不改变 D 选出的 22 条证据成员，只把答案上下文按 `ranked` 排名重排，事件-only 命中后置。500 题 LLM 对照结果：

| 指标 | B 纯原文 | D 事件优先 | E ranked-first |
|---|---:|---:|---:|
| accuracy | 0.5400 | 0.5860 | **0.5940** |
| token F1 | 0.4869 | 0.5219 | 0.5284 |
| evidenceRecall | 0.6166 | 0.6146 | 0.6156 |
| MRR | 0.2562 | 0.1999 | **0.2579** |
| gold@3 | 0.318 | 0.270 | **0.324** |
| 平均事件命中 | 0 | 11.856 | 11.856 |
| token 总量 | 5,797,298 | 5,822,880 | 5,810,910 |
| 单题 p50 | 7.85s | 8.10s | 7.83s |
| 墙钟 | 774.8s | 732.7s | 810.6s |

- **E vs D**：accuracy `+0.0080`，McNemar `p=0.480682`（7 题 D-only、11 题 E-only），不显著；MRR `+0.0580`、gold@3 `+0.054`。
- **E vs B**：accuracy `+0.0540`，McNemar `p=0.002799`；cat4 `0.6734 → 0.7457`（`+0.0723`，`p=0.001016`）。cat1 `0.2155 → 0.2155`（`p=1.0`），cat3 38 题 `0.3158 → 0.3684`（`p=0.6875`，样本不足）。
- E 在答案准确率不低于 D 的前提下，把 MRR/gold@3 拉回纯原文水平，并保留 hybrid 相对纯原文的显著答案增益。因此 **4.9.6 采纳 ranked-first**：`hits` 与 `citationRank`/`citationOrder` 使用同一排序，事件-only 命中仍在答案上下文中，但排在 ranked 证据之后。

## 设计

### 1. harness 的“同成员、只换序”

`bench/locomo-lib.mjs` 新增 `mergeEventRankedHits(events, ranked, { hydrate, order, limit })`：

1. 先按事件优先合并、按 owner/身份去重；
2. **先取出与 D 相同的预算集合**；
3. `events-first` 直接返回该集合；`ranked-first` 只对这个集合按 `ranked` 排名排序，事件-only 命中排在 ranked 证据之后。

早期版本先按 ranked 选 22 条再补事件，导致 `eventHits=0`、证据集合与 D 不同；已改为“先取 D 集合，再排序”，并用单测锁定两种顺序成员完全一致。

`bench/locomo-qa.mjs` 新增 `--event-order events-first|ranked-first`，默认 `events-first`，报告写入 `eventOrder`。`bench/compare-qa.mjs` 按 `index` + `question` 配对多个 run，输出 accuracy/MRR/gold@3/分类 McNemar 与 token/延迟。

### 2. 产品侧单排序

`lib/tool-definitions.mjs` 的 `mergeHybridHits` 改为：

- 先按事件优先 `merged.slice(offset, offset+limit)` 选出与 4.9.4 相同的成员；
- 再只对这个窗口按 `citationRank` 升序排序；
- `hits` 与 `citationOrder` 的顺序一致；`citationRank` 仍是完整候选集的 1-based 排名。

关键边界：**不能先对完整候选集排序再分页/截断**，否则会改变成员集合，4.9.6 的 E 与 D 就不再是同一批证据。产品实现保留“先选预算、再排序”。

### 3. 契约变化

`memory_search(mode:"hybrid")`：

- `hits`：事件优先合并出 4.9.4 的预算成员，然后按 ranked 排名排序；事件 owner 继承 ranked 排名，事件-only 命中后置。
- `citationRank`：完整候选集的 1-based 排名，语义不变。
- `citationOrder`：当前窗口按 `citationRank` 升序的 key 列表；现在与 `hits` 的 key 顺序一致。
- `eventHits` / `hydratedEventHits`：仍统计窗口内事件命中，不因排序改变。

## 方法与证据

### LLM 500 题

- 数据：`bench/data/locomo10.json`，SHA-256 `79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4`；10 会话、5,882 turns。
- 样本：`--limit 815 --seed 42 --only-categories 1,3,4`，过滤后 500 题：cat1 116 / cat3 38 / cat4 346。
- 生成/判分：`gpt-6.2-sol`，temperature 0，prompt v1，ctx 2，turn，并发 6，单轮配对。
- E 参数：`--k 10 --event-arm events+ranked --event-k 12 --event-order ranked-first --hydrate-events --answer-k 22 --generator llm --judge llm`。
- 证据：`docs/evidence/qa-cat134-4.9.6-e-llm.json`；聚合对照 `docs/evidence/4.9.6-ranked-first.json`、`docs/evidence/4.9.6-e-vs-d.json`。

### 确定性检索对照

E 与 D 使用同一批 500 题，E 只改 `--event-order ranked-first`：

| 指标 | D | E |
|---|---:|---:|
| accuracy（extractive） | 0.1040 | 0.1020 |
| evidenceRecall | 0.6146 | 0.6146 |
| MRR | 0.1999 | **0.2554** |
| gold@3 | 0.270 | **0.316** |
| eventHits | 11.856 | 11.856 |
| p50 | 约 177ms | 177.6ms |

确定性 accuracy 差异仅 1 题，不能当答案结论；MRR/gold@3 证明排序本身把 gold 拉回接近 B 的位置。证据：`docs/evidence/qa-cat134-4.9.6-e-retrieval.json`。

### 产品探针

`bench/hybrid-citation.mjs` 在同一批 500 题逐题调用产品 `memory_search(mode:"hybrid", limit:22)`：

| 指标 | 4.9.5 `hits`（事件优先） | 4.9.6 `hits`（ranked-first） |
|---|---:|---:|
| MRR | 0.1972 | **0.2198** |
| gold@1 | 0.080 | 0.092 |
| gold@3 | 0.270 | **0.284** |
| evidenceRecall | 0.5829 | 0.5829 |
| 平均事件命中 | 11.856 | 11.856 |

`hits` 与 `citationRank` 排序差值均为 0，`citationOrderMismatches: 0`。产品探针的 MRR 低于 harness E 的 `0.2579`，因为产品 hybrid 的事件池/召回参数与 harness 的 `--event-k 12` 不完全相同；两个口径不混报。证据：`docs/evidence/4.9.6-citation-order.json`。

## 验证

- `npm test`：**645/645 通过**，0 fail / 0 cancelled / 0 skipped，`duration_ms 117611.2612`。新增 `mergeEventRankedHits switches primary order without changing membership`；产品测试改为验证 `hits` 与 `citationOrder` 同序、分页保留事件优先成员。
- 定向测试：`test/event-index.test.mjs` + `test/locomo-qa.test.mjs` 33/33 通过。
- `bench/compare-qa.mjs` 回放 4.9.4 B/D：accuracy `0.5400 / 0.5860`、MRR `0.2562 / 0.1999`、McNemar `p=0.011673`，与 4.9.4 报告一致。
- 产品探针：500 题，`citationOrderMismatches: 0`，`hits`/citation 指标完全一致。
- `npm run check`：见发版记录；schema 仍 23，未改事件抽取、未改生成 prompt、未改生产库。

## 复现

```powershell
$Repo = 'D:\xiangmu\全息记忆'
$Node = 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe'
$env:PATH = 'C:\Program Files\Git\cmd;C:\Windows\System32;' + $env:PATH
Set-Location $Repo

# 确定性 E（只换序，不调 LLM）
& $Node 'bench\locomo-qa.mjs' --limit 815 --seed 42 --only-categories 1,3,4 `
  --k 10 --event-arm events+ranked --event-k 12 --event-order ranked-first `
  --hydrate-events --answer-k 22 --generator extractive --judge rule `
  --concurrency 1 --checkpoint 50 `
  --out 'docs\evidence\qa-cat134-4.9.6-e-retrieval.json'

# LLM E（需要端点/key，不要把 key 写进仓库）
& $Node 'bench\locomo-qa.mjs' --limit 815 --seed 42 --only-categories 1,3,4 `
  --k 10 --event-arm events+ranked --event-k 12 --event-order ranked-first `
  --hydrate-events --answer-k 22 --generator llm --judge llm `
  --prompt v1 --ctx 2 --granularity turn --concurrency 6 --checkpoint 25 `
  --out 'docs\evidence\qa-cat134-4.9.6-e-llm.json'

# 三臂聚合
& $Node 'bench\compare-qa.mjs' `
  --reference 'B=docs/evidence/qa-cat134-4.9.4-b-llm.json' `
  --arm 'D=docs/evidence/qa-cat134-4.9.4-d-llm.json' `
  --arm 'E=docs/evidence/qa-cat134-4.9.6-e-llm.json' `
  --out 'docs/evidence/4.9.6-ranked-first.json'

# 产品 500 题探针
& $Node 'bench\hybrid-citation.mjs' --limit 815 --seed 42 --only-categories 1,3,4 `
  --out 'docs\evidence\4.9.6-citation-order.json'
```

## 取舍与风险

- **采纳 ranked-first 的理由**：E 的 accuracy 点估计 `+0.8pp` 虽不显著，但没有回归；E vs B `+5.4pp` 显著，cat4 `+7.2pp` 显著；MRR/gold@3 回到 B 水平。把答案和引用统一到一个排序，避免 4.9.5 的双契约继续分叉。
- **不宣称 E 显著优于 D**：`p=0.4807`，只能说“不劣于 D，且展示指标更好”。cat1 点估计 `-0.86pp`、cat3 持平，均在噪声范围。
- **产品探针不是 LLM 结果**：产品 hybrid 的召回参数与 harness 不同，产品 MRR `0.2198` 不能写成 `0.2579`；`0.2579` 只属于 harness E 的 500 题 LLM 运行。
- **分页语义**：`hits` 仍先按事件优先取当前页成员，再在页内按 ranked 排序；这样不会因为排序改变分页成员。若未来要“全库 ranked 分页”，必须另开契约，不能直接改这里。
- **未打 tag / Release**：本机按 `main` 安装；`releaseSignatureVerified:false`、`manifestHashMatched:false` 沿用 4.9.5 的按分支安装方式。

## 发版

- 版本：**4.9.6**；schema 仍为 23。
- 代码：`lib/tool-definitions.mjs`、`bench/locomo-lib.mjs`、`bench/locomo-qa.mjs`、`bench/compare-qa.mjs`、`bench/hybrid-citation.mjs`、`test/event-index.test.mjs`、`test/locomo-qa.test.mjs`。
- 文档：`README.md`、`bench/README.md`、`docs/BENCHMARKS.md`、`docs/CHANGELOG.md`、`docs/DESIGN.md`、`docs/REFERENCE.md`、`docs/UPDATES.md`、本报告与发版汇总。
- 提交、运行态与云主机同步见 `docs/全息记忆-4.9.6-发版汇总-2026-12-01.md`。
