# 实验：把时间问题的检索从 top-k 换成“整场会话枚举”（2026-11-30）

## 问题

4.8.0 的探针证明：给定时间区间时，`enumerate` 能把覆盖率从 6.8% 拉到 100%。但那是“**给区间找事件**”。LoCoMo 的时间类问题（cat2）是反方向——“**给事件找时间**”：`When did Melanie buy the figurines?` → `21 October 2023`。区间在提问时并不知道，所以不能直接把 `timeRange` 填进去。

可测的中间方案：先用普通 ranked 检索拿到 top-10，把这 10 条所在的**会话**按日期整场枚举回来（`mode=enumerate` + `groupBy=source`，一天一次），把邻居回合补进上下文。假设是：答案常需要同一场会话里相邻的回合，`top-k` 把尾巴截掉了。

## 做法

`bench/locomo-qa.mjs` 新增 `--time-mode expand`（默认 `off`），参数 `--time-cap`（合并后条数上限）、`--time-pages`（每个日期最多翻几页）。

- ranking 命中不带 `event_at`，会话 → 日期的映射从数据集取（`locomo:conv-26:D1:3` 属于 `…:D1`，即 `session_1`）；
- 每个日期用 `memory_search {mode:'enumerate', timeRange:{from:day,to:day}, groupBy:'source', limit:30}` 取全，再与原始 top-10 去重合并；
- 只影响 bench，不改工具行为。

样本：`--only-categories 2 --limit 200 --seed 42` → **32 道时间题**（分层抽样后只剩 cat2）。

## 结果

| 配置 | evidence recall | accuracy | tokenF1 | tokens |
| --- | --- | --- | --- | --- |
| 本地（extractive + rule）baseline | 0.6042 | 0.2813 | 0.3375 | — |
| 本地 + expand | **0.6979**（+9.4pt） | 0.2813 | 0.3375 | — |
| LLM（gpt-6.2-sol 生成+判分）baseline | 0.6146 | **0.5313** | 0.5002 | 241,093 |
| LLM + expand | **0.6979**（+8.3pt） | **0.5313** | 0.4851 | 257,618（+6.9%） |
| LLM + 日期锚点（`--anchor-date`） | 0.6042 | **0.5625**（+3.1pt） | 0.5525 | 274,485 |
| LLM + 日期锚点 + expand | 0.7083 | 0.5313 | 0.5210 | 273,618 |

**证据召回涨了，准确率一动不动。**

## 为什么没转成 accuracy

对 32 道题逐题核对（`--time-mode off`）：

- gold 证据回合落在 top-10 里：**21/32（66%）**
- 命中回合的日期头里出现 gold 的年份：**21/32（66%）**——也就是说，**只要检索对了会话，日期就在上下文里**
- gold 答案原文逐字出现在上下文里：5/32（16%）

失败样例分两类：

1. **检索错场次**（11 道）。`When did Gina mention Shia Labeouf?` gold `23 July 2023`，top-10 全落在 2 月那场（D4）。在这种情况下 expand 只会把**错的会话**补全，越补越像。
2. **检索对、答不对**（回答 `未知` 或近似表述）。`When did Jon start learning marketing…` gold `July, 2023`，命中回合日期头写着 `9 July, 2023`，模型答 `After losing his job, before July 9, 2023`。日期就在眼前，模型没有把它当成答案。

结论：cat2 的瓶颈不在“上下文被截断”，而在**“事件 → 日期”的反向定位**，加上**日期以自由文本形式藏在回合头部**（`[D17:6] 1:25 pm on 9 July, 2023 Jon: …`），生成层不会优先读它。会话枚举解决的是“给区间找全”，不是这件事。

## 补测：把日期变成字段（`--anchor-date`）

按 GRAVITY 的“事件锚点”思路，只改渲染、不改检索：每条命中前面加 `<t:2023-07-09>`，日期由会话映射得到，正文不动。

- 准确率 **0.5313 → 0.5625**（+3.1pt），tokenF1 **0.5002 → 0.5525**；
- 再叠加会话枚举又掉回 0.5313，说明**结构比体量重要**：同样的日期，写成字段有用，塞更多文本反而把小样本的稳定性吃掉；
- 样本只有 32 题，+3.1pt 属于方向性证据，不是最终成绩。

这条与文献一致：GRAVITY 在不改宿主架构的前提下，仅注入结构化锚点就让五个系统平均 +9.2%；其 oracle 实验也显示“证据全给齐”只能到 80.9%，瓶颈在**上下文结构**而不是证据量。

## 下一步（按性价比）

1. **把事件时间变成一等字段**：`memory_search` 的命中回 `at`（`event_at` 回退 `ts`），渲染与答题上下文里单独一行“事件日期: 2023-07-09”，不再让模型从正文里抠。改动小、对所有时间题都生效。
2. **cat2 用抽取式日期回答**：先按内容召回，再在命中回合里定位事件所在的会话日期，直接输出该日期，LLM 只做归一化（`the week before 6 October, 2022` → 区间），不负责“找”。
3. 检索侧再谈：对 cat2，用“事件短语 + 时间词”的双查询（`Shia Labeouf` / `mention Shia Labeouf July`）比 expand 更可能救回那 34% 的错场次。

## 复现

```bash
node bench/locomo-qa.mjs --only-categories 2 --limit 200 --seed 42 \
  --time-mode expand --time-cap 60 --out out.json
```

原始输出：`docs/evidence/qa-cat2-expand-2026-11-30/{local,llm}-{base,expand}.json`。
