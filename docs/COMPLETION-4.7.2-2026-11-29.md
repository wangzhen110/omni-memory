# 全息记忆 4.7.2 完成报告（2026-11-29）

## 1 定位

4.7.1 把答题层的 LLM 路径落了数：accuracy 0.4419。用户的验收线是 60%，本轮只回答一个问题——**这 16 个点从哪来**。结论是瓶颈在候选宽度和“允许弃答”的提示词，不在模型，于是做了两处改动并实测到 **0.6615**；检索层、存储层、工具面一行未动，所以定为 4.7.2（补测版），4.7.1 的 tag 与 Release 不动。

## 2 从 0.4419 到 0.6615：两处改动都有测量依据

**第一步先量，不先改。** 用 `bench/public-retrieval.mjs --granularity turn --ctx 2 --expand --limit 500 --dump`（零 token）把 k 从 10 扫到 30，看每道题的证据是否“全在前 k 条里”：

| k | 平均 recall | 捞全题数（共 387） | 一题都没捞到 | 多跳(cat1) recall |
|---:|---:|---:|---:|---:|
| 10 | 0.4928 | 179（46.3%） | 180（46.5%） | 0.143 |
| 20 | 0.6003 | 215（55.6%） | 132（34.1%） | 0.221 |
| 30 | 0.6460 | 231（59.7%） | 115（29.7%） | 0.296 |

k=10 的捞全率 46.3% 与 4.7.1 的答对率 44.19% 几乎重合——**答对率 ≈ 捞全率**，说明“捞到基本能答对，没捞到基本答不上”。多跳题更直白：71 题里 69 题需要 ≥2 段证据、平均 2.82 段，而 k=10 时有 48 题一段都没捞到。

**改动一：候选宽度 k=10 → 30。** 30 是 `memory_search` 的硬上限（`lib/tool-definitions.mjs` 对 >30 直接抛 `limit must be a number between 1 and 30`），所以不是“想开多大开多大”，是开到工具允许的最大值。

**改动二：新增 `--prompt v2`。** v1 的提示词允许模型答“未知 / not mentioned”，而这类答案在 LoCoMo 里永远判错——等于把犹豫直接兑换成错误。v2 要求：必须给出唯一最具体的答案、禁止未知类措辞、证据只覆盖一部分也要答、计数题给数字、时间题给日期、最多思考两句且最终答案单独放最后一行。答案解析随之统一走 `pickFinalAnswer`（标记行优先，否则取最后一个非空行）。

校准节奏：6 题冒烟 → 100 题（accuracy 0.6753 / token 833,588 / 9 分钟）→ 500 题正式。

**正式结果（`docs/evidence/locomo-qa-4.7.2-llm.json`）：**

| 指标 | 4.7.1（k=10 + v1） | 4.7.2（k=30 + v2） |
|---|---:|---:|
| accuracy | 0.4419 | **0.6615** |
| token F1 | 0.4103 | 0.4063 |
| evidenceRecall | 0.4920 | 0.6486 |
| 多跳 71 题（accuracy / F1） | 0.1690 / 0.2564 | 0.2817 / 0.2482 |
| 时间 81 题 | 0.4691 / 0.4515 | 0.7160 / 0.5083 |
| 开放域 23 题 | 0.1739 / 0.1357 | 0.4783 / 0.3251 |
| 单跳 212 题 | 0.5519 / 0.4760 | 0.7877 / 0.4292 |
| token | 3,164,799 | 4,610,089（prompt 4,591,521 + completion 18,568） |
| 调用数 / 墙钟 | 887 / 40.8 min | 887 / 76.5 min |

accuracy 涨了 0.22，token F1 基本没动（0.4103 → 0.4063）：这正是 v2 的性质——它把“不答”变成“答一个具体的（可能错的）”，命中就赚，没命中就是更长的错答案，F1 对长度敏感所以不提。要判断该不该这么换，看 accuracy 与“拒答率”即可，两者都往好的方向走了。

## 3 试过但判死的方向：多查询融合

写 `bench/fusion-probe.mjs`：把一道题拆成四路查询（原句 / 去功能词 / 专有名词与月份 / 按 and·before·after 拆句），各自检索后 RRF 合并，再量捞全率。零 token，500 题实测：

| 预算 | 捞全题数 | recall |
|---|---:|---:|
| baseline@10 | 178 | 0.4907 |
| fused@8 | 174 | 0.4766 |
| fused@10 | 179 | 0.4933 |
| fused@14 | 192 | 0.5335 |

同等预算下没有收益（fused@10 只多捞到 1 题，还是靠把预算摊到 4 条链路上换来的）。这条路线已归档为负结果写进 `docs/BENCHMARKS.md` §3.1，脚本保留是因为它是一次可复现的测量手段，不是为了以后再用。**判断**：缺口不在“同一语料换个说法”，而在提问视角与正文表述的结构性错位，靠本地改写补不上。

## 4 代码与文档改动

- `bench/locomo-lib.mjs`：新增导出 `pickFinalAnswer(reply)`。
- `bench/locomo-qa.mjs`：新增 `--prompt v1|v2`（默认 v1，非法值抛错）；新增 `llmAnswerV2`；答案解析统一走 `pickFinalAnswer`；report 顶层与 `generator` 都带 `prompt` 字段。
- `bench/fusion-probe.mjs`：新增探针（`--limit/--seed/--k/--at/--w0/--variants/--data`，输出 overall / byCategory / perQuestion）。
- `test/locomo-qa.test.mjs`：+1 条（`pickFinalAnswer` 取标记行、退化到最后一行、空串返回空）。
- 文档：`docs/BENCHMARKS.md` §3.1 加 4.7.2 对照表与 k 扫描、融合负结果；`docs/CHANGELOG.md` 4.7.2 段；`docs/REMEDIATION-BACKLOG.md` 4.7.2 段；`bench/README.md` 写 `--prompt v2`、k=30 与成本；`README.md` / `docs/DESIGN.md` 用例数与版本号。

## 5 测试

606 → **607**，本机 607/607 全过。新增用例只覆盖 `pickFinalAnswer` 的行选择，不涉及网络；重构后用 10 题冒烟（k=30 + v2，accuracy 0.875）确认行为等价——重构前后同一批题的答案路径没变。

## 6 证据（取自 docs/evidence/4.7.2.json）

```
607 tests / 607 pass / 0 fail / 0 cancelled / 0 skipped
# duration_ms 110967.2595
# 10k rows: seed=482ms p95=45.3ms max=48.4ms hitTotal=200 total=1490ms
# 100k rows: seed=5179ms p95=57.2ms max=57.6ms hitTotal=200 total=6489ms
# 1000-file cold 194ms · warm 149ms · budget 2000ms
```

`tapSha256` = `adec917017ea973ecaf37bc46bad97e4b98b847ce302e56703e60adf236bd4fe`（136,340 B），`commitSha` = `6bf3874bc48828896451b9eb051edda536463b08`（`flag (remote sha after push)`）。答题原始报告 `docs/evidence/locomo-qa-4.7.2-llm.json`（12,729 B）。

云主机 `reset --hard 181a799c` 后复跑同一条命令：607 条、602 pass / 0 fail / 5 skip、`duration_ms 91959.253544`（node v22.23.4），跳过项与 4.7.1 同因（3 条 Windows-only launcher/path-key + 2 条 LoCoMo 语料缺失）。TAP 在 `docs/evidence/4.7.2-vm.tap`（sha256 `31baa8eb…`，63,824 B），落证文本 `docs/evidence/4.7.2-vm.txt`。

包体：277 files / 20,617,610 B / unpacked 44,774,585 B（文件数比 4.7.1 的 269 多 8，全部是证据与完成报告归档，非代码膨胀）。

## 7 发布链

- 内容提交本地 `68dafcc1f01507654eb2e68d0ad8142813e10736` → 推送通道改写后远端 `6bf3874bc48828896451b9eb051edda536463b08`（tag `v4.7.2` 与 Release 指向它，tag object `405caf7564336738c42e6c2e0c6ff450dff09e5d`，Release `462246895`）。SHA 变化来自推送通道，以远端为准。
- 资产：`omni-update-manifest-v2.json`（807903562，629 B）、`omni-update-manifest.json`（807903618，482 B）。
- `npm run verify:release -- --tag v4.7.2` 通过：schema v2、签名、package.json 哈希 `086b8bcf…`、launcher 哈希 `d7ba3e76…`（15,360 B）一致。
- `npm run check` 在最终 HEAD 上 exit 0（607 tests / 28 core tools / 30 MCP tools / 26 routes / 15 OpenAPI paths / 32 ADRs / version 4.7.2）。

## 8 取舍与仍缓

- **不做**：换更大的生成模型刷分。多跳卡在检索（0.2817 的 accuracy 对着 0.296 的 cat1 捞全率），换模型只是让同样的错证据答得更漂亮。
- **不做**：为凑分把 k 提到 50 以上。工具硬上限 30，改上限要动工具契约与宿主预算，收益未证、代价明确。
- **下一步**（未做）：多跳是唯一的真短板，且证据常需 2–3 段。方向是让模型参与“把问题拆成子查询再合并”的真改写（4.7.2 已证伪的是本地字符串变体，不是这条），以及把 30 条候选压成连续块以减少重复上下文。
- **仍缓**：跨 session 证据聚合、keyset 分页 + 只读事务、门禁三处收拢、TAP→evidence 的密码学绑定。
