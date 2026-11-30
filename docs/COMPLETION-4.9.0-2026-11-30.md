# 4.9.0 完成报告（2026-11-30）

## 一、目标

把 LoCoMo cat2 的取数瓶颈从“换模型”转成“补结构”：对话原文全量保留，同时派生事件索引（谁、做了什么、何时、何地），让“什么时候”“和谁”“哪一类事”这类问题有字段可查，而不是从散文里猜。

计划与三处修正见 `docs/EVENT-INDEX-PLAN.md`（已先于代码推 main）。

## 二、交付

| 层 | 内容 |
|---|---|
| schema | v22 新增 `events` 表 + `events_owner` / `events_when` / `events_scope_when` 索引；派生表，可删可重建 |
| 抽取 | `lib/event-extract.mjs`：确定性解析回合头与正文，产出参与人、被提及人、what、when_at、when_text、where、type、confidence；不调模型 |
| 检索 | `memory_search(mode="events")` 支持 `participants` / `eventTypes` / `timeRange`；`ranked` 命中回传 `eventAt` / `participants` / `eventWhat` / `eventType` |
| 写入 | `reindexRow` 写入即派生事件；`dropDerivedRows` 同步清理；异常吞掉不影响主写入 |
| 回填 | `npm run memory:events`（`scripts/backfill-events.mjs`，`--limit` / `--batch` / `--stats`） |
| 测试 | `test/event-index.test.mjs` 6 条：抽取、未知日期不借用写入时钟、写入即出事件、参与人/类型过滤、ranked 收窄并带 eventAt、回填重建 |

## 三、实测结论（32 题 cat2，详见 `docs/experiment-event-index-2026-11-30.md`）

- 抽取覆盖：conv-26 的 419 轮 → 419 事件，日期与参与人均 100%；absolute 256 / relative 163。
- 确定性检索：原文 ranked 0.6042；纯事件 k=30 0.5677；纯事件 k=12 0.4323；事件+ranked 0.5573。**事件层不能替代原文检索器。**
- LLM 臂：32 题单次运行噪声约 ±9pt（同配置复跑 0.5625 → 0.4688），低于该幅度的差异不可用于决策。
- 相对时间若在写入时直接折算偏移，会把检索错场次放大成“自信的错日期”（0.3438），已回退为保留原话。

## 四、取舍

1. **事件是索引不是答案源**：用于过滤与结构化时间，召回仍走原文与语义。
2. **相对时间不擅自求值**：`when_text` 保真，`resolveRelativeDate(anchor, phrase)` 只在显式调用时换算。
3. **不把 32 题当验收尺**：升级评测到 cat2 全量 × 重复取多数，另行立项，不在本版塞入。

## 五、验证证据（`docs/evidence/4.9.0.json` 原文）

- 汇总：627 tests / 627 pass / 0 fail / 0 cancelled / 0 skipped
- 耗时：# duration_ms 116112.1164
- ADR 压测：# 10k rows: seed=487ms p95=39.9ms max=40.4ms hitTotal=200 total=1405ms
- ADR 压测：# 100k rows: seed=5196ms p95=52.2ms max=54.9ms hitTotal=200 total=6466ms
- 项目索引：# 1000-file cold 241ms · warm 180ms · budget 2000ms

TAP 原始字节哈希与 commit 记录在 `docs/evidence/4.9.0.json`；包体清单在 `docs/evidence/4.9.0-pack.json`。

## 六、风险与未做

- 事件抽取对无名字代词（“他/她”）不解析，跨回合指代仍靠原文召回。
- `events` 不参与默认排序，只做过滤与字段回传；是否给默认 ranked 加事件分，需要全量评测后再定。
- 生产库升级到 schema 22 后需跑一次 `npm run memory:events` 回填存量。
