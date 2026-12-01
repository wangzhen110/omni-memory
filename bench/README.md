# bench/ 复现说明

本目录所有数字都来自本机、单进程、本地 SQLite，没有网络调用（除数据集下载）。报告口径以 `docs/BENCHMARKS.md` 为准，本文件只写怎么跑。

## 0. 先取数据

```
node bench/fetch-public.mjs
```

数据集落到 `bench/data/locomo10.json`，2,805,274B，SHA-256 `79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4`。该文件不入库（`bench/data/.gitignore`），缺数据时检索闸门会打印 `SKIP`。

## 1. 检索层（public-retrieval.mjs）

session 粒度（整段对话拼块，默认）：

```
node bench/public-retrieval.mjs --granularity session --k 10
```

turn 粒度（一条 dialogue 一条笔记），发布口径是「±2 上下文拼接 + 同源家族重排」：

```
node bench/public-retrieval.mjs --granularity turn --ctx 2 --expand --k 10
```

- `--ctx N`（turn 粒度，0–2）：写入时把前后各 N 轮拼进该条笔记正文，`source` 仍是 `locomo:<sample>:<dia_id>`，证据单位不变。
- `--expand`：查询侧把同一 `source` 家族的已命中行向家族最高分抬升（强度默认 0.3，`OMNI_SEARCH_EXPAND_BOOST` 可调），只重排、不新增行。
- `--limit N`：固定 seed 分层子集（`test/locomo-lib` 里实现），同一 N 每次抽同一批题；全量不加 `--limit`。
- `--semantic`：额外加载本地语义模型并重建向量；短对话语料上会拖慢且不涨分，默认关。
- `--dump out.json`：逐题落「问题 / 证据 / 实际前 10 命中」，用于归因。
- 标准输出是一份 JSON（含 `dataSha256`、`byCategory`、`elapsedMs`、`capturedAt`），直接重定向即可归档。

已知对照（全量 1,982 题，本机）：session 0.7279 / 0.7735 / nDCG 0.5616；turn（`--ctx 2 --expand`）0.5124 / 0.5484 / nDCG 0.2930；裸 turn 只加功能词剔除 0.4081。跨版本比较必须同机同命令，子集数字不能当发布口径。

## 2. 检索回归闸门

```
node scripts/check-retrieval-gate.mjs
```

已接入 `npm run check`。它跑固定 seed 500 题分层子集，阈值写在 `scripts/retrieval-gate-lib.mjs`：session recall@10 ≥ 0.70、session nDCG@10 ≥ 0.55、turn recall@10 ≥ 0.40，任一低于阈值即 exit 1。turn 不设 nDCG 闸（口径不同）。

临时跳过（例如机器太慢）：`OMNI_RETRIEVAL_GATE_OFF=1 npm run check`，输出里会写 `SKIP`；不要用它代替真实回归。

## 3. 答题层（locomo-qa.mjs）

确定性路径（默认，无网络）：

```
node bench/locomo-qa.mjs --limit 500 --seed 42 --out docs/evidence/locomo-qa-4.7.0.json
```

- 生成：`--generator extractive`，从 top-k 命中里按题型取片段（when → 日期、how many → 数字，其余取最贴句），不调模型。
- 判分：`--judge rule`，逐字包含 → 词元包含 → 词元 F1 ≥ 0.6。
- 固定 seed 500 题：`--seed 42`、按 category 分层，`subset.sampling` 写进 JSON。
- 输出含 `metrics`、`byCategory`、`excluded`（category 5 对抗题不参与 accuracy，因为规则判分无法判“拒答”）、`tokenAccounting`、`failures`（前 30 个失败样例）；`metrics` 还含 `latencyMs.p50/p95/mean`、`mrr`、`goldAt1`、`goldAt3`，每条 record 带 `latencyMs`。

LLM 路径（需要 OpenAI 兼容端点）：

```
set OMNI_QA_API_KEY=...
set OMNI_QA_BASE_URL=https://api.openai.com/v1      # 可选
set OMNI_QA_MODEL=gpt-4o-mini                        # 可选
set OMNI_QA_JUDGE_MODEL=gpt-4o-mini                  # 可选
node bench/locomo-qa.mjs --limit 500 --seed 42 --generator llm --judge llm --out docs/evidence/locomo-qa-4.7.0.json
```

没有 key 时脚本直接报错，不会静默退回规则判分。token 账写在 `tokenAccounting`（`prompt/completion/total/calls`）。

长跑与断点（4.7.1）：
- 每次调用 3 次指数退避重试（1s → 2s → 4s），只重试网络错误与 408/425/429/5xx；403 余额不足、401 key 错误这类不重试，直接报错退出，避免白烧额度。
- `--checkpoint N`（默认 50）每 N 题落一次中间 JSON（`partial: true`）；进程被杀或端点抖动后加 `--resume` 重跑同一条命令即可从上次断点续跑，已答的题不会重复计费。注意：续跑只认“最后一次 checkpoint 写下的 partial 文件”，完整报告不含 `records`，所以跑完之后的 `--resume` 等同重跑。
- 开跑前先用一次 `max_tokens: 3` 的最小请求探活并确认余额，比跑到第 480 题被 403 打断便宜得多。
- 同端点 temperature 0 复跑仍有小幅波动（生成模型非严格确定性），所以 LLM accuracy 只报整轮结果并标注模型与日期，不做逐位对比。

**候选宽度与提示词（4.7.2）**：

- 答题层的 accuracy 几乎等于“证据捞全率”。同一 500 题子集上零成本量过：k=10 捞全 46%、k=20 55.6%、k=30 59.7%，而 k=10 的 accuracy 是 0.4419。所以提分的第一步是把 `--k` 加上去。
- `--prompt v2`：v1 允许模型答“未知”，而“未知”在 LoCoMo 里永远判错；v2 禁止未知、要求先想两句再在最后一行给具体答案。取答案的逻辑独立在 `pickFinalAnswer`，可单测。
- 两者叠加：0.4419 → **0.6615**，代价是 500 题 token 3.16M → 4.61M、墙钟 41 → 77 分钟。
- `bench/fusion-probe.mjs` 是零 token 的多查询融合探针。实测**无效**（cut=10 捞全 179 → 179），留着是为了下次别再重复这条路。

**候选深度 k=60（4.7.3）**：

- `memory_search` 单次 `limit` 上限 30、候选池上限 60，但支持 `offset`。所以想要深于 30 的候选，正确做法是**分页**（30 + 30），不是要 `limit: 60`（会直接抛 `limit must be a number between 1 and 30`）。`bench/locomo-lib.mjs` 的 `searchPaged` 就干这件事，并顺手去重。
- 实测收益：整体 accuracy 0.6615 → **0.6848**，证据覆盖率 0.6486 → 0.7309，四类全部上涨。纯检索侧（零 token）同向：整体 recall 0.6747 → 0.7564，多跳 0.2957 → 0.3990、零命中题 33 → 23。
- 成本：12.3k token/题（4.61M → 6.16M / 500 题）。
- **不算有效的三个开关**（保留但默认关闭，用于以后复测，不要当成解法）：`--decompose`（模型拆 2 条额外查询再合并，多跳 0.2817 → 0.3099 但覆盖率没动）、`--prompt v3`（聚合式列表提示词，0.2535，判等器惩罚多余内容）、`--granularity session`（整段会话当一条记忆，0.2817，长会话被切碎）。
- `--snippet N`（默认 420 字符）：给 session 粒度或长文档留的口子，turn 粒度按默认值即可。

**cat1/3/4 泛化（4.9.4）**：

- `--only-categories` 目前在 `subsetQuestions()` 之后过滤，所以 `--limit 500 --only-categories 1,3,4` 只有约 306 题。要得到 500 题，用 `--limit 815 --only-categories 1,3,4`，实得 cat1 116 / cat3 38 / cat4 346。
- 同一 500 题、同预算 22：B `--k 22 --event-arm off --answer-k 0`；D `--k 10 --event-arm events+ranked --event-k 12 --hydrate-events --answer-k 22`；`--generator llm --judge llm`、`gpt-6.2-sol`、temperature 0、`--prompt v1`、`--ctx 2`、`--granularity turn`、`--concurrency 6`。
- 结果：B accuracy `0.5400`，D `0.5860`（+4.6pp，McNemar `p=0.0117`）；cat4 `0.6734 → 0.7312`（`p=0.0105`），cat3 n=38 `0.3158 → 0.3684`（`p=0.6875`），cat1 `0.2155 → 0.2241`（`p=1.0`）。
- 证据排序：evidenceRecall 基本持平（`0.6166 → 0.6146`），但 MRR `0.2562 → 0.1999`、gold@3 `0.318 → 0.270` 下降；事件命中前置会压低 gold 排名。引用/展示排序要单独立项，不与答案准确率混报。
- 成本：token `5,797,298 → 5,822,880`（+0.44%），单题 p50 `7.85s → 8.10s`、p95 `17.23s → 12.60s`（并发 6，含判分；非生产 SLA）。
- 单轮结果，未做三次多数票；证据 `docs/COMPLETION-4.9.4-2026-12-01.md`、`docs/evidence/4.9.4-generalization.json`。

**hybrid 引用排序（4.9.5）**：

- 脚本：`node bench/hybrid-citation.mjs --limit 815 --seed 42 --only-categories 1,3,4 --out docs/evidence/4.9.5-citation-order.json`。与 4.9.4 同一批 500 题，逐题调用产品 `memory_search(mode:"hybrid", limit:22)`，**不调 LLM**。
- 比较同一响应内的 `hits` 顺序（事件优先，答案模型用）与 `citationRank` 顺序（展示/引用用）。`hits` MRR `0.1972`、gold@3 `0.270`；`citationRank` MRR `0.2183`、gold@3 `0.282`；evidenceRecall 持平 `0.5829`；`citationOrder` 与排序 500/500 一致。
- 这是展示契约的确定性收益，不是答案准确率变更；答案侧仍用 4.9.4 的 `hits` 结论。证据：`docs/COMPLETION-4.9.5-2026-12-01.md`、`docs/evidence/4.9.5-citation-order.json`。

**ranked-first 答案臂（4.9.6）**：

- E 与 D 取同一批 500 题、同一 22 条证据成员，只加 `--event-order ranked-first`：`--k 10 --event-arm events+ranked --event-k 12 --event-order ranked-first --hydrate-events --answer-k 22`。默认仍是 `events-first`，旧命令可复现 4.9.4。
- `mergeEventRankedHits()` 先按事件优先取预算集合，再只对该集合按 ranked 排序；单测 `mergeEventRankedHits switches primary order without changing membership` 锁定成员一致。
- 结果：E accuracy `0.5940`（D `0.5860`，`p=0.4807`；B `0.5400`，`p=0.0028`）；MRR `0.1999 → 0.2579`、gold@3 `0.270 → 0.324`、eventHits 11.856；cat4 `0.6734 → 0.7457`（`p=0.001016`）。
- 多臂聚合：`node bench/compare-qa.mjs --reference B=... --arm D=... --arm E=... --out ...`，按 `index` + `question` 配对；回放 B/D 与 4.9.4 的 McNemar 一致。证据：`docs/evidence/4.9.6-ranked-first.json`、`docs/COMPLETION-4.9.6-2026-12-01.md`。
- 产品探针改跑 4.9.6 排序后 `hits` MRR `0.2198`、gold@3 `0.284`、`citationOrderMismatches: 0`；产品召回参数与 harness 不同，不能把产品 `0.2198` 写成 harness `0.2579`。

**不许把确定性基线和 mem0 的 92.5 比**：前者是“答案能否从检索片段逐字取出”的下限，后者是生成 + judge 的答题准确率，数据集子集、检索预算、判分器都不同。本仓库的 LLM 路径用的是自定义“YES/NO 判等”judge，不是官方 LoCoMo 判分器，同一句话在论文表里也不可比。

## 4. 成本

- 检索层全量 turn：约 4.8 分钟（±2 上下文后正文变长）；session 约 37 秒；500 题子集约 70–85 秒。
- 答题层 LLM：500 题实测 **6.16M token（12,322/题，约 52 分钟，887 次调用）**；按同单价外推 1,982 题约 2,440 万 token。开跑前留 20% 余量，端点抖动或余额不足都会让整轮停在半路。k=30 时 4.61M / 77 分钟、k=10 时 3.16M / 41 分钟（墙钟随端点快慢波动，token 才是可控成本）。

## 5. 其它脚本

`bench.mjs`（本机吞吐）、`golden.mjs`（中文金标 24 题）、`scale.mjs`（规模/延迟）、`quality.mjs`（120 条确定性质量用例）、`release.mjs`（发版前汇总）、`migrate.mjs`（旧库迁移）。
