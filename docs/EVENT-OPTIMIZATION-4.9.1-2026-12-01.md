# 事件检索优化 4.9.1（2026-12-01）

本报告只收本轮实际改过、且被测试覆盖的行为。历史审计见
`docs/EVENT-RETRIEVAL-AUDIT-2026-11-30.md`；4.9.0 的事件层基线见
`docs/experiment-event-index-2026-11-30.md`。

## 1 本轮目标

把事件层从“能写入、能过滤”推进到四件事：

1. 评测不再二次截断，B/C/D 能在同一答案预算下比较；
2. 中文日期、中文相对时间、中文人名能进事件元组；
3. 参与人过滤是整名匹配，不是 `LIKE %name%`；
4. 相对事件同时保留锚点和真实事件日，时间窗按真实事件日解释。

## 2 评测预算截断（P0）

### 事实

4.9.0 的 `bench/locomo-qa.mjs` 四个 `llmAnswer*` 在拿到检索结果后再次执行
`hits.slice(0, K)`。C 臂 `retrieve()` 返回 22 条，`eventK=12` 只是事件条数，
真正进 prompt 的仍是最多 10 条；B 臂是 22 条预算，因此 B/C 不是同预算对比。
D 臂共用同一 `llmAnswer`，同样被截断。

### 改动

- `bench/locomo-lib.mjs` 新增 `capAnswerHits(hits, limit)`；`limit=0` 返回全部候选。
- `bench/locomo-qa.mjs` 新增 `--answer-k`，默认 `0`；四个 `llmAnswer*` 去掉内部 `slice(0, K)`。
- `answerQuestion()` 先算 `answerHits = capAnswerHits(hits, answerK)`，LLM 与 extractive 共用这份预算。
- 每条记录新增 `promptHitCount`、`promptEventHits`；报告 metrics 同名，并记录 `answerK`。

### 验证

- 回归测试：22 条事件在 `limit=0` 时保留 22 条，`limit=10` 时只保留 10 条。
- 确定性探针（`--event-arm events+ranked --event-k 22 --answer-k 0`）：`hitCount=32`、`promptHitCount=32`、`eventHits=22`、`promptEventHits=22`，确认事件预算不再被二次截断。
- **321×3 LLM 补测已完成（2026-12-01）**：B 原文 k=22 多数票 **0.5919**，C 事件摘要+原文 **0.5981**（`p=0.8776`），D 事件定位+原文回填 **0.6760**（比 B +8.4pt，`p=0.0001`）。4.9.0 的 C 臂 0.5670 只能标记为“22 条命中、实际 10 条进 prompt”的历史数字，不能作为 22 条预算的结果。详见 `docs/ACCURACY-4.9.1-2026-12-01.md`。

## 3 中文事件抽取

### 日期与相对时间

- `parseEventAt()` 支持 `2023年5月8日`、`2023年5月8号`。
- `inferEventAt()` 能从正文抽取中文完整日期。
- `normalizeTimeRange()` 对中文日期上界按“当天结束”处理，不再只到当天 00:00。
- `RELATIVE` 支持：
  - `前天/昨天/今天/明天/后天/大后天`
  - `上周/上星期/下周/下星期`
  - `上个月/上月/下个月`
  - `去年/前年/今年/明年`
  - `这周/本周/这个月/本月`
  - `N天前/N周前/N个月前/N年前/N天后`
- `relativeOffset()` 支持上述中文相对时间的偏移量。

### 人名与参与人

- `mentionedNames()` 增加中文人名识别，但采用线索驱动，不做裸匹配：
  - `和/跟/与/同/叫/是/找/给/帮/让/被` 后面的 2–3 个汉字；
  - 句首“姓氏 + 动词”结构；
  - 过滤 `今天/昨天/周末/公司/学校/公园/北京/上海/广州/深圳/杭州/成都` 等停用词和地名后缀；
  - 英文句首动词 `Bought/Went/Got/Started/...` 不再当人名。
- `participants` = 说话人 + 明确提及的人；`speaker` 仍保留第一说话人。
- 例：`Caroline: ... with Jon` → `participants: ["Caroline","Jon"]`，`mentions: ["Jon"]`。
- `typeOf()` 把 `ACHIEVEMENT` 放在 `STATE_CHANGE` 前，`got a promotion` 归为 `achievement`。
- 最短文本阈值从 8 降到 5，短中文事件如“王经理来了”可进入抽取。

### 实测探针

| 输入 | 结果 |
|---|---|
| `2023年5月8日和张三去北京开会` | `whenText=2023年5月8日`，`whenAt=2023-05-08`，`participants=["张三"]` |
| `今天和小王去公园` | `whenText=今天`，`participants=["小王"]` |
| `我昨天吃了牛肉面，和李四一起` | `whenText=昨天`，`participants=["李四"]` |
| `张三和李四去吃饭` | `participants=["张三","李四"]` |
| `Caroline: I got a promotion yesterday.` | `type=achievement`，`participants=["Caroline"]` |
| `Bought a new car yesterday at Google with Anna` | `participants=["Anna"]`，`Bought` 不再误入 `mentions` |

## 4 事件检索边界

### 4.1 参与人整名匹配

`lib/event-index.mjs` 的 `searchEvents()` 不再用 `LIKE %name%`：

```sql
EXISTS (SELECT 1 FROM json_each(events.participants) WHERE value = ?)
OR EXISTS (SELECT 1 FROM json_each(events.mentions) WHERE value = ?)
OR speaker = ?
```

因此 `Ann` 不会命中 `Anna`。`lib/tool-definitions.mjs` 的 `ranked` 软过滤也改成
`names.includes(want)`；正文兜底对拉丁名使用词边界正则。

### 4.2 候选池先按相关度截断

原逻辑先按日期 `ORDER BY ... LIMIT pool`，再在 JS 里打分；2,000 条事件时，
最老但包含 `needle` 的事件会先被日期截掉。现在：

1. SQL 里先用 `instr(lower(what), ?)`、`participants`、`mentions`、`where_text`
   计算 term score；
2. `ORDER BY score DESC, COALESCE(resolved_at, when_at, ts) DESC, id DESC`
3. 最后 `LIMIT pool`。

回归：2006 条事件，`needle` 只在最老一条，`searchEvents()` 默认 pool 仍返回它。

### 4.3 `events` 裸时间窗

`tool-definitions.mjs` 原来在 `events` 模式下，如果 query、participants、
eventTypes 都为空就直接返回 0，即使给了 `timeRange`。现在只有四者都为空才返回空；
`events + timeRange` 是合法查询。

### 4.4 `resolved_at`（schema 23）

新增 `events.resolved_at INTEGER`：

- `when_at` 保留原锚点（“昨天”是相对说话日）；
- `resolved_at` 存折算后的真实事件日；
- `date` / `eventAt` 优先返回真实事件日；
- `anchorAt` 保留锚点，`resolvedAt` 单独暴露；
- `searchEvents()` 的时间窗和排序改为 `COALESCE(resolved_at, when_at, ts)`；
- `attachEventFacts()` 回传 `eventAt` / `anchorAt` / `resolvedAt`；
- `SCHEMA_VERSION` 22 → 23；`MIGRATIONS` 增加 v23；`ensureEventResolvedAt()`
  负责加列、建索引、回填已有相对事件；
- `indexEventForOwner()` 插入 `resolved_at`；`backfillEvents()` 重建事件时自动重算。

测试覆盖 `[D1:3] 1:25 pm on 9 July, 2023 Caroline: ... yesterday ...`：

- `date = 2023-07-08`
- `anchorAt = 2023-07-09`
- `timeRange 2023-07-08 .. 2023-07-08` 命中 1 条
- `timeRange 2023-07-09 .. 2023-07-09` 命中 0 条

## 5 测试与门禁

- 事件定向：`event-index` 14 项、`event-time` 8 项、`locomo-qa` 10 项，全部通过。
- 全量：`637 tests / 637 pass / 0 fail / 0 skipped`，`duration_ms 105788.8371`，exit 0。
- 全量日志：`.test-event-opt.latest.log`。
- 测试中 daily-sync 某夹具输出过 `fatal: path 'package.json' exists on disk, but not in 'ffffffff...'`，但该测试仍通过，exit 0；不是本轮改动引入的失败。

## 6 已知边界（仍未做）

- `confidence` 仍未参与过滤；`fact` 仍不进 `events` 表；一条 note 仍只产出一条事件。
- `we/us` 没有显式姓名时仍无法补出另一方。
- 中文人名是线索驱动，裸人名、4 字复姓/长名覆盖有限。
- 事件抽取仍是规则式，不是模型抽取。
- C/D 臂 LLM 补测已完成：C 事件摘要 0.5981，D 事件回填 0.6760，B 原文 0.5919；事件摘要单独作答不显著，D 相对 B +8.4pt（`p=0.0001`）。详见 `docs/ACCURACY-4.9.1-2026-12-01.md`。
- `confidence`、`fact`、多事件拆分是产品设计问题，尚未拍板。
- schema 23 发版后，生产库需要跑一次 `npm run memory:events` 重建/回填事件，才能让旧相对事件获得 `resolved_at`；迁移本身会回填，但重建可清掉旧规则抽出的脏元组。

## 7 结论

本轮修掉的是“评测被截断”“中文抽不到”“参与人误命中”“候选池先丢相关事件”
四类确定性问题，并把相对事件日拆成锚点与真实事件日。补测结果证明：
**事件摘要直接作答不显著（C 0.5981 vs B 0.5919，p=0.8776），
事件定位 + 原文回填才显著（D 0.6760 vs B，+8.4pt，p=0.0001）。**
因此事件层应作为“定位器”，回答必须回填 owner 原文；线上默认仍关闭，
等产品层接完 `hydrate` 后按真实对话验收再决定是否默认启用。
