# 时间记忆 v2：不再试错，按已验证的机制做（2026-11-30）

> 结论先说：**“像人脑那样回忆”在文献里已经被拆成可实现的三个部件**，而且每个都有对照数字。
> 我们缺的不是更多实验，而是把这三件东西补上。

## 一、我们卡在哪（有数据）

32 道 LoCoMo 时间题（cat2）实测：

| 指标 | 值 | 含义 |
| --- | --- | --- |
| gold 证据在 top-10 内 | 21/32（66%） | 三分之一是检索错场次 |
| 命中回合里带 gold 年份 | 21/32（66%） | **检索对了，日期就在上下文里** |
| gold 答案原文逐字在上下文 | 5/32（16%） | 日期几乎总是“换个说法”出现 |
| LLM 准确率（基线 / 会话枚举） | 0.5313 / 0.5313 | 补上下文不改变答案 |

失败样例：`When did Jon start learning marketing…`，gold `July, 2023`，命中的回合头就写着 `1:25 pm on 9 July, 2023`，模型答 `After losing his job, before July 9, 2023`。

这不是“检索不够多”，是**日期以自由文本形式埋在对话里，生成层没有把它当字段用**。

GRAVITY 的 oracle 实验给了同样的结论：把所有 gold 证据都塞进上下文，准确率也只有 **80.9%**；证据散落在检索结果里时掉到 **75.6%**——瓶颈是**结构**，不是证据量。

## 二、文献里已经验证的三件事

### 1. 事件锚点（Event Anchors）：把“谁在什么时候做了什么”写成元组

GRAVITY（arXiv 2605.01688）把记忆里的每个事件抽成 `(Who, What, When, Where, Outcome)`，其中 `When` 是结构化对象：`absolute`（绝对日期）、`relative`（“上周”）、`duration`、`recurrence`。事件按参与者/主题串成**时间线索（temporal trace）**。

- 不改宿主架构，只在生成时注入这些锚点，**五个系统平均 +9.2%**；
- 消融显示实体锚点、事件锚点、主题锚点各自都有非冗余贡献。

### 2. 时间归一化：写入时就把“昨天”解成绝对日期

MAGMA（arXiv 2601.03236）的做法：入库时解析相对时间，把 `we just did it yesterday` 按会话日期解成 `2023-10-19` 存进事件节点。

- 它的对照很扎心：A-MEM 直接抄会话时间戳（答 10-20），MemoryOS 编了个 2025 年的日期，MAGMA 解析 `yesterday` 得到 10-19；
- LoCoMo 总体 **0.700**，时间类 **0.650**，消融里掉分最多的是**按提问意图路由**（0.700 → 0.637）。

### 3. 神经-符号时间推理：让模型写代码算日期，而不是“读”日期

TReMu（ACL 2025 Findings）：先做**时间线摘要**（每场会话按推断出的事件日期生成可检索摘要），再让 LLM 把时间问题翻译成 Python 用 `datetime/dateutil` 计算。

- 多会话时间推理从 **29.83 提到 77.67**；
- 相对时间（“25 May 之前的那个周日”）由代码算，不靠模型口算。

另一条佐证：Mem0 2026 算法在 LoCoMo 上 **92.5**，最大涨幅正是时间类 **+29.6**；Memanto 用纯向量 + 放宽召回（k 到 40/100）拿到 **87.1**，说明“召回优先 + 强生成”也成立，但它时间类只有 85.4，仍低于结构化方案。

## 三、映射到全息记忆：缺什么、补什么

现有资产：`notes/chunks.event_at`（schema 21）、`facts.valid_from/valid_to`、`timeRange + enumerate`、`inferEventAt`。缺的是**事件层**与**面向生成的日期字段**。

| 部件 | 现状 | 要补 | 对应文献 |
| --- | --- | --- | --- |
| 事件元组 | 只有整段对话文本 | 写入时抽 `(who, what, when_abs, when_rel, where, outcome)`，落 `events` 表（schema 22） | GRAVITY |
| 相对时间解析 | `parseEventAt` 只认绝对日期 | `resolveRelative('yesterday', sessionDate)`，把相对表达锚到会话日期 | MAGMA / TReMu |
| 命中带时间 | ranked 命中不带 `event_at` | 命中回 `at`，渲染成 `<t:2023-07-09>…`，日期是字段不是正文 | GRAVITY / MAGMA 线性化 |
| 时间算术 | LLM 自己口算 | 时间问题走 `datecalc`：模型出 Python，沙箱执行 | TReMu |
| 意图路由 | 一套 ranked 打天下 | `when` → 时间线/事件锚点；`why` → 因果链；`what` → 语义召回 | MAGMA |

## 四、实施顺序（每步都有可验证的预期，不是盲试）

**M1 事件锚点 + 相对时间归一化（写入侧，schema 22）**
- 抽取器只跑一次（可用离线批处理，不阻塞写入主路径）；
- 预期：时间题证据命中率提升，因为“事件日期”不再依赖回合头文本；
- 验证：现有 32 题 + 全量 500 题的 evidence recall 与 accuracy，对照基线 0.5313 / 0.6848。

**M2 结构化上下文注入（检索/生成侧，不动架构）**
- 命中渲染成 `<t:日期> [类型] 谁 做了什么 <ref:id>`，按时间排序；
- 文献预期：GRAVITY 同类改造 +9.2%；我们的目标是把 cat2 从 0.53 推到 **0.65–0.70**。

**M3 神经-符号时间计算（问答侧）**
- `when` 类问题强制走代码：模型只负责把问题翻译成日期运算，答案由 `dateutil` 给出；
- 文献预期：TReMu 在多会话时间题上 29.8 → 77.7，我们保守取 **+10–15pt**。

**M4 意图路由（检索入口）**
- 先判 `when/why/what`，再决定走时间线、因果链还是语义召回；
- MAGMA 消融显示这是单项贡献最大的一步。

## 五、明确不做什么

1. **不调 top-k、不加大窗口**：32 题里 66% 已经检索到了正确回合，扩大召回救不了剩下那 34% 的“错场次”，也救不了“有日期不用”。
2. **不再做“补上下文”类实验**：已经证伪（0.5313 → 0.5313）。
3. **不引入图数据库**：Memanto 纯向量 87.1、GRAVITY 只做注入不改架构，说明结构化字段 + 注入足够，先别为此付运维成本。

## 六、风险与代价

- **抽取成本**：每条记忆一次抽取调用。LoCoMo 10 场约 5.9k 轮，批处理可接受；线上可只对 `kind=note` 且长度 > 80 字的内容抽。
- **日期幻觉**：抽取出的绝对日期必须能从原文或会话日期推导，推导不出就置 `NULL`（现有 `inferEventAt` 的策略），不猜。
- **兼容性**：`event_at` 已有，新增 `events` 表属于只加不改；`memory_search` 增加字段，不动既有排序与 limit。

## 七、参考

- GRAVITY: Architecture-Agnostic Structured Anchoring for Long-Horizon Conversational Memory — arXiv 2605.01688
- MAGMA: A Multi-Graph based Agentic Memory Architecture — arXiv 2601.03236
- TReMu: Towards Neuro-Symbolic Temporal Reasoning for LLM-Agents with Memory in Multi-Session Dialogues — ACL 2025 Findings
- Mem0: State of AI Agent Memory 2026（LoCoMo 92.5，时间类 +29.6）
- Memanto Research（LoCoMo 87.1，纯向量 + 放宽召回）
