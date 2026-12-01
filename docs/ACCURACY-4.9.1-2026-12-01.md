# 4.9.1 准确率补测：事件定位必须回填原文（2026-12-01）

## 一、结论

1. **事件摘要直接作答不能提高准确率**：C 臂（12 条事件摘要 + 10 条原文，共 22 条）多数票 **0.5981**，B 臂（22 条纯原文）**0.5919**，只高 0.6pt，McNemar `p=0.8776`，不显著。
2. **事件定位 + 原文回填可以显著提高准确率**：D 臂（12 条事件命中回填 owner 原文 + ranked 补足，总预算 22 条）多数票 **0.6760**，比 B 高 **8.4pt**（`p=0.0001`），比 C 高 **7.8pt**（`p=0.0001`）。
3. **D 与 B 的 token 成本基本相同**：D 三次共 11.22M tokens，B 11.22M，C 10.96M；准确率提升不是靠增加上下文预算换来的。
4. **事件层的正确定位是“引路人”，不是“证人”**：事件命中负责定位来源，回答必须使用 owner 原文；直接把 `participant: what` 摘要喂给模型会丢细节。

## 二、协议

- 数据：LoCoMo `locomo10.json`，cat2 全部 **321** 题。
- 生成与判分：`gpt-6.2-sol` 同模型，temperature 0，prompt v1。
- 每臂 3 次独立运行；逐题多数票（≥2/3）作为最终判定；Wilson 95% CI。
- 答案预算统一为 **22 条候选**：
  - B：`--k 22 --event-arm off --answer-k 0`
  - C：`--k 10 --event-arm events+ranked --event-k 12 --answer-k 0`
  - D：`--k 10 --event-arm events+ranked --event-k 12 --hydrate-events --answer-k 22`
- D 显式 `--answer-k 22`，是因为 `--hydrate-events` 会用 22 条 ranked 补足去重后的 owner 命中；显式 cap 防止回填后超过 22 条预算。实际 `promptHitCount` 均值为 **21.93**，与 B/C 同预算。
- 端点：`https://astu.online/v1`；模型：`gpt-6.2-sol`。密钥只从环境变量读取，不写入仓库。

## 三、结果

| 臂 | 单次准确率（3 次） | 均值 | 多数票 | 95% CI | when 子集（246 题） | evidenceRecall | tokens/次 |
|---|---|---:|---:|---|---:|---:|---:|
| B 原文 k=22 | 0.5888 / 0.5919 / 0.5888 | 0.5898 | **0.5919** | 0.5374–0.6443 | 0.6829 | 0.6168 | 3.74M |
| C 事件摘要+原文 22 | 0.5794 / 0.6044 / 0.5981 | 0.5940 | 0.5981 | 0.5436–0.6503 | 0.6667 | 0.6638 | 3.65M |
| D 事件定位+原文回填 22 | 0.6760 / 0.6791 / 0.6791 | 0.6781 | **0.6760** | **0.6230–0.7249** | **0.7561** | **0.6773** | 3.74M |

配对检验（多数票标签，精确 McNemar）：

| 对比 | 仅左对 | 仅右对 | p |
|---|---:|---:|---:|
| B vs C | 20 | 22 | 0.8776 |
| B vs D | 11 | 38 | **0.0001** |
| C vs D | 7 | 32 | **0.0001** |

D 相对 B：38 题由错变对，11 题由对变错，净增 27 题（+8.4pt）。D 相对 C：32 题由错变对，7 题由对变错，净增 25 题（+7.8pt）。

## 四、解释

- C 的 evidenceRecall（0.6638）高于 B（0.6168），说明事件索引确实把正确来源找出来了；但 C 喂给模型的是短摘要，缺少原话里的时间、顺序、限定词，所以答对率没有跟上。
- D 保留事件命中的 owner 原文，同时用 ranked 补足预算，等于“事件负责定位、原文负责作证”。这时 evidenceRecall 和答案细节都保留，准确率才出现显著跃升。
- when 子集最能说明问题：D 0.7561，比 B 0.6829 高 7.3pt，比 C 0.6667 高 8.9pt；相对时间、日期、先后顺序题需要原句，而不是事件摘要。
- C 之前被描述为“省一半 token”，在 4.9.1 修正后的完整链路上不成立：固定 prompt/判切开销占主导，C 只比 B 少约 2.3% token。**不能以省 token 为理由默认开启事件摘要臂。**

## 五、产品判断

1. **事件层值得保留，但默认接法必须是 `hydrate`**：先事件定位，再回填 owner 原文；只给事件摘要把答案质量拉回基线附近，不值得默认启用。
2. **D 是 bench 臂，不是线上默认**：`memory_search(mode="events", hydrate=true)` 已具备回填能力，但线上默认仍应保持关闭，等产品层把“事件定位 → 原文作答”接完并通过交互验收后再切换。
3. **候选预算仍是硬约束**：D 与 B 都是 22 条；若把 D 的回填结果无限放大，token 和噪声都会上升。22 条是当前可复现的基线预算。
4. **下一步优先级**：把 D 接进实际回答链，验证真实对话（不只是 cat2）的延迟、token 和答案引用；再决定是否把 `hydrate` 作为事件模式的默认行为。

## 六、边界

- 只测 cat2（时间/计数/顺序题为主），不能外推到 cat1/cat3/cat4。
- 生成与判分同模型，存在自偏好；但 B/C/D 使用同一判分器，相对比较仍成立。
- 事件抽取仍是规则式，中文长名/复姓、`we/us` 无显式姓名等边界未解。
- 端点出现过 502；评测脚本已把 `withRetry` 默认尝试次数从 3 提到 6，D3 最终以并发 3 完成。502 是网关错误，不计入答案错误。
- 本轮没有打 tag、没有创建 GitHub Release；这是 4.9.1 的补测证据，不改变版本号。

## 七、复现

```powershell
$Repo = 'D:\xiangmu\全息记忆'
$Node = 'C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-6\node.exe'
$env:OMNI_QA_API_KEY = '<key>'
$env:OMNI_QA_BASE_URL = 'https://astu.online/v1'
$env:OMNI_QA_MODEL = 'gpt-6.2-sol'
$env:OMNI_QA_JUDGE_MODEL = 'gpt-6.2-sol'

# B
& $Node "$Repo\bench\locomo-qa.mjs" --only-categories 2 --limit 5000 --seed 42 `
  --concurrency 6 --generator llm --judge llm --k 22 --event-arm off `
  --answer-k 0 --out "$Repo\docs\evidence\qa-cat2-4.9.1-b-r1.json"

# C
& $Node "$Repo\bench\locomo-qa.mjs" --only-categories 2 --limit 5000 --seed 42 `
  --concurrency 6 --generator llm --judge llm --k 10 --event-arm events+ranked `
  --event-k 12 --answer-k 0 --out "$Repo\docs\evidence\qa-cat2-4.9.1-c-r1.json"

# D
& $Node "$Repo\bench\locomo-qa.mjs" --only-categories 2 --limit 5000 --seed 42 `
  --concurrency 6 --generator llm --judge llm --k 10 --event-arm events+ranked `
  --event-k 12 --hydrate-events --answer-k 22 `
  --out "$Repo\docs\evidence\qa-cat2-4.9.1-d-r1.json"

# 多数票与 McNemar
& $Node "$Repo\bench\qa-majority.mjs" --dir "$Repo\docs\evidence" `
  --prefix qa-cat2-4.9.1 --arms b,c,d --runs 3 `
  --out "$Repo\docs\evidence\qa-cat2-4.9.1-majority.json"
```

证据：`docs/evidence/qa-cat2-4.9.1-{b,c,d}-r{1,2,3}.json`、`qa-cat2-4.9.1-majority.json`。
