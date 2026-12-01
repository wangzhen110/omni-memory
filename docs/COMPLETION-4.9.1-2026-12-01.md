# 4.9.1 完成报告（2026-12-01）

## 一、目标

继续事件检索优化，把 4.9.0 的“能写入、能过滤”推进到：

1. 评测答案预算不再二次截断；
2. 中文日期、中文相对时间、中文人名能进事件元组；
3. 参与人过滤是整名匹配；
4. 相对事件保留锚点，同时用 `resolved_at` 表示真实事件日；
5. schema 从 22 升到 23，并覆盖 v22 库的迁移。

## 二、交付

| 层 | 内容 |
|---|---|
| 评测 | `bench/locomo-lib.mjs` 新增 `capAnswerHits`；`bench/locomo-qa.mjs` 新增 `--answer-k`（默认 0）、`promptHitCount`、`promptEventHits`；四个 `llmAnswer*` 去掉内部 `slice(0, K)` |
| 抽取 | `lib/event-extract.mjs`：中文相对时间、中文线索人名、参与人合并、`achievement` 优先级、最短文本 5 |
| 时间 | `lib/time-range.mjs`：中文 `eventAt`、正文中文日期、中文 `timeRange` 上界按当天结束 |
| 检索 | `lib/event-index.mjs`：参与人 `json_each` 整名匹配、SQL 相关度优先池、`resolved_at` 读写、时间窗/排序用 `COALESCE(resolved_at, when_at, ts)` |
| 工具 | `lib/tool-definitions.mjs`：`events + timeRange` 裸查询合法、`ranked` 参与人精确软过滤 |
| 存储 | `lib/store.mjs`：`SCHEMA_VERSION=23`、v23 migration、`ensureEventResolvedAt()` 加列/建索引/回填 |
| 回填 | `scripts/backfill-events.mjs` 注释与 schema 23 对齐 |
| 测试 | `test/event-index.test.mjs` 14 条、`test/event-time.test.mjs` 8 条、`test/locomo-qa.test.mjs` 10 条；新增 v22→v23 迁移回填与 `capAnswerHits` 回归 |

## 三、关键修复

1. **评测预算**：4.9.0 的 C 臂 `hitCount=22`，但 `llmAnswer*` 内部又截到 `K=10`；B/C 不是同预算对比。4.9.1 默认 `--answer-k 0` 使用全部候选，并用 `promptHitCount` / `promptEventHits` 留证。
2. **中文抽取**：`2023年5月8日`、`昨天`、`上周`、`3天前` 等可解析；`和/跟/与/叫/是/找/给/帮/让/被` 后的 2–3 个汉字作为人名线索；英文句首动词不再误入 `mentions`。
3. **参与人精确**：`Ann` 不再命中 `Anna`；`participants` 是“说话人 + 明确提及的人”，`speaker` 保留第一说话人。
4. **候选池**：先按 term score 排序再 `LIMIT pool`；2,000 行池仍能找到最老的相关事件。
5. **相对事件**：`when_at` 保留锚点，`resolved_at` 存真实事件日；`date`/`eventAt` 优先返回真实日，`anchorAt` 单独暴露；时间窗按真实日命中。

## 四、验证证据（`docs/evidence/4.9.1.json` 原文）

- 汇总：637 tests / 637 pass / 0 fail / 0 cancelled / 0 skipped
- 耗时：# duration_ms 105788.8371
- ADR 压测：# 10k rows: seed=477ms p95=25.7ms max=25.9ms hitTotal=200 total=1097ms
- ADR 压测：# 100k rows: seed=5202ms p95=38.6ms max=40.5ms hitTotal=200 total=6158ms
- 项目索引：# 1000-file cold 144ms · warm 95ms · budget 2000ms
- 准确率补测（cat2 321 ×3，多数票）：B **0.5919** / C **0.5981** / D **0.6760**；D vs B +8.4pt，McNemar `p=0.0001`；三臂合计约 33.4M tokens。详见 `docs/ACCURACY-4.9.1-2026-12-01.md`。

TAP 原始字节哈希与 commit 记录在 `docs/evidence/4.9.1.json`；`commitSha` 为 `2eb382fbbf373871e26ab13f68268cfe76adb6ae`（本报告写作时 HEAD）。

## 五、取舍与边界

- **321×3 LLM 补测已完成（2026-12-01）**：B 原文 k=22 多数票 **0.5919**；C 事件摘要+原文 **0.5981**（`p=0.8776`，不显著）；D 事件定位+原文回填 **0.6760**（比 B +8.4pt，`p=0.0001`）。D 与 B 同为 22 条预算，tokens/次约 3.74M；事件层只有回填原文才有显著准确率增益。详见 `docs/ACCURACY-4.9.1-2026-12-01.md`。4.9.0 的 C 臂 0.5670 仍是“22 条命中、实际 10 条进 prompt”的历史数字，不能作为 22 条预算结果。
- 补测期间端点出现过 502；`withRetry` 默认尝试次数已从 3 提到 6，D3 以并发 3 完成。502 是网关错误，不计入答案错误。
- `confidence` 仍未参与过滤；`fact` 仍不进 `events` 表；一条 note 仍只产出一条事件。
- `we/us` 没有显式姓名时仍无法补出另一方；中文裸人名、4 字复姓/长名覆盖有限；抽取仍是规则式，不是模型抽取。
- schema 23 迁移会给旧相对事件回填 `resolved_at`；生产库升级后仍建议跑一次 `npm run memory:events` 重建，清掉旧规则抽出的脏元组。

## 六、Git 与发布状态

- 代码与文档提交：`2eb382f`（`fix: stabilize event eval budget, Chinese extraction and time windows (4.9.1)`）。
- 准确率补测与证据提交：本轮追加 `docs/ACCURACY-4.9.1-2026-12-01.md`、`docs/evidence/qa-cat2-4.9.1-*`，并把 `withRetry` 默认尝试次数从 3 提到 6；提交见 `git log`。
- 已推送 `origin/main`。
- 本轮**未打 tag、未创建 GitHub Release**：准确率补测已完成，但 `hydrate` 仍只是 bench 臂/可选参数，产品层“事件定位 → 原文作答”尚未接成默认路径；不以 bench 结果直接改线上默认行为。发版清单位于 `docs/RELEASE-CHECKLIST.md`。
