# 4.8.0 完成报告 · 事件时间与区间枚举

## 1. 要解决的问题

4.7.3 把答题层 accuracy 推到 0.6848，但 evidenceRecall 只有 0.7309，多跳题 0.3099。诊断结论是“失分主要在没捞到，不在答不对”。这一版不动提示词，只回答一个问题：**为什么捞不到？**

答案在代码里：`memory_write` 没有时间参数，`memory_search` 没有时间过滤，`notes/chunks` 没有事件时间列，`ts` 记的是写入时刻；排序里 `recencyScore = exp(-ageDays/120)`，三年前的内容得分 `e^-9.1 ≈ 0.0001`。也就是说，问“三年前我吃过什么”，系统在主动把三年前的东西排到最后，再把候选截到 60 条。

## 2. 机制证据（同一份语料、同一批区间）

`bench/fact-probe.mjs`，LoCoMo `conv-26`（419 turns / 19 sessions / 2023-05-08 ~ 10-22），gold 用可复现规则定义（事件日期落在区间内 + 正文命中 38 词活动表）：

| 区间 | gold | A 现状覆盖 | B 60 条再过滤 | D 线上枚举 | C 数据集上限 |
| --- | --- | --- | --- | --- | --- |
| 2023-05 | 13 | 3/13 (23%) | 3/13 | **13/13** | 13/13 |
| 2023-06~07 | 49 | 6/49 (12%) | 6/49 | **49/49** | 49/49 |
| 2023-08~10 | 71 | 0/71 (0%) | 0/71 | **71/71** | 71/71 |
| 合计 | 133 | **9/133 = 6.8%** | 9/133 | **133/133 = 100%** | 133/133 |

三个读法：

1. A 每题返回 52~56 条，其中落在目标区间的只有 8/17/12 条（15%/33%/21%）——名额被“语义最像但时间不对”的 turn 占满。
2. B 与 A 完全相同：先粗召回再按时间过滤救不了，池子里本来就没有。
3. D 走的是**线上真实工具契约**（`memory_search {mode:'enumerate', timeRange, groupBy}`），不是数据集侧的假想路径；单次调用即可覆盖 100%，并按会话分成 2/9/10 个块。

抽取侧：24 条带日期的真实 turn，LLM 抽 `(valid_from, subject, relation, object)`，日期正确 **24/24**、四元组完整 **24/24**。

## 3. 改动面

| 文件 | 改动 |
| --- | --- |
| `lib/schema.mjs` | `chunks` / `notes` 基表加 `event_at INTEGER` |
| `lib/store.mjs` | schema 21 + `ensureEventTime()`（加列 + 两个部分索引 + 中断修复路径）；`insertChunk` 接受 `eventAt` |
| `lib/time-range.mjs` | 新增：`parseEventAt` / `inferEventAt` / `normalizeTimeRange` / `timeGroupKey` |
| `lib/search.mjs` | 新增 `enumerateByTime()`：按事件时间排序、按会话/日/月分组、超长会话分段 |
| `lib/tool-definitions.mjs` | `memory_write` 加 `eventAt`；`memory_search` 加 `timeRange`/`mode`/`groupBy` 与分组渲染；`mode=ranked` 的时间过滤 |
| `bench/locomo-lib.mjs` | 灌库写入会话日期为 `eventAt` |
| `bench/fact-probe.mjs` | 新增对照探针（A/B/C/D 四路） |
| `test/event-time.test.mjs` | 新增 7 条用例 |

契约上只加不改：`limit ≤ 30`、`offset ≤ 100`、`poolLimit ≤ 60` 全部保持；老的写入方式和老的检索路径行为不变（不传 `eventAt` 就是 NULL，不传 `timeRange` 就是 `ranked`）。

## 4. 取舍与已知代价

- **旧数据不迁移**：`event_at` 保持 NULL，读侧才回退到 `ts`。给历史行编一个时间是造假，宁愿标注“未知”。
- **宽窗口需要分页**：单次仍受 `limit ≤ 30` 约束，一个 3 个月窗口按 `groupBy=day` 分页取全（探针验证 1 次调用即覆盖，因为 LoCoMo 一天一场会话）。
- **分段而非丢弃**：会话超过 `limit` 时拆成 `…:D1 (2/3)`，这是“捞全”目标下的必要选择，代价是块数变多。
- **ranked + timeRange** 仍以相关度排序，只是把窗口外命中剔除；要“全”必须用 `enumerate`。

## 5. 证据

```
616 tests / 616 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 111829.815
# 10k rows: seed=477ms p95=47ms max=49.1ms hitTotal=200 total=1571ms
# 100k rows: seed=5202ms p95=78.1ms max=85.5ms hitTotal=200 total=6677ms
# 1000-file cold 211ms · warm 162ms · budget 2000ms
```

- TAP 归档：`docs/evidence/4.8.0.json`（tap sha256 `8c78a34f…`，138,489 B）
- 机制证据：`docs/evidence/fact-probe-2026-11-29.json`（A 6.8% / D 100%，抽取 24/24）
- 探针复现：`node bench/fact-probe.mjs --sample 0 --extract 1 --semantic 1 --out probe.json`

## 6. 验收清单

- [x] schema 21 迁移可在 4.7.3 生产库上就地升级，中断可修复
- [x] 不传 `eventAt` 的写入行为与 4.7.3 完全一致
- [x] `enumerate` 需要 `timeRange`，缺失时报错而不是静默退化成 ranked
- [x] 非法日期（`2023-02-31`、`昨天`）与倒置区间（from > to）均被拒绝
- [x] 正文日期推断（`8 May, 2023`）可用；推断不出则为 NULL
- [x] 长会话分段后覆盖不丢尾巴（探针 133/133）
- [x] 616/616 测试通过；100k 规模延迟与 4.7.3 同档

## 7. 下一步

把 LoCoMo cat2（时间类 0.7531）与“列表型”问题接到 `enumerate` 上重跑答题层，量的是“覆盖率提升能否转成 accuracy”。若成立，再考虑把抽取器接进写入链路（`valid_from` 自动落 facts），那是 4.9 的事。

## 8. 发布与部署时点

- 远端 main `3647b74a97c192526b93fc758e8704cb06cd93aa`；签名提交 `132195fa08eefde5d8340d241a34d1d8652dd7aa`
- Release `v4.8.0` id 462426542，tag object `bd77ab5c41993b9b1c987c9244acd1a24e09c45d`
- 资产 `omni-update-manifest-v2.json` id 808741831（629 B）、`omni-update-manifest.json` id 808741905（482 B）
- `verify:release` OK：schema v2、key `omni-ed25519-2026-01`、package.json `3c66d8c1…`、launcher `d7ba3e76…` 15360 B
- 本机生产升级完成：`omni doctor` 通过，http v4.8.0 / 30 tools / schema 21（2174 notes / 49 facts）
- 云主机 `/home/user/omni-memory-vm` 对齐 `3647b74a`：616 tests / 611 pass / 5 skipped / 0 fail，`# duration_ms 96364.359419`
- 原始记录：`docs/evidence/4.8.0-release-api.txt`、`docs/evidence/4.8.0-vm.txt`

5 条 skip 均为平台条件不满足：Windows 专属启动器安装 2 条、VM 未取 `bench/data/locomo10.json` 2 条、大小写不敏感路径键仅 Windows/macOS 1 条。
