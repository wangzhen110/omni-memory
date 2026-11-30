# 事件索引方案（按“像人一样回忆”拆成可建的东西）

> 来源：用户 2026-11-30 的思路——全量存对话，抽出时间/事件/地点/参与人等索引项；提问时按这些线索检索、去杂，最后锁定一个最切实的答案。
> 结论：方向正确，而且比现在的实现更接近正确。下面把它落成能建的表和能跑的流程，并标出三处必须修正的地方。

## 一、你的思路对应的是哪一种架构

这就是文献里的**事件中心记忆（event-centric memory）**：原始对话保真存一份，事件元组做派生索引，检索按“人 / 事 / 时 / 地”多路召回，最后收敛到一个答案。

- GRAVITY 的 Event Anchor 就是 `(Who, What, When, Where, Outcome)` 五元组，`When` 再拆绝对日期/相对表达/时长/周期；
- MAGMA 在此之上加“按提问意图路由”（when 走时间链，why 走因果链，what 走语义）；
- 全息记忆已经有底座：`notes/chunks.event_at`（schema 21）、`facts.valid_from/valid_to`、`timeRange + enumerate`。

## 二、三处必须修正

### 1. “全部存下来”对，“全部拿去检索”不对

原文全量保留没问题（保真、可回溯）。但检索层不能直接拿原文当索引——4.7.3 的 0.6848 就卡在这：证据召回 0.7309，模型拿到的是散落文本，日期埋在 `[D17:6] 1:25 pm on 9 July, 2023` 这种前缀里。GRAVITY 的 oracle 实验说得更直白：证据全给齐也只有 80.9%，缺的是**结构**<RichMediaReference>["https://arxiv.org/html/2605.01688v1"]</RichMediaReference>。

所以：**原文是底稿，事件元组才是索引**。

### 2. “去杂”要放在最后，不能放在最前

先筛后答看起来像人，但工程上会掉召回：Memanto 的做法相反——把 k 放宽到 40/100、阈值降到 0.05–0.10，让强模型去杂，LoCoMo 到 87.1<RichMediaReference>["https://www.memanto.ai/research"]</RichMediaReference>。

正确的顺序：**宽召回 → 约束校验（人/时/地是否同时成立）→ 去重与冲突消解 → 只留 3–5 条进上下文**。
去杂是末端动作，不是入口闸门。

### 3. “锁定一个答案”要分题型，不能都靠模型读文本

- `when` 类：答案是日期，应由事件字段 + 代码算（相对时间 `上周三`、区间 `25 May 之前的周日`），TReMu 用这招把多会话时间题从 29.83 拉到 77.67<RichMediaReference>["https://aclanthology.org/2025.findings-acl.972.pdf"]</RichMediaReference>；
- `what/why` 类：答案是叙述，模型合成，但每条论断要带 `source`；
- 计数/列举类：必须先枚举全（4.8.0 的 `enumerate` 就是干这个），否则永远少数。

## 三、落成什么（schema 22）

```sql
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  note_id INTEGER,          -- 指回原文，保真
  scope TEXT NOT NULL,
  who TEXT,                 -- JSON 数组：参与人
  what TEXT NOT NULL,       -- 一句话事件
  when_abs INTEGER,         -- 解析出的绝对时间（ms），解析不出为 NULL
  when_text TEXT,           -- 原话里的时间表达（"上周三"）
  when_kind TEXT,           -- absolute | relative | duration | recurrence
  where_text TEXT,
  outcome TEXT,
  type TEXT,                -- action | state_change | plan | routine | social | achievement
  confidence REAL,
  created_at INTEGER
);
CREATE INDEX events_when ON events(when_abs) WHERE when_abs IS NOT NULL;
CREATE INDEX events_scope ON events(scope, type);
```

派生表可重建：抽取器升级时整表重跑，不碰 `notes`。

## 四、一次提问怎么走

以“我记得以前咱们讨论过 X 这件事”为例：

1. **意图**：`when / what / why / who` —— 决定后续路径；
2. **宽召回**：实体（人、项目、地名）+ 主题（BM25 + 向量）双路，各取 20，事件表与原文各一半；
3. **时间约束**：问题里若带“上次 / 去年 / 上周”，先归一成区间，再用 `when_abs` 过滤（不是事后在文本里找日期）；
4. **约束校验**：参与人、地点、时间三者与问题是否一致，不一致的候选直接降权；
5. **收敛**：同事件去重（参与者 + what 词重叠 > 0.6 合并），冲突按 `valid_from` 取新；
6. **作答**：`when` 走代码算；`what` 让模型合成并附 `source`；不确定就明说“只找到这几条”，不编。

## 五、成本与风险

| 项 | 估算 | 处置 |
| --- | --- | --- |
| 抽取调用 | 每条 note 一次；现有 2177 条可离线批处理 | 只对长度 > 80 字、非纯寒暄的内容抽 |
| 抽取错误 | 人名/日期可能抽错 | `confidence` + 原文回指，低置信不参与作答 |
| 关系变化 | 同一事实多次出现 | 复用 `facts.valid_from/valid_to`，旧值失效不删除 |
| 迁移 | 只加表，不改 `notes` | 抽取失败可回退到纯文本检索 |

## 六、和 4.8.0 的关系

4.8.0 是这条路的**时间轴底座**（事件时间列、区间枚举、分组分页），不是弯路。缺的是它上面那层“事件”和“按意图路由”。所以不需要推翻重来，是在现有库上加一张派生表 + 一个检索入口。
