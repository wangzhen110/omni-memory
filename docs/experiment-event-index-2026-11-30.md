# 事件层实测（2026-11-30）

> 对应 4.9.0 / schema 22。问题：把对话拆成 `(谁, 做了什么, 何时, 何地)` 之后，LoCoMo 时间题（cat2）的准确率能不能涨。
> 结论先说：**事件层作为“索引”成立，作为“检索器”不成立；准确率没有可归因的提升，瓶颈是取数精度与答案校验，不是日期格式。**

## 一、抽取覆盖（确定性，可复现）

`conv-26`，turn 粒度 + 上下文窗口 2，419 轮：

| 指标 | 数值 |
| --- | --- |
| 事件条数 | 419（每轮一条） |
| 带日期 | 419（100%） |
| 带参与人 | 419（100%） |
| `when_kind=absolute` | 256（61.1%） |
| `when_kind=relative` | 163（38.9%） |
| 类型分布 | state_change 155 / action 144 / plan 62 / social 36 / routine 22 |

抽取器不调模型，写入时执行，`npm run memory:events` 可对存量重放。

## 二、检索层（确定性指标，无 LLM，可靠）

32 道 cat2，`--seed 42`：

| 路线 | evidenceRecall | 说明 |
| --- | --- | --- |
| 现状 ranked top-10 | **0.6042** | 基线 |
| 纯事件检索 k=12 | 0.4323 | 事件当检索器，明显不如原文 |
| 纯事件检索 k=30 | 0.5677 | 加宽后接近，仍低于基线 |
| 事件 + ranked 混合 | 0.5573 | 事件排在前面，反而挤掉原文 |

事件作为**唯一检索通道会掉召回**；这和 MAGMA/GRAVITY 的用法一致——它们把事件当上下文结构，不当倒排索引。

## 三、答案层（LLM，32 题，单次运行不可靠）

同一端点 `gpt-6.2-sol`、同 32 题、temperature 0：

| 路线 | accuracy | evidenceRecall | tokens |
| --- | --- | --- | --- |
| baseline v1（历史） | 0.5313 | 0.6042 | 241,093 |
| baseline v1（本轮复跑） | 0.5313 | 0.6042 | 248,082 |
| anchor v1（历史，会话日期） | 0.5625 | 0.6042 | 274,485 |
| anchor v1（本轮复跑，同一来源） | **0.4688** | 0.6042 | — |
| anchor v1（事件日期） | 0.3438 | 0.6042 | 248,580 |
| 日期协议 v4（强制用 `<t:…>` 作答） | 0.3438 | 0.6042 | 267,331 |

**关键发现：同配置复跑，0.5625 → 0.4688，差 3 题。** 32 题样本的 LLM 判分噪声约 ±9pt，足以吞掉此前“anchor +3.1pt”的结论。所以：

1. 不再用 32 题单次运行宣称任何准确率提升；
2. anchor 的“增益”目前不能与噪声区分，只能算方向性线索；
3. v4 的下跌（0.3438）反而稳定：强制“锁定一个日期”会把检索错场次的错误变成**自信的错日期**（如 gold `21 October 2023` 答 `6 July 2023`）。这正是“先宽召回、后校验、再收敛”的必要性证据。

## 四、这意味着什么

- 事件层已具备：结构化日期、参与人、地点、类型，全部可过滤。
- 缺的不是“日期格式”，而是**取数精度**：32 题里约 1/3 的 gold 证据不在 top-10。
- “锁定唯一答案”必须带**校验闸门**：先确认证据同时满足人、时、地约束，再输出；否则结构越硬，错得越自信。

## 五、下一步（按收益排序）

1. **证据校验闸门**：答案前检查候选事件与问题实体的重合度，不达标就回退到“找到的几条 + 不确定”，不做单点断言。
2. **实体稀有度过滤**：只在问题实体于库内稀有（DF 低）时启用，避免“Melanie”这种每轮都出现的名字失效。
3. **扩大评测样本**：cat2 全量 321 题、三次重复取多数，才能判定 ±3pt 级改动。
4. 日期计算（TReMu 式）放在检索精度解决之后，否则只是把错误放大。

## 六、复现

```bash
node bench/locomo-qa.mjs --only-categories 2 --limit 200 --seed 42 --event-arm events --event-k 30 --out /tmp/events.json
node bench/locomo-qa.mjs --only-categories 2 --limit 200 --seed 42 --generator llm --judge llm --anchor-date --anchor-source session --out /tmp/anchor.json
node bench/locomo-qa.mjs --only-categories 2 --limit 200 --seed 42 --generator llm --judge llm --anchor-date --prompt v4 --out /tmp/v4.json
```

证据：`docs/evidence/qa-cat2-events-local30.json`、`qa-cat2-events-hybrid-local.json`、`qa-cat2-baseline-recheck-2026-11-30.json`、`qa-cat2-anchor-session-recheck-2026-11-30.json`、`qa-cat2-events-anchor-2026-11-30.json`、`qa-cat2-date-protocol-2026-11-30.json`。

## 追加（2026-11-30 晚）：32 题答案层数字已被全量样本推翻

同配置扩到 cat2 全量 321 题 ×3 次多数票后，基线是 0.4548，不是本页 32 题里的 0.53；k=10→22 才是最大提升（+14.0pt，p<0.0001）。事件+原文 22 条为 0.5670，与 k=22 原文无统计差异（p=0.34），但 token 只要一半。

本页的确定性检索数字（0.6042/0.5677/0.5573）仍可复现；**本页的 LLM 准确率不再作为验收依据**。全文见 `docs/experiment-cat2-321-2026-11-30.md`。
