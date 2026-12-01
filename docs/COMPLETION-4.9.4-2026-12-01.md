# 4.9.4 完成报告：hybrid 在 cat1/cat3/cat4 的答案级泛化验收（2026-12-01）

## 结论

4.9.2 产品化的 `memory_search(mode:"hybrid")`（事件定位 + owner 原文回填）不只在 cat2 有效。同一批 500 题、同预算 22 条、同一 `gpt-6.2-sol` 生成与判分下：

| 指标 | B 纯原文 | D/hybrid | 差值 |
|---|---:|---:|---:|
| accuracy | 0.5400 | **0.5860** | **+0.0460**（95% CI +0.0118～+0.0802） |
| token F1 | 0.4869 | 0.5219 | +0.0350 |
| evidenceRecall | 0.6166 | 0.6146 | -0.0020 |
| MRR | 0.2562 | 0.1999 | -0.0563 |
| gold@3 | 0.318 | 0.270 | -0.048 |
| 平均事件命中（已回填） | 0 | 11.856 | — |
| 单题延迟 p50 / p95 | 7.85s / 17.23s | 8.10s / 12.60s | +0.25s / -4.63s |
| token 总量 | 5,797,298 | 5,822,880 | +25,582（+0.44%） |
| 调用次数 | 1,000 | 1,000 | — |
| 墙钟 | 774.8s | 732.7s | -42.1s |

配对 McNemar：B 独对 27 题、D 独对 50 题、同对 423 题，**p=0.0117**。按 95% CI，D 的真实增益下界约 +1.2pp，上界约 +8.0pp。

验收门槛按 4.9.4 计划执行：

- **cat4 不劣于 B，且显著更好**：0.6734 → 0.7312，`p=0.0105`。
- **cat3 不劣于 B**：0.3158 → 0.3684，方向为正；但只有 38 题，`p=0.6875`，不能宣称显著。
- **cat1 仍低，只记录不硬调**：0.2155 → 0.2241，`p=1.0`，没有可检测变化。

## 方法与样本

- 数据：LoCoMo `bench/data/locomo10.json`，SHA-256 `79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4`；10 个会话、5,882 turns。
- 抽样：`--limit 815 --seed 42 --only-categories 1,3,4`。`--only-categories` 目前在 `subsetQuestions()` 之后过滤，所以先抽 815 再过滤，实得 **500 题**：cat1 116、cat3 38、cat4 346。这个口径已写进 `bench/README.md`，避免下次误用 `--limit 500` 只拿到约 306 题。
- 语料：turn 粒度、`--ctx 2`、`--granularity turn`。
- B：`--k 22 --event-arm off --answer-k 0`，22 条纯原文全部进 prompt。
- D：`--k 10 --event-arm events+ranked --event-k 12 --hydrate-events --answer-k 22`，事件命中先定位，owner 原文回填，ranked 补足到 22 条。
- 生成与判分：`--generator llm --judge llm`，`gpt-6.2-sol`，temperature 0，`--prompt v1`，`--concurrency 6`。
- 端点：`https://astu.online/v1`。密钥由本机既有供应商配置注入环境变量，未写入仓库、日志或证据文件。
- 单轮 500 题配对对照；没有做 4.9.1 那种三次多数票。4.9.1 的 B/C/D 差异更小，所以用了三次；本轮效应更大，先以单轮 + 配对检验给出第一份泛化结论。

## 分类型

| 类别 | n | B | D | Δ | McNemar p |
|---|---:|---:|---:|---:|---:|
| cat1 单跳 | 116 | 0.2155 | 0.2241 | +0.0086 | 1.0 |
| cat3 多跳 | 38 | 0.3158 | 0.3684 | +0.0526 | 0.6875 |
| cat4 开放域 | 346 | 0.6734 | 0.7312 | +0.0578 | 0.0105 |
| 合计 | 500 | 0.5400 | 0.5860 | +0.0460 | 0.0117 |

cat1 的 evidenceRecall 只有 0.2354（B）/ 0.2404（D），accuracy 0.22 左右，瓶颈更像“单跳事实没被检索到或没被 prompt 用上”，不是 hybrid 独有的退化；本轮不在 cat1 上调参。cat3 的 38 题里 D 独对 4 题、B 独对 2 题，方向为正但样本不足以做显著性结论。cat4 是本次增益的主要来源。

## 证据、引用与排序

- `evidenceRecall` 基本持平（0.6166 → 0.6146），说明 hybrid 没有把 gold 证据整体挤出预算。
- 但 `MRR`（0.2562 → 0.1999）和 `gold@3`（0.318 → 0.270）下降：事件命中排在前面，会把 gold 的展示排名压低。D 的答案准确率提升不能解释成“引用更靠前”。
- 当前评分只测“gold source 是否出现在检索结果”，**没有测生成答案里的显式引用**；`llmAnswer*` 也没有要求模型输出引用。因此本报告不宣称“引用正确率提升”，只报告证据召回与 gold 排名。
- 事件回填覆盖：500 题中 498 题有事件命中；这 498 题的所有事件命中都 `hydrated=true`，且 `hits` 中无 `null` source，owner 原文与 source 都拿到了。
- 结论：**答案层可以继续用 hybrid；展示/引用层不要把事件命中默认当成“最相关引用”**。若要改 UI 或引用排序，单开 4.9.5，不与本轮答案准确率混在一起。

## 成本与延迟

- token：B `5,797,298`，D `5,822,880`，D 多 `25,582`（+0.44%）。两边都是 1,000 次调用（500 题 × 生成 + 判分）。
- 单题端到端延迟（含生成 + 判分，不含排队；并发 6）：B p50 `7,846.9ms`、p95 `17,227.4ms`；D p50 `8,096.4ms`、p95 `12,598.6ms`。
- 墙钟：B `774.8s`、D `732.7s`。D 的 p95 和墙钟更低，但这是同一端点、同一时段的观测值，不能当成生产 SLA；D 跑测中出现 1 次 502，重试后完成，B 无重试。
- 成本口径：该端点的系统提示固定开销较大，单次调用约 5.4k prompt token（含缓存命中），所以 500 题总 token 约 5.8M；这不是 LoCoMo 语料本身的 token 量。

## 统计口径与边界

- **单轮**：没有三次多数票；`p=0.0117` 是单轮配对 McNemar 的结果，不是跨轮稳定性结论。
- **同模型判分**：生成与判分都是 `gpt-6.2-sol`，存在自偏好；B/D 用同一判分器，相对比较仍成立，但不能等价于官方 LoCoMo judge。
- **cat3 样本小**：38 题，2 题反转就能改变方向；只能说不劣于 B，不能宣称显著提升。
- **cat1 仍低**：0.22 左右，低于 cat2 的 4.9.1 基线；本轮只记录，不为了数字硬调 prompt 或预算。
- **引用未测**：答案里没有强制引用，`evidenceRecall/MRR/goldAt` 是检索证据指标，不是生成引用正确率。
- **延迟非生产**：并发 6、端点共享、含判分；真实单用户对话的检索 + 生成延迟要另测。
- 未改产品检索/生成代码；4.9.4 是验收与 harness 可观测性版本，schema 仍为 23。

## 复现

```powershell
$Repo = 'D:\xiangmu\全息记忆'
$Node = 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe'
$env:OMNI_QA_API_KEY = '<key>'
$env:OMNI_QA_BASE_URL = 'https://astu.online/v1'
$env:OMNI_QA_MODEL = 'gpt-6.2-sol'
$env:OMNI_QA_JUDGE_MODEL = 'gpt-6.2-sol'

# B 纯原文 k=22
& $Node "$Repo\bench\locomo-qa.mjs" --limit 815 --seed 42 --only-categories 1,3,4 `
  --granularity turn --ctx 2 --concurrency 6 --prompt v1 `
  --generator llm --judge llm --k 22 --event-arm off --answer-k 0 `
  --checkpoint 50 --out "$Repo\docs\evidence\qa-cat134-4.9.4-b-llm.json"

# D/hybrid：事件定位 12 + 原文回填 + ranked 补足，答案预算 22
& $Node "$Repo\bench\locomo-qa.mjs" --limit 815 --seed 42 --only-categories 1,3,4 `
  --granularity turn --ctx 2 --concurrency 6 --prompt v1 `
  --generator llm --judge llm --k 10 --event-arm events+ranked --event-k 12 `
  --hydrate-events --answer-k 22 --checkpoint 50 `
  --out "$Repo\docs\evidence\qa-cat134-4.9.4-d-llm.json"
```

确定性检索层（无 key 的 sanity，不是答案准确率）：

```powershell
& $Node "$Repo\bench\locomo-qa.mjs" --limit 815 --seed 42 --only-categories 1,3,4 `
  --granularity turn --ctx 2 --concurrency 1 --generator extractive --judge rule `
  --k 22 --event-arm off --answer-k 0 `
  --out "$Repo\docs\evidence\qa-cat134-4.9.4-b-retrieval.json"

& $Node "$Repo\bench\locomo-qa.mjs" --limit 815 --seed 42 --only-categories 1,3,4 `
  --granularity turn --ctx 2 --concurrency 1 --generator extractive --judge rule `
  --k 10 --event-arm events+ranked --event-k 12 --hydrate-events --answer-k 22 `
  --out "$Repo\docs\evidence\qa-cat134-4.9.4-d-retrieval.json"
```

证据：`docs/evidence/qa-cat134-4.9.4-{b,d}-llm.json`、`qa-cat134-4.9.4-{b,d}-retrieval.json`、`4.9.4-generalization.json`。

## 发布状态

- 版本：**4.9.4**；schema 仍为 23。
- 测试与门禁：`npm test` **643/643 通过**（0 fail / 0 cancelled / 0 skipped，`duration_ms 119647.7492`）；`npm run check` exit 0（文档一致、语法 86 文件、客户端 3 槽位、语义资产 11 文件、检索门 session recall@10 `0.7418` / nDCG `0.5698` / turn recall@10 `0.5218`）。
- 未打 tag/Release；本机按 main 安装。
- 本机 7788 已重启到 v4.9.4：`/health` 返回 `ok:true`、`version:"4.9.4"`、`tools:30`、`project:"proj:全息记忆#30534c"`；`omni doctor` 0 错误 0 警告，schema 23、2349 notes / 60 facts。
