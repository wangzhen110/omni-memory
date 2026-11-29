# 全息记忆 4.7.3 完成报告（2026-11-29）

## 1 定位

上一轮把答题层从 0.4419 推到 0.6615，留下一个明确短板：多跳（cat1）只有 0.2817，用户要求“开始做”。本轮只做多跳，结论是**多跳不是一个独立问题，它是检索深度问题**：同一套查询，把候选从 30 条挖到 60 条，多跳从 0.2817 到 0.3099、整体 0.6615 到 0.6848，四类题全部上涨。三轮“更像多跳解法”的改造全部失败，已经写进 BENCHMARKS 归档。

## 2 先看失败样例，再决定改什么

4.7.2 的 30 个失败样例里有 17 个是 cat1。读它们会发现两件事：

- gold 常常是**列表**（`pottery, camping, painting, swimming`、`bowls, cup`、`Figurines, shoes`、`3`），不是一段推理链。
- 模型的答案不是“推错了”，而是“只捞到列表里的一两项”。

也就是说，多跳的瓶颈在**覆盖率**，不在推理。于是本轮所有改动都拿“证据覆盖率”做第一道闸门：覆盖率不动，就不用花 token 去跑答题。

## 3 三条失败的路（都留下了代码，都默认关闭）

| 尝试 | 多跳 accuracy | 证据覆盖率 | 判死原因 |
|---|---:|---:|---|
| k=30 基线（v2 提示词） | 0.2817 | 0.2957 | — |
| 模型拆 2 条额外查询再合并（`--decompose`） | 0.3099 | 0.3035 | 覆盖率只动 0.008；n=71 的 σ≈0.053，+0.028 落在噪声里；成本 +17% token、+88% 墙钟 |
| 聚合式提示词 v3（把散落证据并成列表） | 0.2535 | 0.2957 | 判等器把“多说了几句”判成错；F1 反而升到 0.294，说明答案更全却被判否 |
| session 粒度语料（整段会话当一条记忆） | 0.2817 | — | 会话按 3500 字符切块、每块再截 1600，关键句被切掉；零 token 侧 session recall@10 的 cat1 只有 0.489，靠“读整段”没换来收益 |

拆子查询那次特别值得记：它看起来最像“多跳解法”，accuracy 也确实涨了 2 个点，但覆盖率几乎没变——说明涨的那两点是运气，不是机制。用它换来的 +17% 成本不划算。

## 4 有效的一条：把候选挖到 60

`memory_search` 单次 `limit` 上限是 30（超过直接抛 `limit must be a number between 1 and 30`），但它支持 `offset`，候选池上限 60。所以正确的做法不是改契约，而是**分页**：30 + 30，去重后拿到 60 条。

零 token 先验证：

| 深度 | 整体 evidence recall | 多跳 recall | 多跳零命中题 |
|---|---:|---:|---:|
| k=30 | 0.6747 | 0.2957 | 33 / 71 |
| k=60 | 0.7564 | 0.3990 | 23 / 71 |

覆盖率动起来了，才值得花 token 跑正式答题。500 题结果：

- **accuracy 0.6615 → 0.6848**、tokenF1 0.4063 → 0.4269、evidenceRecall 0.6486 → 0.7309。
- 分类：多跳 0.2817 → 0.3099、时间 0.7160 → 0.7531、开放域 0.4783 → 0.5217、单跳 0.7877 → 0.8019。
- 成本：token 4.61M → 6.16M（12.3k/题），墙钟 76.5 → 51.8 分钟（端点侧本轮更快，与本版本无关）。

## 5 代码改动

- `bench/locomo-lib.mjs`：新增 `searchPaged`（按 30 一页取深 + 去重）与 `parseSubQueries`（拆查询结果清洗）。
- `bench/locomo-qa.mjs`：检索改走 `searchPaged`，所以 `--k` 可以大于 30；新增 `--granularity turn|session`、`--only-categories`、`--snippet`、`--decompose`/`--subk`、`--prompt v3`（默认全部保持 4.7.2 行为）。
- `bench/public-retrieval.mjs`：同样改走 `searchPaged`，检索侧也能量 k>30。
- `test/locomo-qa.test.mjs`：+2 条（`parseSubQueries` 清洗、`searchPaged` 分页去重）。
- 文档：CHANGELOG 4.7.3 段、BENCHMARKS §3.1（4.7.3 对照表 + 三条负结果表）、REMEDIATION-BACKLOG 4.7.3 段、bench/README（分页语义与成本）、README/DESIGN 用例数与版本号。

## 6 证据（取自 docs/evidence/4.7.3.json）

```
609 tests / 609 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 111004.6632
# 10k rows: seed=473ms p95=45.3ms max=49.5ms hitTotal=200 total=1424ms
# 100k rows: seed=5209ms p95=60.7ms max=64.3ms hitTotal=200 total=6646ms
# 1000-file cold 219ms · warm 173ms · budget 2000ms
```

`tapSha256` = `377f78120a5890eee5a36912672f80b93a98b486b29050b8ad4d1082f67481a5`（136,841 B），`commitSha` = `ea89422a854295f7c961509aa38b4f01a25be3e1`。答题原始报告 `docs/evidence/locomo-qa-4.7.3-llm.json`（13,652 B）。

云主机 `reset --hard 1bfa7626` 复跑：609 条 / 604 pass / 0 fail / 5 skip / `duration_ms 99102.557051`（node v22.23.4），跳过项与 4.7.1、4.7.2 同因（3 条 Windows-only + 2 条 LoCoMo 语料缺失）。TAP `docs/evidence/4.7.3-vm.tap`（sha256 `ab8b621b…`，64,205 B）。收尾时再对齐最终 main `5777bf1c` 复跑：609 / 604 pass / 0 fail / 5 skip / `duration_ms 98204.102607`。

包体：282 files / 20,640,587 B / unpacked 44,866,409 B。

## 7 发布链

- 内容提交本地 `f7d56f1a6d796ee7c74dbbe74edbb59018fe0f27` → 远端 `ea89422a854295f7c961509aa38b4f01a25be3e1`（推送通道改写 SHA）。
- tag `v4.7.3`（tag object `286728d9b17d971c7840448d159d3d936c32af69`）→ Release `462356517`，资产 `omni-update-manifest-v2.json`（808425062，629 B）/ `omni-update-manifest.json`（808425104，482 B）。
- `npm run verify:release -- --tag v4.7.3`：schema v2、签名、package.json 哈希 `76c4689c…`、launcher `d7ba3e76…` 一致。
- docs 提交链：`1bfa7626`（测试证据）→ `f4612c7d`（云主机证据）→ 本报告 + update log。
- 本机 `npm run setup`：生产 `/health` 报 v4.7.3 / 30 tools。

## 8 取舍与仍缓

- **不做**：放宽判等器让“多说几句”算对。那会同时抬所有类别、破坏与 4.7.2 的可比性，属于改度量而不是改系统；真要做，应改为 LoCoMo 官方对 cat1 的部分得分口径，并单独立项。
- **不做**：继续加 k 到 90。候选池上限就是 60，再往上要改工具契约与宿主预算。
- **下一步**：多跳 0.31 仍未过半。证据层面 0.3990 的覆盖意味着还有 60% 的题压根没捞全；下一步该做的是“按列表项聚合”的检索（同一主体 + 不同方面各取一次），而不是继续加深度。

## 9 记忆回写

- note#2169：k=60 分页取深的解法（`searchPaged` 语义、60 条天花板、recall 与 acc 双口径数字）。
- note#2170：三条负结果（拆子查询、v3 聚合提示词、session 粒度语料）与“先看覆盖率再花 token”的教训。
- fact#43：当前版本 = 4.7.3，旧的 4.7.2 记录自动失效。
- 合并汇总：`docs/全息记忆-4.7.3-发版汇总-2026-11-29.md`（完成报告 + 证据 + 设计契约 + 取舍，单文件不拆散）。
